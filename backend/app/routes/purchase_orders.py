from uuid import UUID

import mimetypes

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.core.auth import get_current_membership, require_roles
from app.database.connection import get_db
from app.models.approval import Approval
from app.models.organization_member import OrganizationMember
from app.models.purchase_order import PurchaseOrder
from app.models.purchase_request import PurchaseRequest
from app.models.quotation import Quotation
from app.models.rfq import RFQ
from app.models.supplier import Supplier
from app.schemas.purchase_order import (
    EligibleApproverResponse,
    POAcknowledgementResponse,
    POApprovalCycleResponse,
    POApprovalHistoryResponse,
    POApproveRequest,
    POAssignApproverRequest,
    POAuditEventResponse,
    POCancelRequest,
    POConfirmDeliveryRequest,
    PODeliveryConfirmationResponse,
    PODispatchActionResponse,
    PODispatchAttemptResponse,
    PODispatchHistoryResponse,
    PODispatchReconcileRequest,
    PODispatchResponse,
    PODocumentResponse,
    POExecutionOverviewResponse,
    PORejectRequest,
    PORequestChangesRequest,
    POResubmitRequest,
    POShipmentResponse,
    PurchaseOrderCreate,
    PurchaseOrderGenerateRequest,
    PurchaseOrderResponse,
    PurchaseOrderStatusUpdate,
)
from app.services.purchase_order_approval_service import (
    assign_po_approver,
    decide_po_approval,
    get_po_approval_history,
    list_eligible_approvers_for_org,
    resubmit_purchase_order,
)
from app.services.purchase_order_execution_service import (
    buyer_confirm_delivery,
    cancel_purchase_order,
    dispatch_purchase_order,
    get_po_delivery_proof_doc,
    get_po_dispatch_history,
    get_po_shipment_and_lifecycle_detail,
    get_po_shipment_supporting_doc,
    reconcile_purchase_order_dispatch,
    retry_purchase_order_dispatch,
    transition_po_lifecycle_status,
)
from app.services.purchase_order_pdf_service import (
    generate_purchase_order_pdf,
    get_po_pdf_download,
    list_po_documents,
    sanitize_filename,
)
from app.services.purchase_order_service import generate_purchase_order_from_quotation


router = APIRouter(
    prefix="/api/purchase-orders",
    tags=["Purchase Orders"],
)


def _enrich_po_responses(db: Session, pos: list[PurchaseOrder], org_id: UUID) -> list[PurchaseOrderResponse]:
    if not pos:
        return []

    supplier_ids = [po.supplier_id for po in pos if po.supplier_id]
    pr_ids = [po.purchase_request_id for po in pos if po.purchase_request_id]
    rfq_ids = [po.rfq_id for po in pos if po.rfq_id]
    po_ids = [po.id for po in pos if po.id]

    supplier_map: dict[UUID, str] = {}
    if supplier_ids:
        suppliers = (
            db.query(Supplier)
            .filter(Supplier.organization_id == org_id, Supplier.id.in_(supplier_ids))
            .all()
        )
        if isinstance(suppliers, list):
            supplier_map = {s.id: s.name for s in suppliers}

    pr_map: dict[UUID, str] = {}
    if pr_ids:
        prs = (
            db.query(PurchaseRequest)
            .filter(PurchaseRequest.organization_id == org_id, PurchaseRequest.id.in_(pr_ids))
            .all()
        )
        if isinstance(prs, list):
            pr_map = {p.id: p.title for p in prs}

    rfq_map: dict[UUID, str] = {}
    if rfq_ids:
        rfqs = (
            db.query(RFQ)
            .filter(RFQ.organization_id == org_id, RFQ.id.in_(rfq_ids))
            .all()
        )
        if isinstance(rfqs, list):
            rfq_map = {r.id: r.rfq_number for r in rfqs}

    approval_map: dict[UUID, UUID] = {}
    if po_ids:
        approvals = (
            db.query(Approval)
            .filter(
                Approval.organization_id == org_id,
                Approval.purchase_order_id.in_(po_ids),
                Approval.approval_type == "purchase_order",
            )
            .all()
        )
        if isinstance(approvals, list):
            sorted_approvals = sorted(
                approvals,
                key=lambda a: (
                    int(getattr(a, "cycle_number", 1) or 1),
                    1 if getattr(a, "decision", None) == "pending" else 0,
                    str(getattr(a, "created_at", "") or ""),
                ),
            )
            for a in sorted_approvals:
                if a.purchase_order_id:
                    approval_map[a.purchase_order_id] = a.id

    results: list[PurchaseOrderResponse] = []
    for po in pos:
        base = PurchaseOrderResponse.model_validate(po)
        base.supplier_name = supplier_map.get(po.supplier_id) if po.supplier_id else None
        base.purchase_request_title = pr_map.get(po.purchase_request_id) if po.purchase_request_id else None
        base.rfq_number = rfq_map.get(po.rfq_id) if po.rfq_id else None
        base.approval_id = approval_map.get(po.id)
        results.append(base)
    return results


