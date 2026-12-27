import unittest
from decimal import Decimal
from unittest.mock import Mock
from uuid import UUID, uuid4

from boto3.dynamodb.types import TypeSerializer
from pydantic import ValidationError

from app.schemas.ticket import TicketCreate, TicketOut, TicketUpdate
from app.store import DynamoStore


class TicketRatioTest(unittest.TestCase):
    def setUp(self):
        self.user_id = uuid4()
        self.fields = {"date": "2026-09-19", "title": "食費", "amount": 1010, "payer_user_id": self.user_id}

    def test_fractional_shares_round_trip_through_dynamodb_and_audit(self):
        store = object.__new__(DynamoStore)
        store.table = Mock()
        serializer = TypeSerializer()
        store.table.put_item.side_effect = lambda *, Item: serializer.serialize(Item)
        store.table.get_item.return_value = {}
        store.table.query.return_value = {"Items": []}

        saved = store.create_ticket(TicketCreate(**self.fields, ratio_f=6.5, ratio_o=3.5), self.user_id)
        item = store.table.put_item.call_args.kwargs["Item"]
        self.assertEqual((item["ratio_f"], item["ratio_o"]), (Decimal("6.5"), Decimal("3.5")))
        self.assertEqual((item["share_f"], item["share_o"]), (656, 354))

        store.table.get_item.side_effect = lambda *, Key: {"Item": item} if Key["pk"] == "TICKET" else {}
        ticket = store.get_ticket(UUID(saved["id"]))
        response = TicketOut.model_validate(ticket).model_dump(mode="json")
        self.assertEqual((response["ratio_f"], response["ratio_o"]), (6.5, 3.5))

        store.write_audit("ticket_create", "ticket", self.user_id, saved["id"], after=store.ticket_audit_dict(ticket))
        audit = store.table.put_item.call_args.kwargs["Item"]
        self.assertEqual(audit["after"]["ratio_f"], Decimal("6.5"))

    def test_ratio_validation_on_create_and_update(self):
        for schema in (TicketCreate, TicketUpdate):
            with self.subTest(schema=schema.__name__):
                for first, second in ((0, 10), (5, 5), (0.5, 9.5), (10, 0)):
                    ticket = schema(**self.fields, ratio_f=first, ratio_o=second)
                    self.assertEqual((ticket.ratio_f, ticket.ratio_o), (first, second))
                for first, second in ((5.2, 4.8), (6.5, 3), (10.5, -0.5)):
                    with self.assertRaises(ValidationError):
                        schema(**self.fields, ratio_f=first, ratio_o=second)
