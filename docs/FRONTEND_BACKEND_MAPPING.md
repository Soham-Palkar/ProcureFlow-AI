# FRONTEND TO BACKEND API MAPPING

This document maps all frontend features in ProcureFlow AI to actual FastAPI backend endpoints, including HTTP method, payload contracts, tenant headers, and implementation status.

| Frontend Feature | Component | Backend Endpoint | HTTP Method | Auth Required | Tenant Scoped (`X-Organization-ID`) | Status |
|---|---|---|---|---|---|---|
| User Sign In | `Login.tsx` | Supabase Auth `signInWithPassword` | SDK | Public | N/A | To Implement (Phase 1) |
| User Sign Up | `Register.tsx` | Supabase Auth `signUp` | SDK | Public | N/A | To Implement (Phase 1) |
| Google OAuth | `Login.tsx` | Supabase Auth `signInWithOAuth` | SDK | Public | N/A | To Implement (Phase 1) |
| Password Recovery | `ForgotPassword.tsx` | Supabase Auth `resetPasswordForEmail` | SDK | Public | N/A | To Implement (Phase 1) |
| Password Update | `ResetPassword.tsx` | Supabase Auth `updateUser` | SDK | Bearer Token | N/A | To Implement (Phase 1) |
| List User Organizations | `OrganizationContext.tsx` | `/api/organizations/me` | `GET` | Bearer Token | No | To Implement (Phase 2) |
| Create Organization | `OrganizationSetup.tsx` | `/api/organizations/` | `POST` | Bearer Token | No | Implemented (Verified) |
| List Suppliers | `SuppliersView.tsx` | `/api/suppliers/` | `GET` | Bearer Token | Yes | Needs Tenant Scoping |
| Create Supplier | `SuppliersView.tsx` | `/api/suppliers/` | `POST` | Bearer Token | Yes | Needs Tenant Scoping |
| Update Supplier | `SuppliersView.tsx` | `/api/suppliers/{id}` | `PATCH` | Bearer Token | Yes | Needs Tenant Scoping |
| Delete Supplier | `SuppliersView.tsx` | `/api/suppliers/{id}` | `DELETE` | Bearer Token | Yes | Needs Tenant Scoping |
| List Purchase Requests | `PurchaseRequestsView.tsx` | `/api/purchase-requests/` | `GET` | Bearer Token | Yes | Needs Tenant Scoping |
| Create Purchase Request | `PurchaseRequestsView.tsx` | `/api/purchase-requests/` | `POST` | Bearer Token | Yes | Needs Tenant Scoping |
| Update Purchase Request | `PurchaseRequestsView.tsx` | `/api/purchase-requests/{id}` | `PATCH` | Bearer Token | Yes | Needs Tenant Scoping |
| Delete Purchase Request | `PurchaseRequestsView.tsx` | `/api/purchase-requests/{id}` | `DELETE` | Bearer Token | Yes | Needs Tenant Scoping |
| List Quotations | `CompareQuotationsView.tsx` | `/api/quotations/` | `GET` | Bearer Token | Yes | Needs Tenant Scoping |
| Create Quotation | Quotation Upload Modal | `/api/quotations/` | `POST` | Bearer Token | Yes | Needs Tenant Scoping |
| Upload Quotation Document | Quotation Upload Modal | `/api/quotations/{id}/upload` | `POST` (multipart) | Bearer Token | Yes | Needs Tenant Scoping |
| Analyze Quotation (Gemini) | `CompareQuotationsView.tsx` | `/api/quotations/{id}/analyze` | `POST` | Bearer Token | Yes | Needs Tenant Scoping |
| List Approvals | `ApprovalDecisionView.tsx` | `/api/approvals/` | `GET` | Bearer Token | Yes | To Implement |
| Record Approval Decision | `ApprovalDecisionView.tsx` | `/api/approvals/{id}/decision` | `POST` | Bearer Token | Yes | To Implement |
| List Purchase Orders | `PurchaseOrdersView.tsx` | `/api/purchase-orders/` | `GET` | Bearer Token | Yes | To Implement |
| Update Purchase Order Status | `PurchaseOrdersView.tsx` | `/api/purchase-orders/{id}/status` | `PATCH` | Bearer Token | Yes | To Implement |