@router.post("/", response_model=PurchaseOrderResponse, status_code=status.HTTP_201_CREATED)
def create_purchase_order(
    data: PurchaseOrderCreate,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager", "approver")
    ),
    db: Session = Depends(get_db),
):
    if data.status not in ("Draft", "Issued"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Purchase Orders cannot be created directly in status '{data.status}'.",
        )
    if data.supplier_id is not None:
        sup = (
            db.query(Supplier)
            .filter(
                Supplier.id == data.supplier_id,
                Supplier.organization_id == membership.organization_id,
            )
            .first()
        )
        if not sup:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Supplier not found in organization.")
    if data.purchase_request_id is not None:
        pr = (
            db.query(PurchaseRequest)
            .filter(
                PurchaseRequest.id == data.purchase_request_id,
                PurchaseRequest.organization_id == membership.organization_id,
            )
            .first()
        )
        if not pr:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Purchase request not found in organization.")
    if data.quotation_id is not None:
        quot = (
            db.query(Quotation)
            .filter(
                Quotation.id == data.quotation_id,
                Quotation.organization_id == membership.organization_id,
            )
            .first()
        )
        if not quot:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found in organization.")

    po = PurchaseOrder(
        **data.model_dump(),
        organization_id=membership.organization_id,
        created_by=membership.user_id,
    )
    db.add(po)
    db.commit()
    db.refresh(po)
    return _enrich_po_responses(db, [po], membership.organization_id)[0]


@router.post(
    "/generate",
    response_model=PurchaseOrderResponse,
    status_code=status.HTTP_201_CREATED,
)
def generate_purchase_order_endpoint(
    payload: PurchaseOrderGenerateRequest,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db),
):
    po, approval, ctx = generate_purchase_order_from_quotation(
        db,
        membership=membership,
        quotation_id=payload.quotation_id,
        notes=payload.notes,
    )
    resp = PurchaseOrderResponse.model_validate(po)
    resp.supplier_name = ctx.supplier.name
    resp.purchase_request_title = ctx.purchase_request.title
    resp.rfq_number = ctx.rfq.rfq_number if ctx.rfq else None
    resp.approval_id = approval.id
    return resp


@router.get("/", response_model=list[PurchaseOrderResponse])
def list_purchase_orders(
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    pos = (
        db.query(PurchaseOrder)
        .filter(PurchaseOrder.organization_id == membership.organization_id)
        .order_by(PurchaseOrder.created_at.desc())
        .all()
    )
    po_list = pos if isinstance(pos, list) else []
    return _enrich_po_responses(db, po_list, membership.organization_id)


@router.get("/approvers", response_model=list[EligibleApproverResponse])
def list_po_approvers(
    exclude_user_id: UUID | None = Query(default=None),
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager", "approver")
    ),
    db: Session = Depends(get_db),
):
    return list_eligible_approvers_for_org(
        db,
        organization_id=membership.organization_id,
        exclude_user_id=exclude_user_id,
    )


