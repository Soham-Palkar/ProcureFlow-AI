-- =============================================================================
-- ProcureFlow AI — Phase 6, Sprint 3, Task 6.3.1
-- Migration: 002_phase6_3_1_po_line_items_and_sequence.sql
--
-- Prerequisites:
--   - Phase 5 quotation evaluation columns on quotations.
--   - Phase 6 Task 6.1.1 migration (001_phase6_rfq_and_procurement_automation.sql).
--
-- Purpose:
--   1. Add line_items JSONB column to purchase_orders for authoritative PO item snapshots.
--   2. Create concurrency-safe sequence po_number_seq for human-readable PO numbers.
--   3. Add unique constraint uq_purchase_orders_org_po_number (organization_id, po_number).
--   4. Add partial unique index uq_approvals_active_purchase_order to prevent duplicate
--      pending PO approval records.
--
-- Rollback Considerations:
--   - DROP INDEX IF EXISTS uq_approvals_active_purchase_order;
--   - ALTER TABLE purchase_orders DROP CONSTRAINT IF EXISTS uq_purchase_orders_org_po_number;
--   - DROP SEQUENCE IF EXISTS po_number_seq;
--   - ALTER TABLE purchase_orders DROP COLUMN IF EXISTS line_items;
-- =============================================================================

BEGIN;

-- 1. Line-item snapshot column on purchase_orders
ALTER TABLE purchase_orders
    ADD COLUMN IF NOT EXISTS line_items JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 2. Transaction-safe monotonic sequence for PO numbers (PO-YYYY-NNNNN)
CREATE SEQUENCE IF NOT EXISTS po_number_seq
    AS BIGINT
    INCREMENT BY 1
    MINVALUE 1
    START WITH 1;

-- 3. Enforce unique PO numbers per organization
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'uq_purchase_orders_org_po_number'
    ) THEN
        ALTER TABLE purchase_orders
            ADD CONSTRAINT uq_purchase_orders_org_po_number
            UNIQUE (organization_id, po_number);
    END IF;
END $$;

-- 4. Prevent duplicate pending PO-level approvals for the same Purchase Order
CREATE UNIQUE INDEX IF NOT EXISTS uq_approvals_active_purchase_order
    ON approvals (purchase_order_id)
    WHERE purchase_order_id IS NOT NULL
      AND approval_type = 'purchase_order'
      AND COALESCE(decision, 'pending') = 'pending';

COMMIT;
