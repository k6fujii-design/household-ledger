from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

from app.schemas.ticket import TicketCreate

Recurrence = Literal["weekly", "monthly", "month_end", "yearly"]


class RecurringTicketInput(TicketCreate):
    frequency: Recurrence
    status: Literal["new"] = "new"

    @field_validator("title", mode="before")
    @classmethod
    def trim_title(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value


class RecurringTicketCreate(RecurringTicketInput):
    request_id: UUID


class RecurringTicketUpdate(RecurringTicketInput):
    version: int = Field(ge=1)


class RecurringTicketStatus(BaseModel):
    enabled: bool
    version: int = Field(ge=1)


class RecurringTicketOut(RecurringTicketUpdate):
    id: UUID
    enabled: bool
    next_date: date
    last_generated_date: date | None
