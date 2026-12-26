-- =============================================================================
-- ProcureFlow AI — Phase 6.4
-- Migration: 004_phase6_4_po_execution.sql
--
-- Prerequisites (must be applied in order before running this script):
--   1. Phase 5 quotation evaluation columns
--   2. 001_phase6_rfq_and_procurement_automation.sql
--   3. 002_phase6_3_1_po_line_items_and_sequence.sql
--   4. 003_phase6_3_po_approval_workflow.sql
--
-- Purpose:
--   1. Create purchase_order_documents (versioned private PDF metadata & checksums)
--   2. Create purchase_order_dispatches & purchase_order_dispatch_attempts
--      (durable provider-aware dispatch tracking, token hash scoping, retry history)
--   3. Create purchase_order_acknowledgements (revision-scoped supplier responses)
--   4. Create purchase_order_shipments & purchase_order_delivery_confirmations
--   5. Extend purchase_orders with Phase 6.4 execution summary fields and
--      expanded supplier_dispatch_status constraint
--      ('not_sent','pending','sending','sent','failed','reconciliation_required').
--
-- Rollback Guidance (execute in reverse dependency order inside a transaction):
--   - ALTER TABLE purchase_orders DROP CONSTRAINT IF EXISTS ck_purchase_orders_shipment_status,
--       DROP CONSTRAINT IF EXISTS ck_purchase_orders_acknowledgement_status,
--       DROP CONSTRAINT IF EXISTS ck_purchase_orders_supplier_dispatch_status;
--   - Re-add 001 constraint ck_purchase_orders_supplier_dispatch_status
--     CHECK (supplier_dispatch_status IN ('not_sent', 'sent', 'failed')) after data cleanup.
--   - ALTER TABLE purchase_orders DROP COLUMN IF EXISTS cancellation_reason,
--       DROP COLUMN IF EXISTS cancelled_at, DROP COLUMN IF EXISTS delivered_at,
--       DROP COLUMN IF EXISTS shipment_status, DROP COLUMN IF EXISTS acknowledged_at,
--       DROP COLUMN IF EXISTS acknowledgement_status, DROP COLUMN IF EXISTS current_document_id;
--   - DROP TABLE IF EXISTS purchase_order_delivery_confirmations;
--   - DROP TABLE IF EXISTS purchase_order_shipments;
--   - DROP TABLE IF EXISTS purchase_order_acknowledgements;
--   - DROP TABLE IF EXISTS purchase_order_dispatch_attempts;
--   - DROP TABLE IF EXISTS purchase_order_dispatches;
--   - DROP TABLE IF EXISTS purchase_order_documents;
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Create purchase_order_documents
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS purchase_order_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    revision_number INTEGER NOT NULL DEFAULT 1,
    document_type VARCHAR(40) NOT NULL DEFAULT 'official_po_pdf',
    file_name VARCHAR(255) NOT NULL,
    storage_key VARCHAR(500) NOT NULL,
    content_type VARCHAR(100) NOT NULL DEFAULT 'application/pdf',
    file_size_bytes INTEGER NOT NULL,
    sha256_checksum VARCHAR(128) NOT NULL,
    generated_by UUID NULL,
    generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_po_documents_po_rev_type UNIQUE (purchase_order_id, revision_number, document_type),
    CONSTRAINT ck_po_documents_file_size CHECK (file_size_bytes > 0),
    CONSTRAINT ck_po_documents_revision CHECK (revision_number >= 1)
);

CREATE INDEX IF NOT EXISTS ix_po_documents_org_po_rev
    ON purchase_order_documents (organization_id, purchase_order_id, revision_number);


-- -----------------------------------------------------------------------------
-- 2. Create purchase_order_dispatches
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS purchase_order_dispatches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    document_id UUID NULL REFERENCES purchase_order_documents(id) ON DELETE SET NULL,
    supplier_id UUID NULL REFERENCES suppliers(id) ON DELETE SET NULL,
    revision_number INTEGER NOT NULL DEFAULT 1,
    recipient_email VARCHAR(255) NOT NULL,
    dispatch_status VARCHAR(30) NOT NULL DEFAULT 'pending',
    attempt_count INTEGER NOT NULL DEFAULT 0,
    last_attempt_at TIMESTAMPTZ NULL,
    sent_at TIMESTAMPTZ NULL,
    provider VARCHAR(40) NULL,
    provider_message_id VARCHAR(255) NULL,
    failure_category VARCHAR(60) NULL,
    error_message TEXT NULL,
    idempotency_key VARCHAR(128) NULL,
    reconciled_at TIMESTAMPTZ NULL,
    reconciled_by UUID NULL,
    reconciliation_notes TEXT NULL,
    token_hash VARCHAR(128) NULL UNIQUE,
    token_expires_at TIMESTAMPTZ NULL,
    token_revoked_at TIMESTAMPTZ NULL,
    dispatched_by UUID NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_po_dispatches_po_revision UNIQUE (purchase_order_id, revision_number),
    CONSTRAINT ck_po_dispatches_status CHECK (
        dispatch_status IN ('not_sent', 'pending', 'sending', 'sent', 'failed', 'reconciliation_required')
    )
);

CREATE INDEX IF NOT EXISTS ix_po_dispatches_org_po
    ON purchase_order_dispatches (organization_id, purchase_order_id);

CREATE INDEX IF NOT EXISTS ix_po_dispatches_token_hash
    ON purchase_order_dispatches (token_hash);

-- Ensure hardening columns & CHECK constraint apply if an earlier draft of 004 ran
ALTER TABLE purchase_order_dispatches
    ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128) NULL,
    ADD COLUMN IF NOT EXISTS reconciled_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS reconciled_by UUID NULL,
    ADD COLUMN IF NOT EXISTS reconciliation_notes TEXT NULL;

ALTER TABLE purchase_order_dispatches
    DROP CONSTRAINT IF EXISTS ck_po_dispatches_status;

ALTER TABLE purchase_order_dispatches
    ADD CONSTRAINT ck_po_dispatches_status CHECK (
        dispatch_status IN ('not_sent', 'pending', 'sending', 'sent', 'failed', 'reconciliation_required')
    );


-- -----------------------------------------------------------------------------
-- 3. Create purchase_order_dispatch_attempts (append-only attempt history)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS purchase_order_dispatch_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    dispatch_id UUID NOT NULL REFERENCES purchase_order_dispatches(id) ON DELETE CASCADE,
    purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    attempt_number INTEGER NOT NULL,
    revision_number INTEGER NOT NULL DEFAULT 1,
    recipient_email VARCHAR(255) NOT NULL,
    provider VARCHAR(40) NOT NULL,
    status VARCHAR(30) NOT NULL,
    provider_message_id VARCHAR(255) NULL,
    failure_category VARCHAR(60) NULL,
    error_message TEXT NULL,
    idempotency_key VARCHAR(128) NULL,
    reconciled_at TIMESTAMPTZ NULL,
    reconciled_by UUID NULL,
    reconciliation_notes TEXT NULL,
    attempted_by UUID NULL,
    attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_po_dispatch_attempts_status CHECK (status IN ('sending', 'sent', 'failed'))
);

CREATE INDEX IF NOT EXISTS ix_po_dispatch_attempts_org_po
    ON purchase_order_dispatch_attempts (organization_id, purchase_order_id, attempted_at DESC);

ALTER TABLE purchase_order_dispatch_attempts
    ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128) NULL,
    ADD COLUMN IF NOT EXISTS reconciled_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS reconciled_by UUID NULL,
    ADD COLUMN IF NOT EXISTS reconciliation_notes TEXT NULL;


-- -----------------------------------------------------------------------------
-- 4. Create purchase_order_acknowledgements
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS purchase_order_acknowledgements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    dispatch_id UUID NULL REFERENCES purchase_order_dispatches(id) ON DELETE SET NULL,
    supplier_id UUID NULL REFERENCES suppliers(id) ON DELETE SET NULL,
    revision_number INTEGER NOT NULL DEFAULT 1,
    status VARCHAR(40) NOT NULL,
    reason TEXT NULL,
    supplier_reference VARCHAR(255) NULL,
    comments TEXT NULL,
    acknowledged_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_po_acknowledgements_po_revision UNIQUE (purchase_order_id, revision_number),
    CONSTRAINT ck_po_acknowledgements_status CHECK (status IN ('acknowledged', 'issue_raised'))
);

CREATE INDEX IF NOT EXISTS ix_po_acknowledgements_org_po
    ON purchase_order_acknowledgements (organization_id, purchase_order_id);


