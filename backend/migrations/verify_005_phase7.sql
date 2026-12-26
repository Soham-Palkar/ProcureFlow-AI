-- =============================================================================
-- ProcureFlow AI — Phase 7 Verification Queries
-- Run after applying 005_phase7_analytics_indexes.sql
-- =============================================================================

SELECT indexname, tablename, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN (
    'ix_purchase_requests_org_created',
    'ix_quotations_org_created',
    'ix_purchase_orders_org_created_status'
  )
ORDER BY indexname;
