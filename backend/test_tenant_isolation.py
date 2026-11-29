import uuid
from decimal import Decimal
from unittest.mock import MagicMock

from fastapi.testclient import TestClient
from sqlalchemy import text

from app.database.connection import SessionLocal
from app.core.auth import get_current_user
from app.models.organization import Organization
from app.models.organization_member import OrganizationMember
from app.models.supplier import Supplier
from app.models.purchase_request import PurchaseRequest
from app.main import app

client = TestClient(app)


def test_tenant_isolation_and_rbac():
    db = SessionLocal()

    org_a_id = uuid.uuid4()
    org_b_id = uuid.uuid4()
    user_1_id = uuid.uuid4()
    user_2_id = uuid.uuid4()

    supplier_a_id = uuid.uuid4()
    supplier_b_id = uuid.uuid4()
    pr_a_id = uuid.uuid4()
    pr_b_id = uuid.uuid4()

    try:
        # Create users in auth.users
        db.execute(text("""
            INSERT INTO auth.users (id, email, is_sso_user, is_anonymous)
            VALUES 
                (:u1, 'test.owner@alpha.com', false, false),
                (:u2, 'test.viewer@alpha.com', false, false)
        """), {"u1": user_1_id, "u2": user_2_id})
        db.commit()

        # Create Org Alpha and Org Beta
        org_a = Organization(
            id=org_a_id,
            name="Test Org Alpha",
            slug=f"test-alpha-{str(org_a_id)[:8]}",
            country="India"
        )
        org_b = Organization(
            id=org_b_id,
            name="Test Org Beta",
            slug=f"test-beta-{str(org_b_id)[:8]}",
            country="India"
        )
        db.add_all([org_a, org_b])
        db.commit()

        # User 1 is Owner of Org Alpha
        member_1 = OrganizationMember(
            id=uuid.uuid4(),
            organization_id=org_a_id,
            user_id=user_1_id,
            role="owner"
        )
        # User 2 is Viewer of Org Alpha
        member_2 = OrganizationMember(
            id=uuid.uuid4(),
            organization_id=org_a_id,
            user_id=user_2_id,
            role="viewer"
        )
        db.add_all([member_1, member_2])
        db.commit()

        # Supplier in Org Alpha
        sup_a = Supplier(
            id=supplier_a_id,
            organization_id=org_a_id,
            name="Alpha Supplier Enterprise"
        )
        # Supplier in Org Beta
        sup_b = Supplier(
            id=supplier_b_id,
            organization_id=org_b_id,
            name="Beta Supplier Corporation"
        )
        db.add_all([sup_a, sup_b])
        db.commit()

        # PR in Org Alpha
        pr_a = PurchaseRequest(
            id=pr_a_id,
            organization_id=org_a_id,
            title="Alpha CNC Machining Requisition",
            quantity=100,
            budget=Decimal("5000.00")
        )
        # PR in Org Beta
        pr_b = PurchaseRequest(
            id=pr_b_id,
            organization_id=org_b_id,
            title="Beta Sheet Metal Requisition",
            quantity=200,
            budget=Decimal("8000.00")
        )
        db.add_all([pr_a, pr_b])
        db.commit()

        print("\n--- 1. Testing Unauthenticated Request ---")
        if get_current_user in app.dependency_overrides:
            del app.dependency_overrides[get_current_user]

        res = client.get("/api/suppliers/", headers={"X-Organization-ID": str(org_a_id)})
        assert res.status_code == 401, f"Expected 401 Unauthorized rejection, got {res.status_code}"
        print("PASS: Unauthenticated request rejected (401 Unauthorized)")

        print("\n--- 2. Testing Tenant Scoping (Org Alpha vs Org Beta) ---")
        # Authenticate User 1 (Owner in Org Alpha)
        mock_user_1 = MagicMock()
        mock_user_1.id = user_1_id
        app.dependency_overrides[get_current_user] = lambda: mock_user_1

        # Query Org Alpha suppliers
        res_a = client.get("/api/suppliers/", headers={"X-Organization-ID": str(org_a_id)})
        assert res_a.status_code == 200, f"Expected 200, got {res_a.status_code}"
        suppliers_a = res_a.json()
        assert len(suppliers_a) == 1
        assert suppliers_a[0]["name"] == "Alpha Supplier Enterprise"
        print("PASS: User 1 correctly receives only Org Alpha's suppliers:", suppliers_a[0]["name"])

        # Query Org Alpha purchase requests
        res_pr = client.get("/api/purchase-requests/", headers={"X-Organization-ID": str(org_a_id)})
        assert res_pr.status_code == 200
        prs_a = res_pr.json()
        assert len(prs_a) == 1
        assert prs_a[0]["title"] == "Alpha CNC Machining Requisition"
        print("PASS: User 1 correctly receives only Org Alpha's PRs:", prs_a[0]["title"])

        print("\n--- 3. Testing Cross-Tenant Access Prevention ---")
        # User 1 attempts to query Org Beta by setting X-Organization-ID to Org Beta
        res_cross = client.get("/api/suppliers/", headers={"X-Organization-ID": str(org_b_id)})
        assert res_cross.status_code == 403, f"Expected 403 for non-member org, got {res_cross.status_code}"
        print("PASS: Cross-tenant query blocked with 403:", res_cross.json()["detail"])

        # Direct ID access to Org Beta's supplier from Org Alpha context
        res_sup_b = client.get(
            f"/api/suppliers/{supplier_b_id}",
            headers={"X-Organization-ID": str(org_a_id)}
        )
        assert res_sup_b.status_code == 404, f"Expected 404, got {res_sup_b.status_code}"
        print("PASS: Cross-tenant single supplier lookup returned 404 Not Found")

        # Direct ID access to Org Beta's PR from Org Alpha context
        res_pr_b = client.get(
            f"/api/purchase-requests/{pr_b_id}",
            headers={"X-Organization-ID": str(org_a_id)}
        )
        assert res_pr_b.status_code == 404, f"Expected 404, got {res_pr_b.status_code}"
        print("PASS: Cross-tenant single PR lookup returned 404 Not Found")

        print("\n--- 4. Testing Role-Based Access Control (RBAC) ---")
        # Switch identity to User 2 (Viewer in Org Alpha)
        mock_user_2 = MagicMock()
        mock_user_2.id = user_2_id
        app.dependency_overrides[get_current_user] = lambda: mock_user_2

        # Viewer can read suppliers
        res_view = client.get("/api/suppliers/", headers={"X-Organization-ID": str(org_a_id)})
        assert res_view.status_code == 200
        print("PASS: Viewer can read suppliers (200 OK)")

        # Viewer cannot create supplier (requires owner, admin, or procurement_manager)
        res_viewer_create = client.post(
            "/api/suppliers/",
            headers={"X-Organization-ID": str(org_a_id)},
            json={"name": "Forbidden Supplier Inc"}
        )
        assert res_viewer_create.status_code == 403
        print("PASS: Viewer cannot create supplier (403):", res_viewer_create.json()["detail"])

        # Viewer cannot delete PR
        res_viewer_del = client.delete(
            f"/api/purchase-requests/{pr_a_id}",
            headers={"X-Organization-ID": str(org_a_id)}
        )
        assert res_viewer_del.status_code == 403
        print("PASS: Viewer cannot delete PR (403):", res_viewer_del.json()["detail"])

        print("\n========================================================")
        print("ALL REAL POSTGRESQL MULTI-TENANT ISOLATION TESTS PASSED!")
        print("========================================================")

    finally:
        # Cleanup test records
        try:
            db.query(Supplier).filter(Supplier.id.in_([supplier_a_id, supplier_b_id])).delete(synchronize_session=False)
            db.query(PurchaseRequest).filter(PurchaseRequest.id.in_([pr_a_id, pr_b_id])).delete(synchronize_session=False)
            db.query(OrganizationMember).filter(OrganizationMember.organization_id.in_([org_a_id, org_b_id])).delete(synchronize_session=False)
            db.query(Organization).filter(Organization.id.in_([org_a_id, org_b_id])).delete(synchronize_session=False)
            db.execute(text("DELETE FROM auth.users WHERE id IN (:u1, :u2)"), {"u1": user_1_id, "u2": user_2_id})
            db.commit()
            print("Cleanup completed.")
        except Exception as e:
            print("Cleanup error:", e)
        finally:
            db.close()


if __name__ == "__main__":
    test_tenant_isolation_and_rbac()
