from uuid import UUID
from fastapi import Depends, HTTPException, Header, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session
from supabase import create_client, Client
from supabase_auth.errors import AuthApiError
import logging

from app.core.config import SUPABASE_URL, SUPABASE_ANON_KEY
from app.database.connection import get_db
from app.models.organization_member import OrganizationMember
from app.models.organization import Organization

logger = logging.getLogger(__name__)

security = HTTPBearer()

supabase: Client = create_client(
    SUPABASE_URL,
    SUPABASE_ANON_KEY
)


def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security)
):
    token = credentials.credentials

    try:
        response = supabase.auth.get_user(token)

        if not response or not response.user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid authentication token"
            )

        return response.user

    except AuthApiError as exc:
        # Supabase rejected the token (expired, malformed, revoked)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token"
        )
    except HTTPException:
        raise
    except Exception as exc:
        exc_type = type(exc).__name__
        exc_str = str(exc).lower()
        # Network / connectivity errors — the auth service is reachable but we
        # couldn't reach it right now. Return 503 so the client doesn't sign out.
        if any(k in exc_str for k in ('connect', 'network', 'timeout', 'connection refused', 'name or service')):
            logger.error(f"Auth service unreachable ({exc_type}): {exc}")
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Authentication service temporarily unavailable. Please retry."
            )
        # Unexpected error — log server-side, return 500 (not 401) so the
        # frontend doesn't trigger a sign-out or infinite token refresh.
        logger.error(f"Unexpected auth error ({exc_type}): {exc}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Internal authentication error"
        )


def get_current_membership(
    current_user=Depends(get_current_user),
    x_organization_id: str = Header(..., alias="X-Organization-ID"),
    db: Session = Depends(get_db)
) -> OrganizationMember:
    try:
        org_id = UUID(str(x_organization_id).strip())
    except (ValueError, TypeError):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid organization ID header format. Expected UUID."
        )

    try:
        user_uuid = UUID(str(current_user.id))
    except (ValueError, TypeError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid user ID from authentication token"
        )

    membership = db.query(OrganizationMember).filter(
        OrganizationMember.organization_id == org_id,
        OrganizationMember.user_id == user_uuid
    ).first()

    if not membership:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: You are not a member of the requested organization."
        )

    return membership


def require_roles(*allowed_roles: str):
    def role_dependency(
        membership: OrganizationMember = Depends(get_current_membership)
    ) -> OrganizationMember:
        if membership.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access forbidden: Role '{membership.role}' does not have permission for this action."
            )
        return membership

    return role_dependency