@router.get("/{po_id}", response_model=PurchaseOrderResponse)
def get_purchase_order(
    po_id: UUID,
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    po = (
        db.query(PurchaseOrder)
        .filter(
            PurchaseOrder.id == po_id,
            PurchaseOrder.organization_id == membership.organization_id,
        )
        .first()
    )

    if not po:
        raise HTTPException(status_code=404, detail="Purchase order not found")

    return _enrich_po_responses(db, [po], membership.organization_id)[0]


@router.patch("/{po_id}/status", response_model=PurchaseOrderResponse)
def update_po_status(
    po_id: UUID,
    data: PurchaseOrderStatusUpdate,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db),
):
    po = transition_po_lifecycle_status(
        db,
        membership=membership,
        po_id=po_id,
        target_status=data.status,
    )
    return _enrich_po_responses(db, [po], membership.organization_id)[0]


@router.post("/{po_id}/assign-approver", response_model=PurchaseOrderResponse)
def assign_purchase_order_approver(
    po_id: UUID,
    payload: POAssignApproverRequest,
    membership: OrganizationMember = Depends(require_roles("owner", "admin")),
    db: Session = Depends(get_db),
):
    po = assign_po_approver(
        db,
        membership=membership,
        po_id=po_id,
        approver_user_id=payload.approver_user_id,
    )
    return _enrich_po_responses(db, [po], membership.organization_id)[0]


@router.post("/{po_id}/approve", response_model=PurchaseOrderResponse)
def approve_purchase_order(
    po_id: UUID,
    payload: POApproveRequest | None = None,
    membership: OrganizationMember = Depends(require_roles("owner", "admin", "approver")),
    db: Session = Depends(get_db),
):
    po, _ = decide_po_approval(
        db,
        membership=membership,
        po_id=po_id,
        decision="approved",
        comments=payload.comments if payload else None,
    )
    return _enrich_po_responses(db, [po], membership.organization_id)[0]


@router.post("/{po_id}/reject", response_model=PurchaseOrderResponse)
def reject_purchase_order(
    po_id: UUID,
    payload: PORejectRequest,
    membership: OrganizationMember = Depends(require_roles("owner", "admin", "approver")),
    db: Session = Depends(get_db),
):
    po, _ = decide_po_approval(
        db,
        membership=membership,
        po_id=po_id,
        decision="rejected",
        comments=payload.reason,
    )
    return _enrich_po_responses(db, [po], membership.organization_id)[0]


@router.post("/{po_id}/request-changes", response_model=PurchaseOrderResponse)
def request_changes_purchase_order(
    po_id: UUID,
    payload: PORequestChangesRequest,
    membership: OrganizationMember = Depends(require_roles("owner", "admin", "approver")),
    db: Session = Depends(get_db),
):
    po, _ = decide_po_approval(
        db,
        membership=membership,
        po_id=po_id,
        decision="changes_requested",
        comments=payload.reason,
    )
    return _enrich_po_responses(db, [po], membership.organization_id)[0]


@router.post("/{po_id}/resubmit", response_model=PurchaseOrderResponse)
def resubmit_purchase_order_endpoint(
    po_id: UUID,
    payload: POResubmitRequest,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db),
):
    po, _ = resubmit_purchase_order(
        db,
        membership=membership,
        po_id=po_id,
        payload=payload,
    )
    return _enrich_po_responses(db, [po], membership.organization_id)[0]


@router.get("/{po_id}/approval-history", response_model=POApprovalHistoryResponse)
def get_purchase_order_approval_history(
    po_id: UUID,
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    po, cycles, audit_events = get_po_approval_history(
        db,
        organization_id=membership.organization_id,
        po_id=po_id,
    )
    enriched_po = _enrich_po_responses(db, [po], membership.organization_id)[0]
    return POApprovalHistoryResponse(
        purchase_order=enriched_po,
        approval_cycles=[POApprovalCycleResponse.model_validate(c) for c in cycles],
        audit_events=[POAuditEventResponse.model_validate(e) for e in audit_events],
    )


# ---------------------------------------------------------------------------
# Phase 6.4 — PO Document Generation, Dispatch, Delivery & Cancellation
# ---------------------------------------------------------------------------

@router.post("/{po_id}/generate-pdf", response_model=PODocumentResponse)
def generate_po_pdf_endpoint(
    po_id: UUID,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db),
):
    doc, _ = generate_purchase_order_pdf(db, membership=membership, po_id=po_id)
    return PODocumentResponse.model_validate(doc)


