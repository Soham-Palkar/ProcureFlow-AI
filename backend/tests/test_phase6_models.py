"""
Tests for Phase 6, Sprint 1, Task 6.1.1: Database Design & ORM Models.

Covers:
1. RFQ model creation, defaults, status check constraints, and org-scoped rfq_number uniqueness.
2. RFQInvitation model creation, defaults, duplicate supplier prevention, and token_hash uniqueness.
3. ProcurementAuditLog creation, metadata defaults, entity/actor constraints, and DESC index.
4. Quotation, Approval, and PurchaseOrder extensions & backward compatibility.
5. SQLAlchemy mapper configuration, relationship wiring, PostgreSQL DDL compilation, and migration SQL checks.
"""

import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from unittest.mock import MagicMock

import pytest
from sqlalchemy import CheckConstraint, Index, UniqueConstraint
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import configure_mappers
from sqlalchemy.schema import CreateIndex, CreateTable

import app.models as models_pkg
from app.database.connection import Base
from app.models import (
    AUDIT_ALLOWED_ACTOR_TYPES,
    AUDIT_ALLOWED_ENTITY_TYPES,
    APPROVAL_ALLOWED_TYPES,
    Approval,
    PO_ALLOWED_APPROVAL_STATUSES,
    PO_ALLOWED_SUPPLIER_DISPATCH_STATUSES,
    ProcurementAuditLog,
    PurchaseOrder,
    PurchaseRequest,
    QUOTATION_ALLOWED_SUBMISSION_SOURCES,
    Quotation,
    RFQ,
    RFQInvitation,
    RFQ_ALLOWED_STATUSES,
    RFQ_INVITATION_ALLOWED_STATUSES,
    Supplier,
)
from app.routes.quotations import reset_quotation_analysis
from app.schemas.approval import ApprovalResponse
from app.schemas.purchase_order import PurchaseOrderResponse
from app.schemas.quotation import QuotationResponse


BACKEND_DIR = Path(__file__).resolve().parents[1]
MIGRATION_SQL_PATH = BACKEND_DIR / "migrations" / "001_phase6_rfq_and_procurement_automation.sql"
VERIFICATION_SQL_PATH = BACKEND_DIR / "migrations" / "verify_001_phase6.sql"


# ---------------------------------------------------------------------------
# Helpers & Fixtures
# ---------------------------------------------------------------------------

def _get_constraints(model_cls, constraint_type):
    return [c for c in model_cls.__table__.constraints if isinstance(c, constraint_type)]


def _get_indexes(model_cls):
    return {idx.name: idx for idx in model_cls.__table__.indexes}


@pytest.fixture
def org_id():
    return uuid.uuid4()


@pytest.fixture
def user_id():
    return uuid.uuid4()


@pytest.fixture
def pr_id():
    return uuid.uuid4()


@pytest.fixture
def supplier_id():
    return uuid.uuid4()


@pytest.fixture
def deadline():
    return datetime.now(timezone.utc) + timedelta(days=7)


# ---------------------------------------------------------------------------
# 1-4. RFQ Model Tests
# ---------------------------------------------------------------------------

class TestRFQModel:
    def test_rfq_model_creation(self, org_id, pr_id, user_id, deadline):
        rfq = RFQ(
            organization_id=org_id,
            purchase_request_id=pr_id,
            rfq_number="RFQ-2026-0001",
            title="CNC Milling Spindles",
            description="Water-cooled 15kW spindles",
            category="Tooling",
            quantity=10,
            unit="units",
            specifications={"power": "15 kW", "cooling": "water-cooled"},
            delivery_requirements="FOB Plant A",
            submission_deadline=deadline,
            created_by=user_id,
        )

        assert rfq.organization_id == org_id
        assert rfq.purchase_request_id == pr_id
        assert rfq.rfq_number == "RFQ-2026-0001"
        assert rfq.title == "CNC Milling Spindles"
        assert rfq.quantity == 10
        assert rfq.specifications == {"power": "15 kW", "cooling": "water-cooled"}
        assert rfq.submission_deadline == deadline
        assert rfq.created_by == user_id

    def test_rfq_default_status_and_specs(self, org_id, pr_id, user_id, deadline):
        rfq = RFQ(
            organization_id=org_id,
            purchase_request_id=pr_id,
            rfq_number="RFQ-2026-0002",
            title="Default Check",
            quantity=5,
            submission_deadline=deadline,
            created_by=user_id,
        )

        assert rfq.status == "draft"
        assert rfq.specifications == {}
        assert RFQ.__table__.c.status.server_default is not None
        assert RFQ.__table__.c.updated_at.onupdate is not None

    def test_rfq_status_check_constraint_and_indexes(self):
        assert RFQ_ALLOWED_STATUSES == ("draft", "published", "closed", "expired", "cancelled")

        checks = {c.name: str(c.sqltext) for c in _get_constraints(RFQ, CheckConstraint)}
        assert "ck_rfqs_status" in checks
        for allowed in RFQ_ALLOWED_STATUSES:
            assert allowed in checks["ck_rfqs_status"]

        indexes = _get_indexes(RFQ)
        assert "ix_rfqs_organization_status" in indexes
        assert "ix_rfqs_purchase_request_id" in indexes
        assert "ix_rfqs_status_submission_deadline" in indexes

    def test_rfq_organization_scoped_number_uniqueness(self):
        uniques = {
            c.name: [col.name for col in c.columns]
            for c in _get_constraints(RFQ, UniqueConstraint)
        }
        assert "uq_rfqs_organization_rfq_number" in uniques
        assert uniques["uq_rfqs_organization_rfq_number"] == ["organization_id", "rfq_number"]


