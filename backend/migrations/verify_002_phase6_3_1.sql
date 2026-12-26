-- =============================================================================
-- ProcureFlow AI — Phase 6, Sprint 3, Task 6.3.1
-- Verification SQL for 002_phase6_3_1_po_line_items_and_sequence.sql
-- =============================================================================

-- 1. Verify line_items column on purchase_orders
SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'purchase_orders'
  AND column_name = 'line_items';

-- 2. Verify po_number_seq sequence
SELECT sequence_name, data_type, start_value, increment
FROM information_schema.sequences
WHERE sequence_schema = 'public'
  AND sequence_name = 'po_number_seq';

-- 3. Verify unique constraint and partial unique index
SELECT
    tablename,
    indexname,
    indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN (
      'uq_purchase_orders_org_po_number',
      'uq_purchase_orders_active_quotation',
      'uq_approvals_active_purchase_order'
  )
ORDER BY tablename, indexname;
