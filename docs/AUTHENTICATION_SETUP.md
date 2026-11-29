# PROCUREFLOW AI — AUTHENTICATION & MULTI-TENANCY SETUP

This guide details the authentication architecture, Supabase configuration, Google OAuth setup, and multi-tenant organization onboarding workflow.

---

## 1. Authentication Architecture

ProcureFlow AI utilizes **Supabase Auth (GoTrue)** as its primary identity provider and session authority.
- **Frontend Layer:** Built with `@supabase/supabase-js`, `AuthContext`, and `OrganizationContext`.
- **Backend Layer:** FastAPI endpoints protected by `get_current_user` and `get_current_membership` dependencies.
- **Authorization Flow:**
  1. Frontend authenticates with Supabase using Email/Password or Google OAuth.
  2. Supabase issues JWT access tokens (`session.access_token`) and refresh tokens.
  3. Every request to FastAPI carries:
     ```http
     Authorization: Bearer <supabase_jwt>
     X-Organization-ID: <organization_uuid>
     ```
  4. FastAPI validates token authenticity, extracts user UUID, and verifies membership & role in the target organization.

---

## 2. Supabase Dashboard Configuration

### 2.1 Enable Email & Password Provider
1. Open the [Supabase Dashboard](https://supabase.com/dashboard).
2. Navigate to **Authentication** -> **Providers** -> **Email**.
3. Enable **Email provider**.
4. Configure **Confirm email**:
   - For production: Keep enabled and set redirect URL to `http://localhost:3000/auth/callback` (or your domain).
   - For local development testing: Can be toggled off to allow immediate sign-in upon registration.

### 2.2 Configure Redirect URLs
1. Navigate to **Authentication** -> **URL Configuration**.
2. Set **Site URL** to:
   ```text
   http://localhost:3000
   ```
3. In **Redirect URLs**, add:
   ```text
   http://localhost:3000/**
   http://localhost:3000/auth/callback
   http://localhost:3000/reset-password
   ```

---

## 3. Google OAuth Configuration

### 3.1 Google Cloud Console Setup
1. Open [Google Cloud Console](https://console.cloud.google.com/).
2. Create or select a Google Cloud Project.
3. Configure the **OAuth Consent Screen**:
   - User Type: External.
   - App Name: `ProcureFlow AI`.
   - Authorized Domains: Add your Supabase project domain (e.g., `<project-id>.supabase.co`).
4. Create **OAuth 2.0 Client ID**:
   - Application Type: **Web application**.
   - Authorized JavaScript origins:
     ```text
     http://localhost:3000
     https://<your-project-id>.supabase.co
     ```
   - Authorized redirect URIs:
     ```text
     https://<your-project-id>.supabase.co/auth/v1/callback
     ```
5. Copy the generated **Client ID** and **Client Secret**.

### 3.2 Supabase Google Provider Setup
1. Go to Supabase Dashboard -> **Authentication** -> **Providers** -> **Google**.
2. Toggle Google provider to **Enabled**.
3. Paste the **Client ID** and **Client Secret** obtained from Google Cloud.
4. Save configuration.

---

## 4. Multi-Tenant Organization Lifecycle

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Browser as React SPA
    participant SupaAuth as Supabase Auth
    participant API as FastAPI Backend
    participant DB as PostgreSQL

    User->>Browser: Enters Credentials / Google Sign-in
    Browser->>SupaAuth: signInWithPassword / signInWithOAuth
    SupaAuth-->>Browser: Session (access_token)
    Browser->>API: GET /api/organizations/me (Bearer Token)
    API->>DB: Query organization_members for user_id
    DB-->>API: Memberships list
    API-->>Browser: 200 OK [memberships]

    alt User has 0 memberships
        Browser->>User: Renders Organization Setup Screen
        User->>Browser: Enters Org Name, Industry, Country
        Browser->>API: POST /api/organizations/
        API->>DB: Insert organization + owner membership
        DB-->>API: Created Organization
        API-->>Browser: 200 OK (Org + Role)
        Browser->>Browser: Switch active org -> Redirect to /app
    else User has >= 1 memberships
        Browser->>Browser: Select default/saved org -> Redirect to /app
    end

---

## 5. Infinite Retry Loop & Race Condition Prevention

### 5.1 The Root Cause of the 401 Request Storm
In prior revisions, whenever the backend returned `401 Unauthorized`:
1. `api-client.ts` caught `401` and immediately invoked `supabase.auth.refreshSession()`.
2. Supabase refreshed the token and fired `onAuthStateChange`, updating `session`.
3. `OrganizationContext` had `[user, session]` in its dependencies, causing it to trigger another `GET /api/organizations/me`.
4. The cycle repeated infinitely (producing 200+ network calls in seconds).

### 5.2 The Implemented Resolution
1. **API Client (`api-client.ts`):** Removed automatic 401 refresh loops entirely. Supabase's JS SDK already manages token rotation in the background. If a request receives a 401, `apiClient` raises an `ApiError` immediately.
2. **Organization Context (`OrganizationContext.tsx`):**
   - Hook dependency scoped strictly to `user?.id` instead of the full `session` object.
   - Ref guard (`fetchedForUserId`) tracks fetched state per user to prevent redundant fetches on background token refreshes.
   - If an explicit refresh is required (e.g. after organization creation), `refreshOrganizations()` clears the ref.
3. **OAuth Callback (`AuthCallback.tsx`):**
   - Subscribes to `supabase.auth.onAuthStateChange` waiting for the `SIGNED_IN` event rather than race-calling `getSession()` synchronously before the OAuth PKCE/hash exchange completes.
   - Includes a 10-second safety timeout and fallback navigation guards.
4. **Protected Route Guard (`ProtectedRoute.tsx`):**
   - Tracks `orgInitializedRef` so newly logged-in users aren't prematurely flashed to `/onboarding/organization` while their initial organization list is still loading.
5. **Backend Error Classification (`auth.py`):**
   - Differentiates `AuthApiError` (401 for invalid/expired tokens) from connection timeouts/network issues (503 Service Unavailable) and server errors (500 Internal Server Error). This prevents transient backend network issues from misleading the frontend into thinking the user's session is expired.

        Browser->>API: POST /api/organizations/ (Bearer Token)
        API->>DB: INSERT INTO organizations & organization_members (role='owner')
        DB-->>API: Created Organization
        API-->>Browser: 201 Created (Org + role='owner')
    end

    Browser->>Browser: Set active organization ID
    Browser->>API: GET /api/suppliers/ (Bearer + X-Organization-ID)
    API->>DB: SELECT FROM suppliers WHERE organization_id = :org_id
    DB-->>API: Tenant-scoped data
    API-->>Browser: 200 OK
```

---

## 5. Supported User Roles & Permissions

| Role | PR Create/Edit | PR Delete | View Suppliers | Create Supplier | Upload Quotations | AI Analysis | Approve Request |
|---|---|---|---|---|---|---|---|
| **owner** | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| **admin** | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| **procurement_manager** | Yes | Yes | Yes | Yes | Yes | Yes | No |
| **requester** | Yes (Own) | No | Yes | No | No | No | No |
| **approver** | No | No | Yes | No | No | No | Yes |
| **viewer** | No | No | Yes | No | No | No | No |
