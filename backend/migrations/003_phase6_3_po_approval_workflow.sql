-- =============================================================================
-- ProcureFlow AI — Phase 6.3
-- Migration: 003_phase6_3_po_approval_workflow.sql
--
-- Prerequisites:
--   - Phase 6 Task 6.1.1 migration (001_phase6_rfq_and_procurement_automation.sql)
--   - Phase 6 Task 6.3.1 migration (002_phase6_3_1_po_line_items_and_sequence.sql)
--
-- Purpose:
--   1. Persist PO creator (created_by) for strict separation-of-duties controls.
--   2. Add assigned_approver_id, revision_number, resubmitted_at, and
--      last_change_request_reason on purchase_orders.
--   3. Add assigned_to_user_id, assigned_by_user_id, assigned_at, cycle_number,
--      and requested_by_user_id on approvals for full multi-cycle history.
--   4. Add supporting indexes for pending approval queues & assignment lookups.
--
-- Rollback Considerations:
--   - DROP INDEX IF EXISTS ix_approvals_org_assigned_decision;
--   - DROP INDEX IF EXISTS ix_approvals_po_cycle;
--   - DROP INDEX IF EXISTS ix_purchase_orders_org_approver_status;
--   - ALTER TABLE approvals DROP COLUMN IF EXISTS requested_by_user_id,
--     DROP COLUMN IF EXISTS cycle_number, DROP COLUMN IF EXISTS assigned_at,
--     DROP COLUMN IF EXISTS assigned_by_user_id, DROP COLUMN IF EXISTS assigned_to_user_id;
--   - ALTER TABLE purchase_orders DROP COLUMN IF EXISTS last_change_request_reason,
--     DROP COLUMN IF EXISTS resubmitted_at, DROP COLUMN IF EXISTS revision_number,
--     DROP COLUMN IF EXISTS assigned_approver_id, DROP COLUMN IF EXISTS created_by;
-- =============================================================================

BEGIN;

-- 1. Extend purchase_orders
ALTER TABLE purchase_orders
    ADD COLUMN IF NOT EXISTS created_by UUID NULL,
    ADD COLUMN IF NOT EXISTS assigned_approver_id UUID NULL,
    ADD COLUMN IF NOT EXISTS revision_number INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS resubmitted_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS last_change_request_reason TEXT NULL;

CREATE INDEX IF NOT EXISTS ix_purchase_orders_org_approver_status
    ON purchase_orders (organization_id, assigned_approver_id, approval_status);

-- 2. Extend approvals
ALTER TABLE approvals
    ADD COLUMN IF NOT EXISTS assigned_to_user_id UUID NULL,
    ADD COLUMN IF NOT EXISTS assigned_by_user_id UUID NULL,
    ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS cycle_number INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS requested_by_user_id UUID NULL;

CREATE INDEX IF NOT EXISTS ix_approvals_po_cycle
    ON approvals (purchase_order_id, cycle_number);

CREATE INDEX IF NOT EXISTS ix_approvals_org_assigned_decision
    ON approvals (organization_id, assigned_to_user_id, decision);

COMMIT;
