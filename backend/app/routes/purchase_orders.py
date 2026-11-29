from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.core.auth import get_current_membership, require_roles
from app.models.purchase_order import PurchaseOrder
from app.models.organization_member import OrganizationMember
from app.schemas.purchase_order import (
    PurchaseOrderCreate,
    PurchaseOrderStatusUpdate,
    PurchaseOrderResponse
)

router = APIRouter(
    prefix="/api/purchase-orders",
    tags=["Purchase Orders"]
)


@router.post("/", response_model=PurchaseOrderResponse, status_code=status.HTTP_201_CREATED)
def create_purchase_order(
    data: PurchaseOrderCreate,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager", "approver")
    ),
    db: Session = Depends(get_db)
):
    po = PurchaseOrder(
        **data.model_dump(),
        organization_id=membership.organization_id
    )
    db.add(po)
    db.commit()
    db.refresh(po)
    return po


@router.get("/", response_model=list[PurchaseOrderResponse])
def list_purchase_orders(
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db)
):
    return db.query(PurchaseOrder).filter(
        PurchaseOrder.organization_id == membership.organization_id
    ).order_by(PurchaseOrder.created_at.desc()).all()


@router.get("/{po_id}", response_model=PurchaseOrderResponse)
def get_purchase_order(
    po_id: UUID,
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db)
):
    po = db.query(PurchaseOrder).filter(
        PurchaseOrder.id == po_id,
        PurchaseOrder.organization_id == membership.organization_id
    ).first()

    if not po:
        raise HTTPException(status_code=404, detail="Purchase order not found")

    return po


@router.patch("/{po_id}/status", response_model=PurchaseOrderResponse)
def update_po_status(
    po_id: UUID,
    data: PurchaseOrderStatusUpdate,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db)
):
    po = db.query(PurchaseOrder).filter(
        PurchaseOrder.id == po_id,
        PurchaseOrder.organization_id == membership.organization_id
    ).first()

    if not po:
        raise HTTPException(status_code=404, detail="Purchase order not found")

    po.status = data.status
    db.commit()
    db.refresh(po)
    return po
