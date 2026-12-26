-- =============================================================================
-- ProcureFlow AI — Phase 6, Sprint 1, Task 6.1.1
-- Verification SQL Queries for Supabase PostgreSQL
-- =============================================================================

-- 1. Verify newly created tables
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('rfqs', 'rfq_invitations', 'procurement_audit_logs')
ORDER BY table_name;

-- 2. Verify columns on new and extended tables
SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    table_name IN ('rfqs', 'rfq_invitations', 'procurement_audit_logs')
    OR (
      table_name = 'quotations'
      AND column_name IN ('rfq_id', 'rfq_invitation_id', 'submission_source', 'supplier_notes')
    )
    OR (
      table_name = 'approvals'
      AND column_name IN ('approval_type', 'quotation_id', 'supplier_id', 'purchase_order_id', 'approver_user_id')
    )
    OR (
      table_name = 'purchase_orders'
      AND column_name IN (
        'rfq_id', 'currency', 'delivery_days', 'payment_terms', 'notes',
        'approval_status', 'approved_by', 'approved_at',
        'sent_to_supplier_at', 'supplier_dispatch_status'
      )
    )
  )
ORDER BY table_name, ordinal_position;

-- 3. Verify check, unique, and foreign-key constraints
SELECT
    tc.table_name,
    tc.constraint_name,
    tc.constraint_type,
    pg_get_constraintdef(pgc.oid) AS definition
FROM information_schema.table_constraints tc
JOIN pg_constraint pgc
    ON pgc.conname = tc.constraint_name
JOIN pg_namespace nsp
    ON nsp.oid = pgc.connamespace AND nsp.nspname = tc.table_schema
WHERE tc.table_schema = 'public'
  AND tc.table_name IN (
      'rfqs', 'rfq_invitations', 'procurement_audit_logs',
      'quotations', 'approvals', 'purchase_orders'
  )
ORDER BY tc.table_name, tc.constraint_type, tc.constraint_name;

-- 4. Verify indexes (including partial unique index uq_purchase_orders_active_quotation)
SELECT
    tablename,
    indexname,
    indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN (
      'rfqs', 'rfq_invitations', 'procurement_audit_logs',
      'quotations', 'approvals', 'purchase_orders'
  )
ORDER BY tablename, indexname;