@router.get("/{po_id}/pdf")
def download_po_pdf_endpoint(
    po_id: UUID,
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    doc, content = get_po_pdf_download(
        db,
        organization_id=membership.organization_id,
        po_id=po_id,
    )
    return Response(
        content=content,
        media_type=doc.content_type or "application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{doc.file_name}"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )


@router.get("/{po_id}/documents", response_model=list[PODocumentResponse])
def list_po_documents_endpoint(
    po_id: UUID,
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    docs = list_po_documents(db, organization_id=membership.organization_id, po_id=po_id)
    return [PODocumentResponse.model_validate(d) for d in docs]


@router.post("/{po_id}/dispatch", response_model=PODispatchActionResponse)
def dispatch_po_endpoint(
    po_id: UUID,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db),
):
    dispatch, attempt = dispatch_purchase_order(db, membership=membership, po_id=po_id)
    po = (
        db.query(PurchaseOrder)
        .filter(
            PurchaseOrder.id == po_id,
            PurchaseOrder.organization_id == membership.organization_id,
        )
        .first()
    )
    enriched_po = _enrich_po_responses(db, [po], membership.organization_id)[0]
    return PODispatchActionResponse(
        purchase_order=enriched_po,
        dispatch=PODispatchResponse.model_validate(dispatch),
        latest_attempt=PODispatchAttemptResponse.model_validate(attempt),
    )


@router.post("/{po_id}/dispatch/retry", response_model=PODispatchActionResponse)
def retry_dispatch_po_endpoint(
    po_id: UUID,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db),
):
    dispatch, attempt = retry_purchase_order_dispatch(db, membership=membership, po_id=po_id)
    po = (
        db.query(PurchaseOrder)
        .filter(
            PurchaseOrder.id == po_id,
            PurchaseOrder.organization_id == membership.organization_id,
        )
        .first()
    )
    enriched_po = _enrich_po_responses(db, [po], membership.organization_id)[0]
    return PODispatchActionResponse(
        purchase_order=enriched_po,
        dispatch=PODispatchResponse.model_validate(dispatch),
        latest_attempt=PODispatchAttemptResponse.model_validate(attempt),
    )


@router.post("/{po_id}/dispatch/reconcile", response_model=PODispatchActionResponse)
def reconcile_dispatch_po_endpoint(
    po_id: UUID,
    payload: PODispatchReconcileRequest,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db),
):
    dispatch, attempt = reconcile_purchase_order_dispatch(
        db,
        membership=membership,
        po_id=po_id,
        outcome=payload.outcome,
        provider_message_id=payload.provider_message_id,
        notes=payload.notes,
    )
    po = (
        db.query(PurchaseOrder)
        .filter(
            PurchaseOrder.id == po_id,
            PurchaseOrder.organization_id == membership.organization_id,
        )
        .first()
    )
    enriched_po = _enrich_po_responses(db, [po], membership.organization_id)[0]
    return PODispatchActionResponse(
        purchase_order=enriched_po,
        dispatch=PODispatchResponse.model_validate(dispatch),
        latest_attempt=PODispatchAttemptResponse.model_validate(attempt),
    )


