import re
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError

from app.database.connection import get_db
from app.core.auth import get_current_user, get_current_membership
from app.models.organization import Organization
from app.models.organization_member import OrganizationMember

router = APIRouter(prefix="/api/organizations", tags=["Organizations"])


class OrganizationCreate(BaseModel):
    name: str = Field(min_length=2, max_length=255)
    industry: str | None = None
    company_size: str | None = None
    country: str = "India"


@router.get("/me")
def list_my_organizations(
    current_user=Depends(get_current_user),
    db: Session = Depends(get_db)
):
    try:
        user_uuid = UUID(str(current_user.id))
    except (ValueError, TypeError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid user ID from authentication token"
        )

    records = (
        db.query(OrganizationMember, Organization)
        .join(Organization, OrganizationMember.organization_id == Organization.id)
        .filter(OrganizationMember.user_id == user_uuid)
        .order_by(OrganizationMember.joined_at.desc())
        .all()
    )

    results = []
    for member, org in records:
        results.append({
            "membership_id": str(member.id),
            "role": member.role,
            "joined_at": member.joined_at.isoformat() if member.joined_at else None,
            "organization": {
                "id": str(org.id),
                "name": org.name,
                "slug": org.slug,
                "industry": org.industry,
                "company_size": org.company_size,
                "country": org.country,
                "created_at": org.created_at.isoformat() if org.created_at else None
            }
        })

    return results


@router.post("/", status_code=201)
def create_organization(
    data: OrganizationCreate,
    current_user=Depends(get_current_user),
    db: Session = Depends(get_db)
):
    # Generate a URL-friendly organization slug.
    base_slug = re.sub(
        r"[^a-z0-9]+",
        "-",
        data.name.lower()
    ).strip("-")

    slug = f"{base_slug}-{str(current_user.id)[:8]}"
    existing_org = db.query(Organization).filter(Organization.slug == slug).first()
    if existing_org:
        import uuid
        slug = f"{base_slug}-{uuid.uuid4().hex[:6]}"

    organization = Organization(
        name=data.name,
        slug=slug,
        industry=data.industry,
        company_size=data.company_size,
        country=data.country
    )

    try:
        db.add(organization)
        db.flush()

        membership = OrganizationMember(
            organization_id=organization.id,
            user_id=UUID(str(current_user.id)),
            role="owner"
        )

        db.add(membership)
        db.commit()
        db.refresh(organization)

        return {
            "message": "Organization created successfully",
            "organization": {
                "id": str(organization.id),
                "name": organization.name,
                "slug": organization.slug,
                "industry": organization.industry,
                "company_size": organization.company_size,
                "country": organization.country,
                "created_at": organization.created_at.isoformat() if organization.created_at else None
            },
            "role": "owner"
        }

    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Could not create organization due to a database conflict."
        )
    except Exception:
        db.rollback()
        raise


@router.get("/{org_id}")
def get_organization_details(
    org_id: UUID,
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db)
):
    if membership.organization_id != org_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot view details of another organization"
        )

    org = db.query(Organization).filter(Organization.id == org_id).first()
    if not org:
        raise HTTPException(status_code=404, detail="Organization not found")

    return {
        "id": str(org.id),
        "name": org.name,
        "slug": org.slug,
        "industry": org.industry,
        "company_size": org.company_size,
        "country": org.country,
        "created_at": org.created_at.isoformat() if org.created_at else None,
        "user_role": membership.role
    }
