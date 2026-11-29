from datetime import datetime
from decimal import Decimal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field


class PurchaseOrderCreate(BaseModel):
    supplier_id: UUID | None = None
    purchase_request_id: UUID | None = None
    quotation_id: UUID | None = None
    po_number: str = Field(min_length=2, max_length=100)
    total_amount: Decimal = Field(gt=0)
    status: str = "Issued"


class PurchaseOrderStatusUpdate(BaseModel):
    status: str = Field(..., pattern="^(Issued|In Transit|Delivered|Cancelled)$")


class PurchaseOrderResponse(BaseModel):
    id: UUID
    organization_id: UUID
    supplier_id: UUID | None = None
    purchase_request_id: UUID | None = None
    quotation_id: UUID | None = None
    po_number: str
    total_amount: Decimal
    status: str | None = None
    created_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)
