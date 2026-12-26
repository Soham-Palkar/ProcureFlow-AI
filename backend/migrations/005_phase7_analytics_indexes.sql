-- =============================================================================
-- ProcureFlow AI — Phase 7
-- Migration: 005_phase7_analytics_indexes.sql
--
-- Prerequisites:
--   - Migrations 001, 002, 003, and 004 applied
--
-- Purpose:
--   Add composite organization + timestamp indexes to accelerate Phase 7
--   date-range aggregations across Purchase Requests, Quotations, and
--   Purchase Orders without introducing redundant analytics tables.
--
-- Rollback Guidance:
--   - DROP INDEX IF EXISTS ix_purchase_requests_org_created;
--   - DROP INDEX IF EXISTS ix_quotations_org_created;
--   - DROP INDEX IF EXISTS ix_purchase_orders_org_created_status;
-- =============================================================================

BEGIN;

CREATE INDEX IF NOT EXISTS ix_purchase_requests_org_created
    ON purchase_requests (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ix_quotations_org_created
    ON quotations (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ix_purchase_orders_org_created_status
    ON purchase_orders (organization_id, created_at DESC, approval_status, status);

COMMIT;