-- -----------------------------------------------------------------------------
-- 5. Create purchase_order_shipments
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS purchase_order_shipments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    supplier_id UUID NULL REFERENCES suppliers(id) ON DELETE SET NULL,
    revision_number INTEGER NOT NULL DEFAULT 1,
    shipment_reference VARCHAR(120) NOT NULL,
    carrier VARCHAR(120) NOT NULL,
    tracking_number VARCHAR(120) NOT NULL,
    dispatched_at TIMESTAMPTZ NULL,
    estimated_delivery_date TIMESTAMPTZ NULL,
    shipment_notes TEXT NULL,
    supporting_document_name VARCHAR(255) NULL,
    supporting_document_key VARCHAR(500) NULL,
    status VARCHAR(40) NOT NULL DEFAULT 'in_transit',
    submitted_by_actor VARCHAR(40) NOT NULL DEFAULT 'supplier_token',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_po_shipments_status CHECK (
        status IN ('in_transit', 'delivery_reported', 'delivered', 'cancelled')
    )
);

CREATE INDEX IF NOT EXISTS ix_po_shipments_org_po
    ON purchase_order_shipments (organization_id, purchase_order_id, created_at DESC);


-- -----------------------------------------------------------------------------
-- 6. Create purchase_order_delivery_confirmations
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS purchase_order_delivery_confirmations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    shipment_id UUID NULL REFERENCES purchase_order_shipments(id) ON DELETE SET NULL,
    revision_number INTEGER NOT NULL DEFAULT 1,
    source VARCHAR(30) NOT NULL,
    delivery_date TIMESTAMPTZ NOT NULL,
    received_quantity NUMERIC(12, 2) NULL,
    line_item_receipts JSONB NOT NULL DEFAULT '[]'::jsonb,
    notes TEXT NULL,
    proof_document_name VARCHAR(255) NULL,
    proof_document_key VARCHAR(500) NULL,
    confirmed_by_user_id UUID NULL,
    confirmed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_po_delivery_source CHECK (source IN ('supplier_report', 'buyer_confirmation'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_po_delivery_buyer_confirmation
    ON purchase_order_delivery_confirmations (purchase_order_id)
    WHERE source = 'buyer_confirmation';

CREATE UNIQUE INDEX IF NOT EXISTS uq_po_delivery_supplier_report
    ON purchase_order_delivery_confirmations (purchase_order_id, revision_number)
    WHERE source = 'supplier_report';

CREATE INDEX IF NOT EXISTS ix_po_delivery_confirmations_org_po
    ON purchase_order_delivery_confirmations (organization_id, purchase_order_id);


-- -----------------------------------------------------------------------------
-- 7. Extend purchase_orders safely
-- -----------------------------------------------------------------------------
ALTER TABLE purchase_orders
    ADD COLUMN IF NOT EXISTS current_document_id UUID NULL REFERENCES purchase_order_documents(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS acknowledgement_status VARCHAR(40) NOT NULL DEFAULT 'not_sent',
    ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS shipment_status VARCHAR(40) NOT NULL DEFAULT 'not_shipped',
    ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS cancellation_reason TEXT NULL;

ALTER TABLE purchase_orders
    DROP CONSTRAINT IF EXISTS ck_purchase_orders_supplier_dispatch_status;

ALTER TABLE purchase_orders
    ADD CONSTRAINT ck_purchase_orders_supplier_dispatch_status CHECK (
        supplier_dispatch_status IN ('not_sent', 'pending', 'sending', 'sent', 'failed', 'reconciliation_required')
    );

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'ck_purchase_orders_acknowledgement_status'
    ) THEN
        ALTER TABLE purchase_orders
            ADD CONSTRAINT ck_purchase_orders_acknowledgement_status CHECK (
                acknowledgement_status IN ('not_sent', 'pending', 'acknowledged', 'issue_raised')
            );
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'ck_purchase_orders_shipment_status'
    ) THEN
        ALTER TABLE purchase_orders
            ADD CONSTRAINT ck_purchase_orders_shipment_status CHECK (
                shipment_status IN ('not_shipped', 'in_transit', 'delivery_reported', 'delivered', 'cancelled')
            );
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS ix_purchase_orders_org_exec_status
    ON purchase_orders (organization_id, supplier_dispatch_status, acknowledgement_status, shipment_status);

COMMIT;
