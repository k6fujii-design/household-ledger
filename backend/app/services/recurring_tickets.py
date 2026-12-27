import logging
from calendar import monthrange
from datetime import date, datetime, timedelta

from app.core.logging import JST
from app.schemas.recurring_ticket import Recurrence
from app.schemas.ticket import TicketCreate
from app.services.recurring_notifications import build_recurring_notices
from app.store import DynamoStore


logger = logging.getLogger(__name__)
# Spread a long backlog over successive runs so it does not block other rules.
MAX_OCCURRENCES_PER_RULE = 12


def today_in_japan() -> date:
    return datetime.now(JST).date()


def occurrence_on_or_after(start: date, frequency: Recurrence, earliest: date) -> date:
    earliest = max(start, earliest)
    if frequency == "weekly":
        weeks = ((earliest - start).days + 6) // 7
        return start + timedelta(weeks=weeks)

    if frequency == "yearly":
        year = earliest.year
        candidate = date(year, start.month, min(start.day, monthrange(year, start.month)[1]))
        if candidate >= earliest:
            return candidate
        year += 1
        return date(year, start.month, min(start.day, monthrange(year, start.month)[1]))

    day = 31 if frequency == "month_end" else start.day
    year, month = earliest.year, earliest.month
    candidate = date(year, month, min(day, monthrange(year, month)[1]))
    if candidate >= earliest:
        return candidate
    year, month = (year + 1, 1) if month == 12 else (year, month + 1)
    return date(year, month, min(day, monthrange(year, month)[1]))


def run_due_tickets(store: DynamoStore, today: date) -> int:
    through = today.isoformat()
    rules = [rule for rule in store.list_recurring_tickets() if rule["enabled"] and rule["next_date"] <= through]
    if not rules:
        return 0

    available_tags = {tag["id"] for tag in store.list_tags()}
    users = store.list_users()
    created = 0
    errors = 0
    for rule in rules:
        try:
            for _ in range(MAX_OCCURRENCES_PER_RULE):
                if rule["next_date"] > through:
                    break
                scheduled = date.fromisoformat(rule["next_date"])
                payload = TicketCreate.model_validate({
                    **rule,
                    "date": scheduled,
                    "tag_ids": [tag_id for tag_id in rule.get("tag_ids", []) if tag_id in available_tags],
                })
                following = occurrence_on_or_after(
                    date.fromisoformat(rule["date"]), rule["frequency"], scheduled + timedelta(days=1)
                )
                notices = build_recurring_notices(users, rule, scheduled)
                if not store.create_recurring_occurrence(rule, payload, following, notices=notices):
                    break
                rule = {**rule, "next_date": following.isoformat()}
                created += 1
        except Exception:
            errors += 1
            logger.exception("recurring_ticket_failed", extra={"details": {"id": rule["id"], "due_date": rule["next_date"]}})

    if errors:
        raise RuntimeError(f"Recurring ticket processing failed for {errors} rule(s)")
    return created