# ---------------------------------------------------------------------------
# 5-8. RFQInvitation Model Tests
# ---------------------------------------------------------------------------

class TestRFQInvitationModel:
    def test_rfq_invitation_creation(self, org_id, supplier_id):
        rfq_id = uuid.uuid4()
        inv = RFQInvitation(
            organization_id=org_id,
            rfq_id=rfq_id,
            supplier_id=supplier_id,
            supplier_email="quotes@supplier.example",
            token_hash="abc123sha256hash",
        )

        assert inv.organization_id == org_id
        assert inv.rfq_id == rfq_id
        assert inv.supplier_id == supplier_id
        assert inv.supplier_email == "quotes@supplier.example"
        assert inv.token_hash == "abc123sha256hash"

    def test_rfq_invitation_default_status_and_reminder_count(self, org_id, supplier_id):
        inv = RFQInvitation(
            organization_id=org_id,
            rfq_id=uuid.uuid4(),
            supplier_id=supplier_id,
            supplier_email="sales@supplier.example",
        )

        assert inv.status == "pending"
        assert inv.reminder_count == 0
        assert RFQInvitation.__table__.c.status.server_default is not None
        assert RFQInvitation.__table__.c.reminder_count.server_default is not None

    def test_duplicate_supplier_invitation_constraint(self):
        uniques = {
            c.name: [col.name for col in c.columns]
            for c in _get_constraints(RFQInvitation, UniqueConstraint)
        }
        assert "uq_rfq_invitations_rfq_supplier" in uniques
        assert uniques["uq_rfq_invitations_rfq_supplier"] == ["rfq_id", "supplier_id"]

        checks = {c.name: str(c.sqltext) for c in _get_constraints(RFQInvitation, CheckConstraint)}
        assert "ck_rfq_invitations_status" in checks
        for allowed in RFQ_INVITATION_ALLOWED_STATUSES:
            assert allowed in checks["ck_rfq_invitations_status"]

    def test_token_hash_uniqueness_and_indexes(self):
        token_col = RFQInvitation.__table__.c.token_hash
        assert token_col.unique is True
        assert token_col.nullable is True

        indexes = _get_indexes(RFQInvitation)
        assert "ix_rfq_invitations_organization_rfq" in indexes
        assert "ix_rfq_invitations_token_hash" in indexes


# ---------------------------------------------------------------------------
# 9-10. ProcurementAuditLog Model Tests
# ---------------------------------------------------------------------------

class TestProcurementAuditLogModel:
    def test_audit_log_creation(self, org_id, user_id):
        rfq_id = uuid.uuid4()
        log = ProcurementAuditLog(
            organization_id=org_id,
            entity_type="rfq",
            entity_id=rfq_id,
            action="rfq_created",
            actor_type="user",
            actor_id=user_id,
            actor_label="manager@acme.example",
            previous_status=None,
            new_status="draft",
            details={"rfq_number": "RFQ-2026-0001"},
        )

        assert log.organization_id == org_id
        assert log.entity_type == "rfq"
        assert log.entity_id == rfq_id
        assert log.action == "rfq_created"
        assert log.actor_type == "user"
        assert log.details == {"rfq_number": "RFQ-2026-0001"}

    def test_audit_metadata_defaults_constraints_and_desc_index(self, org_id):
        log = ProcurementAuditLog(
            organization_id=org_id,
            entity_type="purchase_order",
            entity_id=uuid.uuid4(),
            action="po_generated",
            actor_type="system",
        )

        assert log.details == {}
        assert ProcurementAuditLog.__table__.c.details.server_default is not None

        checks = {
            c.name: str(c.sqltext)
            for c in _get_constraints(ProcurementAuditLog, CheckConstraint)
        }
        assert "ck_procurement_audit_logs_entity_type" in checks
        for entity_type in AUDIT_ALLOWED_ENTITY_TYPES:
            assert entity_type in checks["ck_procurement_audit_logs_entity_type"]

        assert "ck_procurement_audit_logs_actor_type" in checks
        for actor_type in AUDIT_ALLOWED_ACTOR_TYPES:
            assert actor_type in checks["ck_procurement_audit_logs_actor_type"]

        indexes = _get_indexes(ProcurementAuditLog)
        assert "ix_procurement_audit_logs_org_entity_created" in indexes
        idx_ddl = str(
            CreateIndex(indexes["ix_procurement_audit_logs_org_entity_created"]).compile(
                dialect=postgresql.dialect()
            )
        )
        assert "created_at DESC" in idx_ddl


