from datetime import date, timedelta
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query

from app.routers.deps import current_user
from app.schemas.recurring_ticket import (
    RecurringTicketCreate, RecurringTicketInput, RecurringTicketOut, RecurringTicketStatus, RecurringTicketUpdate,
)
from app.services.recurring_notifications import build_recurring_notices, deliver_recurring_notices
from app.services.recurring_tickets import occurrence_on_or_after, today_in_japan
from app.store import DynamoStore, RecurringTicketConflict, get_store


router = APIRouter(prefix="/api/recurring-tickets", tags=["recurring-tickets"])


def conflict() -> HTTPException:
    return HTTPException(status_code=409, detail="定期登録の内容が更新されました。一覧を更新してからやり直してください。")


def get_for_change(store: DynamoStore, rule_id: UUID, version: int) -> dict:
    rule = store.get_recurring_ticket(rule_id)
    if not rule:
        raise HTTPException(status_code=404, detail="定期登録が見つかりません。")
    if rule["version"] != version:
        raise conflict()
    return rule


def validate_definition(store: DynamoStore, payload: RecurringTicketInput, previous: dict | None = None) -> None:
    if not store.get_user(payload.payer_user_id):
        raise HTTPException(status_code=422, detail="支払者を選び直してください。")
    tags = {row["id"] for row in store.list_tags()}
    known_ids = tags | set((previous or {}).get("tag_ids", []))
    if any(str(tag_id) not in known_ids for tag_id in payload.tag_ids):
        raise HTTPException(status_code=422, detail="削除されたタグが含まれています。タグを選び直してください。")
    payload.tag_ids = [tag_id for tag_id in payload.tag_ids if str(tag_id) in tags]


def next_date_after_changes(rule: dict, earliest: date) -> str:
    if rule["last_generated_date"]:
        earliest = max(earliest, date.fromisoformat(rule["last_generated_date"]) + timedelta(days=1))
    return occurrence_on_or_after(date.fromisoformat(rule["date"]), rule["frequency"], earliest).isoformat()


@router.get("", response_model=list[RecurringTicketOut])
def list_rules(store: DynamoStore = Depends(get_store), user: dict = Depends(current_user)):
    return sorted(store.list_recurring_tickets(), key=lambda row: (not row["enabled"], row["next_date"], row["title"], row["id"]))


@router.post("", response_model=RecurringTicketOut)
def create_rule(payload: RecurringTicketCreate, store: DynamoStore = Depends(get_store), user: dict = Depends(current_user)):
    definition = payload.model_dump(mode="json", exclude={"request_id"})
    existing = store.get_recurring_ticket(payload.request_id)
    if not existing:
        today = today_in_japan()
        if payload.date < today:
            raise HTTPException(status_code=422, detail="開始日は今日以降の日付を選んでください。")
        validate_definition(store, payload)
        row = {
            **definition,
            "id": str(payload.request_id),
            "created_by": user["id"],
            "enabled": True,
            "version": 1,
            "next_date": occurrence_on_or_after(payload.date, payload.frequency, today).isoformat(),
            "last_generated_date": None,
        }
        notices = build_recurring_notices(store.list_users(), row)
        try:
            saved = store.save_recurring_ticket(row, notices=notices)
        except RecurringTicketConflict:
            existing = store.get_recurring_ticket(payload.request_id)
        else:
            deliver_recurring_notices(store, notices)
            return saved

    if existing and all(existing.get(key) == value for key, value in definition.items()):
        return existing
    raise conflict()


@router.put("/{rule_id}", response_model=RecurringTicketOut)
def update_rule(rule_id: UUID, payload: RecurringTicketUpdate, store: DynamoStore = Depends(get_store), user: dict = Depends(current_user)):
    original = get_for_change(store, rule_id, payload.version)
    today = today_in_japan()
    start_changed = payload.date.isoformat() != original["date"]
    if start_changed and payload.date < today:
        raise HTTPException(status_code=422, detail="新しい開始日は今日以降の日付を選んでください。")
    validate_definition(store, payload, original)

    row = {**original, **payload.model_dump(mode="json"), "version": original["version"] + 1}
    if start_changed or payload.frequency != original["frequency"]:
        row["next_date"] = next_date_after_changes(row, today)
    try:
        return store.save_recurring_ticket(row, original)
    except RecurringTicketConflict as error:
        raise conflict() from error


@router.patch("/{rule_id}/status", response_model=RecurringTicketOut)
def change_status(rule_id: UUID, payload: RecurringTicketStatus, store: DynamoStore = Depends(get_store), user: dict = Depends(current_user)):
    original = get_for_change(store, rule_id, payload.version)
    if original["enabled"] == payload.enabled:
        return original

    row = {**original, "enabled": payload.enabled, "version": original["version"] + 1}
    if payload.enabled:
        row["next_date"] = next_date_after_changes(row, max(today_in_japan(), date.fromisoformat(row["next_date"])))
    try:
        return store.save_recurring_ticket(row, original)
    except RecurringTicketConflict as error:
        raise conflict() from error


@router.delete("/{rule_id}")
def delete_rule(rule_id: UUID, version: int = Query(ge=1), store: DynamoStore = Depends(get_store), user: dict = Depends(current_user)):
    try:
        store.delete_recurring_ticket(get_for_change(store, rule_id, version))
    except RecurringTicketConflict as error:
        raise conflict() from error
    return {"ok": True}
