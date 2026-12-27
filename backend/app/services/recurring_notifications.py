import logging
import urllib.error
from datetime import date, datetime, timedelta, timezone
from time import monotonic
from uuid import uuid4

from botocore.exceptions import BotoCoreError, ClientError

from app.services.line_messaging import LinePushUnavailable, send_line_push
from app.store import DynamoStore, now_iso


logger = logging.getLogger(__name__)
FREQUENCY_LABELS = {"weekly": "毎週", "monthly": "毎月", "month_end": "毎月末", "yearly": "毎年"}
# LINE accepts a retry key for 24 hours. End our retry window before that limit.
NOTICE_LIFETIME = timedelta(hours=23)


def build_recurring_notices(users: list[dict], rule: dict, occurrence: date | None = None) -> list[dict]:
    payer = next((user["name"] for user in users if user["id"] == rule["payer_user_id"]), "未指定")
    if occurrence:
        heading = "チケットを定期登録しました。"
        date_info = f"日付: {occurrence.isoformat()}\n状態: 未精算"
    else:
        heading = "定期登録を設定しました。"
        date_info = f"繰り返し: {FREQUENCY_LABELS[rule['frequency']]}\n次回予定: {rule['next_date']}"
    text = (
        f"{heading}\n\n概要: {rule['title']}\n金額: {rule['amount']:,}円\n"
        f"カテゴリ: {rule['category'] or 'その他'}\n支払者: {payer}\n"
        f"負担比率: {rule['ratio_f'] * 10:g}% / {rule['ratio_o'] * 10:g}%\n{date_info}"
    )
    created_at = now_iso()
    recipients = {user["line_user_id"]: user["id"] for user in users if user.get("line_user_id")}
    return [
        {"id": str(uuid4()), "created_at": created_at, "recipient_id": user_id, "line_user_id": line_id, "text": text}
        for line_id, user_id in recipients.items()
    ]


def deliver_recurring_notices(store: DynamoStore, notices: list[dict], budget_seconds: int = 22) -> None:
    deadline = monotonic() + budget_seconds
    for notice in notices:
        if monotonic() >= deadline:
            break
        details = {"notice_id": notice["id"]}
        expired = datetime.now(timezone.utc) >= datetime.fromisoformat(notice["created_at"]) + NOTICE_LIFETIME
        try:
            if expired:
                logger.warning("recurring_line_notice_expired", extra={"details": details})
            elif store.recurring_notice_recipient(notice["recipient_id"]) == notice["line_user_id"]:
                send_line_push(notice["line_user_id"], notice["text"], retry_key=notice["id"])
        except urllib.error.HTTPError as error:
            logger.warning("recurring_line_notice_rejected", extra={"details": {**details, "status": error.code}})
            if error.code != 400:
                continue
        except (OSError, BotoCoreError, ClientError, LinePushUnavailable):
            logger.warning("recurring_line_notice_pending", extra={"details": details})
            continue
        try:
            store.delete_recurring_notice(notice["id"])
        except (BotoCoreError, ClientError):
            logger.warning("recurring_line_notice_cleanup_pending", extra={"details": details})