@router.get("/{po_id}/dispatch-history", response_model=PODispatchHistoryResponse)
def get_po_dispatch_history_endpoint(
    po_id: UUID,
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    po, dispatches, attempts = get_po_dispatch_history(
        db,
        organization_id=membership.organization_id,
        po_id=po_id,
    )
    enriched_po = _enrich_po_responses(db, [po], membership.organization_id)[0]
    return PODispatchHistoryResponse(
        purchase_order=enriched_po,
        dispatches=[PODispatchResponse.model_validate(d) for d in dispatches],
        attempts=[PODispatchAttemptResponse.model_validate(a) for a in attempts],
    )


@router.post("/{po_id}/confirm-delivery", response_model=PurchaseOrderResponse)
def confirm_po_delivery_endpoint(
    po_id: UUID,
    payload: POConfirmDeliveryRequest | None = None,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db),
):
    po, _ = buyer_confirm_delivery(
        db,
        membership=membership,
        po_id=po_id,
        delivery_date=payload.delivery_date if payload else None,
        received_quantity=payload.received_quantity if payload else None,
        notes=payload.notes if payload else None,
    )
    return _enrich_po_responses(db, [po], membership.organization_id)[0]


@router.post("/{po_id}/cancel", response_model=PurchaseOrderResponse)
def cancel_po_endpoint(
    po_id: UUID,
    payload: POCancelRequest,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db),
):
    po = cancel_purchase_order(
        db,
        membership=membership,
        po_id=po_id,
        reason=payload.reason,
        override_in_transit=payload.override_in_transit,
    )
    return _enrich_po_responses(db, [po], membership.organization_id)[0]


@router.get("/{po_id}/shipment", response_model=POExecutionOverviewResponse)
def get_po_shipment_and_lifecycle_endpoint(
    po_id: UUID,
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    detail = get_po_shipment_and_lifecycle_detail(
        db,
        organization_id=membership.organization_id,
        po_id=po_id,
    )
    enriched_po = _enrich_po_responses(db, [detail["purchase_order"]], membership.organization_id)[0]
    return POExecutionOverviewResponse(
        purchase_order=enriched_po,
        documents=[PODocumentResponse.model_validate(d) for d in detail["documents"]],
        dispatches=[PODispatchResponse.model_validate(d) for d in detail["dispatches"]],
        dispatch_attempts=[PODispatchAttemptResponse.model_validate(a) for a in detail["dispatch_attempts"]],
        current_acknowledgement=(
            POAcknowledgementResponse.model_validate(detail["current_acknowledgement"])
            if detail["current_acknowledgement"]
            else None
        ),
        acknowledgements=[POAcknowledgementResponse.model_validate(a) for a in detail["acknowledgements"]],
        shipments=[POShipmentResponse.model_validate(s) for s in detail["shipments"]],
        delivery_confirmations=[
            PODeliveryConfirmationResponse.model_validate(c)
            for c in detail["delivery_confirmations"]
        ],
        audit_events=[POAuditEventResponse.model_validate(e) for e in detail["audit_events"]],
    )


@router.get("/{po_id}/shipments/{shipment_id}/document")
def download_po_shipment_document(
    po_id: UUID,
    shipment_id: UUID,
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    filename, content = get_po_shipment_supporting_doc(
        db,
        organization_id=membership.organization_id,
        po_id=po_id,
        shipment_id=shipment_id,
    )
    safe_name = sanitize_filename(filename, "shipment_document")
    mime_type, _ = mimetypes.guess_type(safe_name)
    return Response(
        content=content,
        media_type=mime_type or "application/octet-stream",
        headers={
            "Content-Disposition": f'attachment; filename="{safe_name}"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )


@router.get("/{po_id}/deliveries/{confirmation_id}/proof")
def download_po_delivery_proof(
    po_id: UUID,
    confirmation_id: UUID,
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    filename, content = get_po_delivery_proof_doc(
        db,
        organization_id=membership.organization_id,
        po_id=po_id,
        confirmation_id=confirmation_id,
    )
    safe_name = sanitize_filename(filename, "delivery_proof")
    mime_type, _ = mimetypes.guess_type(safe_name)
    return Response(
        content=content,
        media_type=mime_type or "application/octet-stream",
        headers={
            "Content-Disposition": f'attachment; filename="{safe_name}"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )
