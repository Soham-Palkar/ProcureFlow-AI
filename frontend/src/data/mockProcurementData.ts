import {
  ActivityItem,
  ApprovalRequest,
  MonthlySpendPoint,
  PurchaseOrder,
  PurchaseRequest,
  QuotationEvaluation,
  Supplier,
} from '../types/procurement';

// All mock and demo data permanently removed. Real data is loaded exclusively from the backend APIs.
export const INITIAL_PURCHASE_REQUESTS: PurchaseRequest[] = [];
export const INITIAL_QUOTATION_EVALUATIONS: QuotationEvaluation[] = [];
export const INITIAL_APPROVAL_REQUESTS: ApprovalRequest[] = [];
export const INITIAL_SUPPLIERS: Supplier[] = [];
export const INITIAL_PURCHASE_ORDERS: PurchaseOrder[] = [];
export const INITIAL_ACTIVITIES: ActivityItem[] = [];

export const MONTHLY_SPEND_H1: MonthlySpendPoint[] = [
  { month: 'Jan', amount: 0 },
  { month: 'Feb', amount: 0 },
  { month: 'Mar', amount: 0 },
  { month: 'Apr', amount: 0 },
  { month: 'May', amount: 0 },
  { month: 'Jun', amount: 0 },
];

export const MONTHLY_SPEND_H2: MonthlySpendPoint[] = [
  { month: 'Jul', amount: 0 },
  { month: 'Aug', amount: 0 },
  { month: 'Sep', amount: 0 },
  { month: 'Oct', amount: 0 },
  { month: 'Nov', amount: 0 },
  { month: 'Dec', amount: 0 },
];

export const MONTHLY_SPEND_DATA: MonthlySpendPoint[] = [
  ...MONTHLY_SPEND_H1,
  ...MONTHLY_SPEND_H2,
];
