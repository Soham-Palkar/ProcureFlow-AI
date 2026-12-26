"""
Phase 7 — Procurement Intelligence & Operational Insights API Routes.
"""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.core.auth import get_current_membership, require_roles
from app.database.connection import get_db
from app.models.organization_member import OrganizationMember
from app.schemas.procurement_analytics import (
    AnalyticsOverviewResponse,
    BottlenecksResponse,
    CycleTimeAnalysisResponse,
    QuotationIntelligenceResponse,
    ReportsCatalogResponse,
    SpendAnalysisResponse,
    SupplierPerformanceResponse,
)
from app.services.procurement_analytics_service import (
    export_analytics_csv,
    get_analytics_overview,
    get_cycle_time_analysis,
    get_operational_bottlenecks,
    get_quotation_intelligence,
    get_reports_catalog_and_dictionary,
    get_spend_analysis,
    get_supplier_performance,
)


router = APIRouter(
    prefix="/api/analytics",
    tags=["Procurement Intelligence"],
)


@router.get("/overview", response_model=AnalyticsOverviewResponse)
def analytics_overview(
    preset: str = Query(default="90d"),
    start_date: datetime | None = Query(default=None),
    end_date: datetime | None = Query(default=None),
    currency: str | None = Query(default=None),
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    return get_analytics_overview(
        db,
        organization_id=membership.organization_id,
        preset=preset,
        start_date=start_date,
        end_date=end_date,
        currency=currency,
    )


@router.get("/spend", response_model=SpendAnalysisResponse)
def analytics_spend(
    preset: str = Query(default="90d"),
    start_date: datetime | None = Query(default=None),
    end_date: datetime | None = Query(default=None),
    currency: str | None = Query(default=None),
    category: str | None = Query(default=None),
    supplier_id: UUID | None = Query(default=None),
    purchase_request_id: UUID | None = Query(default=None),
    po_status: str | None = Query(default=None, alias="status"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    return get_spend_analysis(
        db,
        organization_id=membership.organization_id,
        preset=preset,
        start_date=start_date,
        end_date=end_date,
        currency=currency,
        category=category,
        supplier_id=supplier_id,
        purchase_request_id=purchase_request_id,
        po_status=po_status,
        page=page,
        page_size=page_size,
    )


@router.get("/suppliers", response_model=SupplierPerformanceResponse)
def analytics_suppliers(
    preset: str = Query(default="90d"),
    start_date: datetime | None = Query(default=None),
    end_date: datetime | None = Query(default=None),
    currency: str | None = Query(default=None),
    sort_by: str = Query(default="total_spend"),
    sort_dir: str = Query(default="desc"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    return get_supplier_performance(
        db,
        organization_id=membership.organization_id,
        preset=preset,
        start_date=start_date,
        end_date=end_date,
        currency=currency,
        sort_by=sort_by,
        sort_dir=sort_dir,
        page=page,
        page_size=page_size,
    )


@router.get("/quotations", response_model=QuotationIntelligenceResponse)
def analytics_quotations(
    preset: str = Query(default="90d"),
    start_date: datetime | None = Query(default=None),
    end_date: datetime | None = Query(default=None),
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    return get_quotation_intelligence(
        db,
        organization_id=membership.organization_id,
        preset=preset,
        start_date=start_date,
        end_date=end_date,
    )


@router.get("/cycle-times", response_model=CycleTimeAnalysisResponse)
def analytics_cycle_times(
    preset: str = Query(default="90d"),
    start_date: datetime | None = Query(default=None),
    end_date: datetime | None = Query(default=None),
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    return get_cycle_time_analysis(
        db,
        organization_id=membership.organization_id,
        preset=preset,
        start_date=start_date,
        end_date=end_date,
    )


@router.get("/bottlenecks", response_model=BottlenecksResponse)
def analytics_bottlenecks(
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    return get_operational_bottlenecks(
        db,
        organization_id=membership.organization_id,
    )


@router.get("/reports", response_model=ReportsCatalogResponse)
def analytics_reports(
    preset: str = Query(default="90d"),
    start_date: datetime | None = Query(default=None),
    end_date: datetime | None = Query(default=None),
    membership: OrganizationMember = Depends(get_current_membership),
):
    return get_reports_catalog_and_dictionary(
        preset=preset,
        start_date=start_date,
        end_date=end_date,
    )


@router.get("/export/{report_type}")
def analytics_export_csv(
    report_type: str,
    preset: str = Query(default="90d"),
    start_date: datetime | None = Query(default=None),
    end_date: datetime | None = Query(default=None),
    currency: str | None = Query(default=None),
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager", "approver")
    ),
    db: Session = Depends(get_db),
):
    filename, csv_bytes = export_analytics_csv(
        db,
        organization_id=membership.organization_id,
        report_type=report_type,
        preset=preset,
        start_date=start_date,
        end_date=end_date,
        currency=currency,
    )
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )
