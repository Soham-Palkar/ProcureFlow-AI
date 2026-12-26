-- =============================================================================
-- ProcureFlow AI — Phase 6.3
-- Verification SQL for 003_phase6_3_po_approval_workflow.sql
-- =============================================================================

-- 1. Verify new columns on purchase_orders and approvals
SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    (
      table_name = 'purchase_orders'
      AND column_name IN (
        'created_by',
        'assigned_approver_id',
        'revision_number',
        'resubmitted_at',
        'last_change_request_reason'
      )
    )
    OR (
      table_name = 'approvals'
      AND column_name IN (
        'assigned_to_user_id',
        'assigned_by_user_id',
        'assigned_at',
        'cycle_number',
        'requested_by_user_id'
      )
    )
  )
ORDER BY table_name, ordinal_position;

-- 2. Verify indexes
SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN (
      'ix_purchase_orders_org_approver_status',
      'ix_approvals_po_cycle',
      'ix_approvals_org_assigned_decision',
      'uq_approvals_active_purchase_order'
  )
ORDER BY tablename, indexname;
