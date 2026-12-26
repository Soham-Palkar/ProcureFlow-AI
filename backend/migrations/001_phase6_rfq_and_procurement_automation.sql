-- =============================================================================
-- ProcureFlow AI — Phase 6, Sprint 1, Task 6.1.1
-- Migration: 001_phase6_rfq_and_procurement_automation.sql
--
-- Purpose:
--   1. Create rfqs
--   2. Create rfq_invitations
--   3. Create procurement_audit_logs
--   4. Extend quotations with RFQ & supplier portal fields
--   5. Extend approvals with quotation, supplier, and purchase order fields
--   6. Extend purchase_orders with RFQ, commercial, approval, and dispatch fields
--
-- Notes:
--   - Preserves full backward compatibility with Phases 1-5.
--   - Does NOT drop or rename existing tables or columns.
--   - Safe to review and execute in Supabase PostgreSQL SQL Editor.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Create rfqs
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS rfqs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    purchase_request_id UUID NOT NULL REFERENCES purchase_requests(id) ON DELETE CASCADE,
    rfq_number VARCHAR(50) NOT NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT NULL,
    category VARCHAR(100) NULL,
    quantity INTEGER NOT NULL,
    unit VARCHAR(50) NULL,
    specifications JSONB NOT NULL DEFAULT '{}'::jsonb,
    delivery_requirements TEXT NULL,
    required_by DATE NULL,
    submission_deadline TIMESTAMPTZ NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'draft',
    created_by UUID NOT NULL,
    published_at TIMESTAMPTZ NULL,
    closed_at TIMESTAMPTZ NULL,
    closure_reason TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_rfqs_organization_rfq_number UNIQUE (organization_id, rfq_number),
    CONSTRAINT ck_rfqs_status CHECK (
        status IN ('draft', 'published', 'closed', 'expired', 'cancelled')
    )
);

CREATE INDEX IF NOT EXISTS ix_rfqs_organization_status
    ON rfqs (organization_id, status);

CREATE INDEX IF NOT EXISTS ix_rfqs_purchase_request_id
    ON rfqs (purchase_request_id);

CREATE INDEX IF NOT EXISTS ix_rfqs_status_submission_deadline
    ON rfqs (status, submission_deadline);


-- -----------------------------------------------------------------------------
-- 2. Create rfq_invitations
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS rfq_invitations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    rfq_id UUID NOT NULL REFERENCES rfqs(id) ON DELETE CASCADE,
    supplier_id UUID NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
    supplier_email VARCHAR(255) NOT NULL,
    token_hash VARCHAR(128) NULL UNIQUE,
    token_expires_at TIMESTAMPTZ NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'pending',
    invited_at TIMESTAMPTZ NULL,
    last_viewed_at TIMESTAMPTZ NULL,
    submitted_at TIMESTAMPTZ NULL,
    declined_at TIMESTAMPTZ NULL,
    decline_reason TEXT NULL,
    reminder_count INTEGER NOT NULL DEFAULT 0,
    last_reminded_at TIMESTAMPTZ NULL,
    last_email_status VARCHAR(30) NULL,
    last_email_error TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_rfq_invitations_rfq_supplier UNIQUE (rfq_id, supplier_id),
    CONSTRAINT ck_rfq_invitations_status CHECK (
        status IN (
            'pending',
            'sent',
            'delivery_failed',
            'viewed',
            'submitted',
            'declined',
            'expired',
            'revoked'
        )
    )
);

CREATE INDEX IF NOT EXISTS ix_rfq_invitations_organization_rfq
    ON rfq_invitations (organization_id, rfq_id);

CREATE INDEX IF NOT EXISTS ix_rfq_invitations_token_hash
    ON rfq_invitations (token_hash);


-- -----------------------------------------------------------------------------
-- 3. Create procurement_audit_logs
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS procurement_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    entity_type VARCHAR(50) NOT NULL,
    entity_id UUID NOT NULL,
    action VARCHAR(60) NOT NULL,
    actor_type VARCHAR(30) NOT NULL,
    actor_id UUID NULL,
    actor_label VARCHAR(255) NULL,
    previous_status VARCHAR(40) NULL,
    new_status VARCHAR(40) NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_procurement_audit_logs_entity_type CHECK (
        entity_type IN (
            'purchase_request',
            'rfq',
            'rfq_invitation',
            'quotation',
            'approval',
            'purchase_order'
        )
    ),
    CONSTRAINT ck_procurement_audit_logs_actor_type CHECK (
        actor_type IN ('user', 'supplier_token', 'system')
    )
);

CREATE INDEX IF NOT EXISTS ix_procurement_audit_logs_org_entity_created
    ON procurement_audit_logs (organization_id, entity_type, entity_id, created_at DESC);


-- -----------------------------------------------------------------------------
-- 4. Extend quotations (canonical FK owner for rfq_id and rfq_invitation_id)
-- -----------------------------------------------------------------------------
ALTER TABLE quotations
    ADD COLUMN IF NOT EXISTS rfq_id UUID NULL REFERENCES rfqs(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS rfq_invitation_id UUID NULL REFERENCES rfq_invitations(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS submission_source VARCHAR(30) NOT NULL DEFAULT 'internal_upload',
    ADD COLUMN IF NOT EXISTS supplier_notes TEXT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'uq_quotations_rfq_invitation_id'
    ) THEN
        ALTER TABLE quotations
            ADD CONSTRAINT uq_quotations_rfq_invitation_id UNIQUE (rfq_invitation_id);
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'ck_quotations_submission_source'
    ) THEN
        ALTER TABLE quotations
            ADD CONSTRAINT ck_quotations_submission_source CHECK (
                submission_source IN ('internal_upload', 'supplier_portal')
            );
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS ix_quotations_rfq_id
    ON quotations (rfq_id);


-- -----------------------------------------------------------------------------
-- 5. Extend approvals
-- -----------------------------------------------------------------------------
ALTER TABLE approvals
    ADD COLUMN IF NOT EXISTS approval_type VARCHAR(30) NOT NULL DEFAULT 'purchase_request',
    ADD COLUMN IF NOT EXISTS quotation_id UUID NULL REFERENCES quotations(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS supplier_id UUID NULL REFERENCES suppliers(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS purchase_order_id UUID NULL REFERENCES purchase_orders(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS approver_user_id UUID NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'ck_approvals_approval_type'
    ) THEN
        ALTER TABLE approvals
            ADD CONSTRAINT ck_approvals_approval_type CHECK (
                approval_type IN ('purchase_request', 'purchase_order')
            );
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS ix_approvals_quotation_id
    ON approvals (quotation_id);

CREATE INDEX IF NOT EXISTS ix_approvals_purchase_order_id
    ON approvals (purchase_order_id);


-- -----------------------------------------------------------------------------
-- 6. Extend purchase_orders
--    Legacy rows retain approval_status = 'approved' via column default so
--    existing Issued/In Transit/Delivered orders do not revert to pending.
-- -----------------------------------------------------------------------------
ALTER TABLE purchase_orders
    ADD COLUMN IF NOT EXISTS rfq_id UUID NULL REFERENCES rfqs(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS currency VARCHAR(10) NOT NULL DEFAULT 'INR',
    ADD COLUMN IF NOT EXISTS delivery_days INTEGER NULL,
    ADD COLUMN IF NOT EXISTS payment_terms TEXT NULL,
    ADD COLUMN IF NOT EXISTS notes TEXT NULL,
    ADD COLUMN IF NOT EXISTS approval_status VARCHAR(30) NOT NULL DEFAULT 'approved',
    ADD COLUMN IF NOT EXISTS approved_by UUID NULL,
    ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS sent_to_supplier_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS supplier_dispatch_status VARCHAR(30) NOT NULL DEFAULT 'not_sent';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'ck_purchase_orders_approval_status'
    ) THEN
        ALTER TABLE purchase_orders
            ADD CONSTRAINT ck_purchase_orders_approval_status CHECK (
                approval_status IN (
                    'pending_approval',
                    'approved',
                    'rejected',
                    'changes_requested'
                )
            );
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'ck_purchase_orders_supplier_dispatch_status'
    ) THEN
        ALTER TABLE purchase_orders
            ADD CONSTRAINT ck_purchase_orders_supplier_dispatch_status CHECK (
                supplier_dispatch_status IN ('not_sent', 'sent', 'failed')
            );
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS ix_purchase_orders_rfq_id
    ON purchase_orders (rfq_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_purchase_orders_active_quotation
    ON purchase_orders (quotation_id)
    WHERE quotation_id IS NOT NULL AND COALESCE(status, '') != 'Cancelled';

COMMIT;