# ---------------------------------------------------------------------------
# 11-15. Quotation, Approval, PurchaseOrder Extensions & Compatibility
# ---------------------------------------------------------------------------

class TestExtendedModelsBackwardCompatibility:
    def test_quotation_rfq_relationship_and_canonical_fk(self, org_id, pr_id, supplier_id, user_id, deadline):
        rfq = RFQ(
            id=uuid.uuid4(),
            organization_id=org_id,
            purchase_request_id=pr_id,
            rfq_number="RFQ-2026-0010",
            title="Bearings",
            quantity=100,
            submission_deadline=deadline,
            created_by=user_id,
        )
        invitation = RFQInvitation(
            id=uuid.uuid4(),
            organization_id=org_id,
            rfq_id=rfq.id,
            supplier_id=supplier_id,
            supplier_email="bids@bearings.example",
        )
        quotation = Quotation(
            id=uuid.uuid4(),
            organization_id=org_id,
            supplier_id=supplier_id,
            purchase_request_id=pr_id,
            rfq_id=rfq.id,
            rfq_invitation_id=invitation.id,
            submission_source="supplier_portal",
            supplier_notes="Includes expedited freight",
            total_amount=Decimal("12500.00"),
            currency="USD",
        )

        # Link via SQLAlchemy relationship
        quotation.rfq = rfq
        quotation.rfq_invitation = invitation

        assert quotation.rfq is rfq
        assert quotation.rfq_invitation is invitation
        assert invitation.quotation is quotation
        assert quotation in rfq.quotations
        assert Quotation.__table__.c.rfq_invitation_id.unique is True
        assert QUOTATION_ALLOWED_SUBMISSION_SOURCES == ("internal_upload", "supplier_portal")

    def test_existing_internal_quotation_creation_remains_valid(self, org_id, supplier_id, pr_id):
        quotation = Quotation(
            id=uuid.uuid4(),
            organization_id=org_id,
            supplier_id=supplier_id,
            purchase_request_id=pr_id,
            total_amount=Decimal("5000.00"),
            currency="INR",
            delivery_days=14,
            warranty="12 months",
            payment_terms="Net 30",
            status="received",
            analysis_status="not_analyzed",
            evaluation_status="not_evaluated",
        )

        assert quotation.rfq_id is None
        assert quotation.rfq_invitation_id is None
        assert quotation.submission_source == "internal_upload"
        assert quotation.supplier_notes is None

        # Existing response schema serialization unaffected
        resp = QuotationResponse.model_validate(quotation)
        assert resp.total_amount == Decimal("5000.00")
        assert resp.evaluation_status == "not_evaluated"

        # reset_quotation_analysis still functions without error
        reset_quotation_analysis(quotation)
        assert quotation.analysis_status == "not_analyzed"
        assert quotation.evaluation_status == "not_evaluated"

    def test_existing_approval_creation_remains_valid(self, org_id, pr_id):
        approval = Approval(
            id=uuid.uuid4(),
            organization_id=org_id,
            purchase_request_id=pr_id,
            decision="pending",
            comments="Initial review",
        )

        assert approval.approval_type == "purchase_request"
        assert approval.quotation_id is None
        assert approval.supplier_id is None
        assert approval.purchase_order_id is None
        assert approval.approver_user_id is None
        assert APPROVAL_ALLOWED_TYPES == ("purchase_request", "purchase_order")

        resp = ApprovalResponse.model_validate(approval)
        assert resp.purchase_request_id == pr_id
        assert resp.decision == "pending"

    def test_existing_po_creation_and_legacy_approval_status_default(self, org_id, supplier_id, pr_id):
        po = PurchaseOrder(
            id=uuid.uuid4(),
            organization_id=org_id,
            supplier_id=supplier_id,
            purchase_request_id=pr_id,
            po_number="PO-2026-0042",
            total_amount=Decimal("9800.00"),
            status="Issued",
        )

        # Legacy POs default to approved without breaking existing status behavior
        assert po.approval_status == "approved"
        assert po.currency == "INR"
        assert po.supplier_dispatch_status == "not_sent"
        assert po.rfq_id is None
        assert po.approved_by is None
        assert po.approved_at is None
        assert po.sent_to_supplier_at is None
        assert PO_ALLOWED_APPROVAL_STATUSES == (
            "pending_approval",
            "approved",
            "rejected",
            "changes_requested",
        )
        assert PO_ALLOWED_SUPPLIER_DISPATCH_STATUSES == ("not_sent", "sent", "failed")

        resp = PurchaseOrderResponse.model_validate(po)
        assert resp.po_number == "PO-2026-0042"
        assert resp.total_amount == Decimal("9800.00")
        assert resp.status == "Issued"

        # Partial unique index excludes Cancelled POs with exact casing
        po_indexes = _get_indexes(PurchaseOrder)
        assert "uq_purchase_orders_active_quotation" in po_indexes
        partial_ddl = str(
            CreateIndex(po_indexes["uq_purchase_orders_active_quotation"]).compile(
                dialect=postgresql.dialect()
            )
        )
        assert "UNIQUE INDEX" in partial_ddl
        assert "quotation_id IS NOT NULL" in partial_ddl
        assert "'Cancelled'" in partial_ddl


