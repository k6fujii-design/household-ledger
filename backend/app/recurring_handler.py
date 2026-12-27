import logging

from app.core.logging import setup_logging
from app.services.recurring_notifications import deliver_recurring_notices
from app.services.recurring_tickets import run_due_tickets, today_in_japan
from app.store import store


def handler(event, context) -> dict[str, int]:
    setup_logging()
    try:
        result = {"created": run_due_tickets(store, today_in_japan())}
    finally:
        deliver_recurring_notices(store, store.list_recurring_notices())
    logging.getLogger(__name__).info("recurring_tickets_processed", extra={"details": result})
    return result


if __name__ == "__main__":
    handler({}, None)
