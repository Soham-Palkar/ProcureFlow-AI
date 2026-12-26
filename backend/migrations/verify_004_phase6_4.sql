-- =============================================================================
-- ProcureFlow AI — Phase 6.4 Comprehensive Verification Queries
-- Run after applying 004_phase6_4_po_execution.sql
-- =============================================================================

-- 1. Verify all 6 Phase 6.4 tables exist
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN (
    'purchase_order_documents',
    'purchase_order_dispatches',
    'purchase_order_dispatch_attempts',
    'purchase_order_acknowledgements',
    'purchase_order_shipments',
    'purchase_order_delivery_confirmations'
  )
ORDER BY table_name;

-- 2. Verify all Phase 6.4 columns on purchase_orders
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_name = 'purchase_orders'
  AND column_name IN (
    'current_document_id',
    'acknowledgement_status',
    'acknowledged_at',
    'shipment_status',
    'delivered_at',
    'cancelled_at',
    'cancellation_reason'
  )
ORDER BY column_name;

-- 2b. Verify hardening crash-recovery / reconciliation columns on dispatch tables
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_name IN ('purchase_order_dispatches', 'purchase_order_dispatch_attempts')
  AND column_name IN ('idempotency_key', 'reconciled_at', 'reconciled_by', 'reconciliation_notes')
ORDER BY table_name, column_name;

-- 3. Verify all unique & check constraints
SELECT conname, contype, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conname IN (
    'uq_po_documents_po_rev_type',
    'ck_po_documents_file_size',
    'ck_po_documents_revision',
    'uq_po_dispatches_po_revision',
    'ck_po_dispatches_status',
    'ck_po_dispatch_attempts_status',
    'uq_po_acknowledgements_po_revision',
    'ck_po_acknowledgements_status',
    'ck_po_shipments_status',
    'ck_po_delivery_source',
    'ck_purchase_orders_supplier_dispatch_status',
    'ck_purchase_orders_acknowledgement_status',
    'ck_purchase_orders_shipment_status'
)
ORDER BY conname;

-- 3b. Verify 'reconciliation_required' is present in both dispatch CHECK constraints
SELECT conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conname IN ('ck_po_dispatches_status', 'ck_purchase_orders_supplier_dispatch_status')
  AND pg_get_constraintdef(oid) LIKE '%reconciliation_required%'
ORDER BY conname;

-- 4. Verify indexes including partial unique delivery confirmation indexes
SELECT indexname, tablename, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN (
    'ix_po_documents_org_po_rev',
    'ix_po_dispatches_org_po',
    'ix_po_dispatches_token_hash',
    'ix_po_dispatch_attempts_org_po',
    'ix_po_acknowledgements_org_po',
    'ix_po_shipments_org_po',
    'uq_po_delivery_buyer_confirmation',
    'uq_po_delivery_supplier_report',
    'ix_po_delivery_confirmations_org_po',
    'ix_purchase_orders_org_exec_status'
  )
ORDER BY indexname;

-- 5. Verify foreign key references across Phase 6.4 tables
SELECT
    tc.table_name,
    kcu.column_name,
    ccu.table_name AS foreign_table_name,
    ccu.column_name AS foreign_column_name
FROM information_schema.table_constraints AS tc
JOIN information_schema.key_column_usage AS kcu
    ON tc.constraint_name = kcu.constraint_name
    AND tc.table_schema = kcu.table_schema
JOIN information_schema.constraint_column_usage AS ccu
    ON ccu.constraint_name = tc.constraint_name
    AND ccu.table_schema = tc.table_schema
WHERE tc.constraint_type = 'FOREIGN KEY'
  AND tc.table_name IN (
    'purchase_orders',
    'purchase_order_documents',
    'purchase_order_dispatches',
    'purchase_order_dispatch_attempts',
    'purchase_order_acknowledgements',
    'purchase_order_shipments',
    'purchase_order_delivery_confirmations'
  )
ORDER BY tc.table_name, kcu.column_name;