# ---------------------------------------------------------------------------
# 16-17. Model Registration, Mapper Configuration & Migration Verification
# ---------------------------------------------------------------------------

class TestModelRegistrationAndMigration:
    def test_new_models_registered_and_mappers_configure_cleanly(self):
        configure_mappers()

        expected_exports = {
            "RFQ",
            "RFQInvitation",
            "ProcurementAuditLog",
            "Quotation",
            "Approval",
            "PurchaseOrder",
            "PurchaseRequest",
            "Supplier",
        }
        assert expected_exports.issubset(set(models_pkg.__all__))

        expected_tables = {
            "rfqs",
            "rfq_invitations",
            "procurement_audit_logs",
            "quotations",
            "approvals",
            "purchase_orders",
            "purchase_requests",
            "suppliers",
            "organizations",
        }
        assert expected_tables.issubset(set(Base.metadata.tables.keys()))

        # Compile PostgreSQL CREATE TABLE DDL for all new tables to catch syntax issues
        pg_dialect = postgresql.dialect()
        for table_name in ("rfqs", "rfq_invitations", "procurement_audit_logs"):
            ddl = str(CreateTable(Base.metadata.tables[table_name]).compile(dialect=pg_dialect))
            assert f"CREATE TABLE {table_name}" in ddl

    def test_migration_sql_file_structure_and_idempotency(self):
        assert MIGRATION_SQL_PATH.exists(), f"Missing migration file: {MIGRATION_SQL_PATH}"
        assert VERIFICATION_SQL_PATH.exists(), f"Missing verification file: {VERIFICATION_SQL_PATH}"

        sql = MIGRATION_SQL_PATH.read_text(encoding="utf-8")

        # Dependency order: rfqs before rfq_invitations before quotations alterations
        idx_rfqs = sql.index("CREATE TABLE IF NOT EXISTS rfqs")
        idx_inv = sql.index("CREATE TABLE IF NOT EXISTS rfq_invitations")
        idx_audit = sql.index("CREATE TABLE IF NOT EXISTS procurement_audit_logs")
        idx_quot = sql.index("ALTER TABLE quotations")
        idx_appr = sql.index("ALTER TABLE approvals")
        idx_po = sql.index("ALTER TABLE purchase_orders")

        assert idx_rfqs < idx_inv < idx_quot
        assert idx_audit < idx_quot
        assert idx_quot < idx_appr
        assert idx_rfqs < idx_po

        # Verify critical constraints & partial unique index
        assert "uq_rfqs_organization_rfq_number" in sql
        assert "uq_rfq_invitations_rfq_supplier" in sql
        assert "uq_quotations_rfq_invitation_id" in sql
        assert "ix_procurement_audit_logs_org_entity_created" in sql
        assert "uq_purchase_orders_active_quotation" in sql
        assert "COALESCE(status, '') != 'Cancelled'" in sql
        assert "DROP TABLE" not in sql.upper()

        verify_sql = VERIFICATION_SQL_PATH.read_text(encoding="utf-8")
        assert "information_schema.tables" in verify_sql
        assert "information_schema.columns" in verify_sql
        assert "pg_indexes" in verify_sql
