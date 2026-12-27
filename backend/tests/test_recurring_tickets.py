import unittest
from datetime import date
from unittest.mock import Mock, patch
from urllib.error import HTTPError, URLError
from uuid import UUID

from app.services.line_messaging import send_line_push
from app.services.recurring_notifications import build_recurring_notices, deliver_recurring_notices
from app.services.recurring_tickets import occurrence_on_or_after, run_due_tickets
from app.store import DynamoStore


class RecurrenceTest(unittest.TestCase):
    def test_calendar_rules_keep_the_original_anchor(self):
        cases = [
            ("weekly", date(2027, 1, 1), date(2027, 1, 2), date(2027, 1, 8)),
            ("monthly", date(2027, 1, 31), date(2027, 2, 1), date(2027, 2, 28)),
            ("monthly", date(2027, 1, 31), date(2027, 3, 1), date(2027, 3, 31)),
            ("month_end", date(2027, 2, 12), date(2027, 2, 12), date(2027, 2, 28)),
            ("yearly", date(2028, 2, 29), date(2029, 1, 1), date(2029, 2, 28)),
            ("yearly", date(2028, 2, 29), date(2032, 2, 28), date(2032, 2, 29)),
        ]
        for frequency, start, earliest, expected in cases:
            with self.subTest(frequency=frequency, earliest=earliest):
                self.assertEqual(occurrence_on_or_after(start, frequency, earliest), expected)

    def test_worker_continues_after_a_concurrent_update(self):
        store = Mock(spec=DynamoStore)
        rule = {
            "id": "monthly-rule", "title": "維持費", "amount": 1000, "frequency": "monthly",
            "date": "2027-01-31", "next_date": "2027-02-28", "enabled": True,
            "category": "通信費", "payer_user_id": "aa8d3dea-a45d-446e-a81c-109410240e5a", "ratio_f": 6.5, "ratio_o": 3.5,
        }
        store.list_recurring_tickets.return_value = [rule, {**rule, "id": "another-rule"}, {**rule, "enabled": False}]
        store.list_tags.return_value = []
        store.list_users.return_value = []
        store.create_recurring_occurrence.side_effect = [False, True, True]

        self.assertEqual(run_due_tickets(store, date(2027, 3, 31)), 2)
        attempts = store.create_recurring_occurrence.call_args_list
        self.assertEqual([call.args[1].date for call in attempts], [date(2027, 2, 28), date(2027, 2, 28), date(2027, 3, 31)])
        self.assertEqual([call.args[2] for call in attempts], [date(2027, 3, 31), date(2027, 3, 31), date(2027, 4, 30)])


class RecurringNoticeTest(unittest.TestCase):
    def setUp(self):
        self.users = [
            {"id": "owner", "name": "A", "line_user_id": "line-a"},
            {"id": "other", "name": "B", "line_user_id": "line-b"},
            {"id": "unlinked", "name": "C", "line_user_id": None},
        ]
        self.rule = {
            "title": "サーバー維持費", "amount": 1300, "payer_user_id": "owner", "category": "通信費",
            "ratio_f": 6.5, "ratio_o": 3.5, "frequency": "month_end", "next_date": "2027-02-28",
        }

    def test_setting_and_occurrence_notices_go_to_both_linked_users(self):
        for occurrence in (None, date(2027, 2, 28)):
            notices = build_recurring_notices(self.users, self.rule, occurrence)
            self.assertEqual({row["line_user_id"] for row in notices}, {"line-a", "line-b"})
            self.assertEqual(len({UUID(row["id"]) for row in notices}), 2)
            expected = "日付: 2027-02-28" if occurrence else "次回予定: 2027-02-28"
            for notice in notices:
                self.assertIn(expected, notice["text"])
                self.assertIn("1,300円", notice["text"])
                self.assertIn("65% / 35%", notice["text"])

    def test_retry_uses_the_same_key_and_skips_a_disconnected_recipient(self):
        store = Mock(spec=DynamoStore)
        store.recurring_notice_recipient.side_effect = {"owner": "line-a", "other": None}.get
        pending, disconnected = build_recurring_notices(self.users, self.rule)

        with patch("app.services.recurring_notifications.send_line_push", side_effect=[URLError("timeout"), None]) as send:
            with self.assertLogs("app.services.recurring_notifications", level="WARNING"):
                deliver_recurring_notices(store, [pending, disconnected])
            store.delete_recurring_notice.assert_called_once_with(disconnected["id"])
            deliver_recurring_notices(store, [pending])
            self.assertEqual([call.kwargs["retry_key"] for call in send.call_args_list], [pending["id"], pending["id"]])
            store.delete_recurring_notice.assert_called_with(pending["id"])

    def test_line_retry_conflict_with_accepted_id_completes_delivery(self):
        key = build_recurring_notices(self.users, self.rule)[0]["id"]
        conflict = HTTPError("https://api.line.me", 409, "accepted", {"x-line-accepted-request-id": "previous"}, None)
        with patch("app.services.line_messaging.line_channel_access_token", return_value="test-token"), patch(
            "app.services.line_messaging.urllib.request.urlopen", side_effect=conflict
        ) as request:
            send_line_push("line-a", "test", retry_key=key)
        self.assertEqual(request.call_args.args[0].get_header("X-line-retry-key"), key)
