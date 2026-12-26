"""
Reusable Transactional Email Service (Phase 6.2).

Supports:
- SMTP (stdlib smtplib + email.mime)
- Resend HTTP API (via existing httpx)
- Console provider (safe local development driver; redacts secrets/URLs)
- Disabled mode (explicitly reports delivery failure instead of claiming success)

Security guarantees:
- Reads credentials strictly from backend environment configuration.
- Never logs raw invitation tokens, full secret portal URLs, or passwords.
- Escapes all user-supplied text before embedding into HTML templates.
- Never includes internal procurement budgets, notes, competitor bids, or approval data.
"""

from __future__ import annotations

import base64
import html
import logging
import smtplib
import ssl
from dataclasses import dataclass, field
from datetime import datetime, timezone
from email import encoders
from email.mime.base import MIMEBase
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Protocol

import httpx

from app.core import config


logger = logging.getLogger(__name__)


@dataclass
class EmailMessage:
    to_email: str
    subject: str
    text_body: str
    html_body: str
    attachments: list[tuple[str, bytes, str]] = field(default_factory=list)
    idempotency_key: str | None = None


@dataclass
class EmailSendResult:
    success: bool
    provider: str
    status: str  # "sent" | "failed"
    message_id: str | None = None
    error: str | None = None
    ambiguous: bool = False


class EmailProvider(Protocol):
    name: str

    def validate_configuration(self) -> tuple[bool, str | None]:
        ...

    def send(self, message: EmailMessage) -> EmailSendResult:
        ...


class DisabledEmailProvider:
    name = "disabled"

    def validate_configuration(self) -> tuple[bool, str | None]:
        return (
            False,
            "Email provider is disabled or unconfigured (set EMAIL_PROVIDER to 'smtp', 'resend', or 'console').",
        )

    def send(self, message: EmailMessage) -> EmailSendResult:
        _, reason = self.validate_configuration()
        return EmailSendResult(
            success=False,
            provider=self.name,
            status="failed",
            error=reason,
        )


class ConsoleEmailProvider:
    name = "console"

    def validate_configuration(self) -> tuple[bool, str | None]:
        if not config.EMAIL_FROM_ADDRESS or "@" not in config.EMAIL_FROM_ADDRESS:
            return False, "EMAIL_FROM_ADDRESS must be a valid email address."
        return True, None

    def send(self, message: EmailMessage) -> EmailSendResult:
        ok, reason = self.validate_configuration()
        if not ok:
            return EmailSendResult(success=False, provider=self.name, status="failed", error=reason)

        # Intentionally never log body or portal URLs to avoid leaking raw tokens.
        logger.info(
            "ConsoleEmailProvider dispatched email subject=%r recipient_domain=%s",
            message.subject,
            message.to_email.split("@")[-1] if "@" in message.to_email else "unknown",
        )
        return EmailSendResult(
            success=True,
            provider=self.name,
            status="sent",
            message_id="console-dispatched",
        )


class SMTPEmailProvider:
    name = "smtp"

    def validate_configuration(self) -> tuple[bool, str | None]:
        if not config.SMTP_HOST:
            return False, "SMTP_HOST is missing."
        if not config.EMAIL_FROM_ADDRESS or "@" not in config.EMAIL_FROM_ADDRESS:
            return False, "EMAIL_FROM_ADDRESS is invalid."
        return True, None

    def send(self, message: EmailMessage) -> EmailSendResult:
        ok, reason = self.validate_configuration()
        if not ok:
            return EmailSendResult(success=False, provider=self.name, status="failed", error=reason)

        if message.attachments:
            mime_msg = MIMEMultipart("mixed")
            alt_part = MIMEMultipart("alternative")
            alt_part.attach(MIMEText(message.text_body, "plain", "utf-8"))
            alt_part.attach(MIMEText(message.html_body, "html", "utf-8"))
            mime_msg.attach(alt_part)
            for fname, payload_bytes, mime_type in message.attachments:
                maintype, _, subtype = (mime_type or "application/pdf").partition("/")
                part = MIMEBase(maintype or "application", subtype or "pdf")
                part.set_payload(payload_bytes)
                encoders.encode_base64(part)
                part.add_header("Content-Disposition", f'attachment; filename="{fname}"')
                mime_msg.attach(part)
        else:
            mime_msg = MIMEMultipart("alternative")
            mime_msg.attach(MIMEText(message.text_body, "plain", "utf-8"))
            mime_msg.attach(MIMEText(message.html_body, "html", "utf-8"))

        mime_msg["Subject"] = message.subject
        mime_msg["From"] = f"{config.EMAIL_FROM_NAME} <{config.EMAIL_FROM_ADDRESS}>"
        mime_msg["To"] = message.to_email

        try:
            if config.SMTP_USE_SSL:
                context = ssl.create_default_context()
                with smtplib.SMTP_SSL(
                    config.SMTP_HOST,
                    config.SMTP_PORT,
                    timeout=config.EMAIL_TIMEOUT_SECONDS,
                    context=context,
                ) as server:
                    if config.SMTP_USERNAME:
                        server.login(config.SMTP_USERNAME, config.SMTP_PASSWORD)
                    server.sendmail(config.EMAIL_FROM_ADDRESS, [message.to_email], mime_msg.as_string())
            else:
                with smtplib.SMTP(
                    config.SMTP_HOST,
                    config.SMTP_PORT,
                    timeout=config.EMAIL_TIMEOUT_SECONDS,
                ) as server:
                    server.ehlo()
                    if config.SMTP_USE_TLS:
                        context = ssl.create_default_context()
                        server.starttls(context=context)
                        server.ehlo()
                    if config.SMTP_USERNAME:
                        server.login(config.SMTP_USERNAME, config.SMTP_PASSWORD)
                    server.sendmail(config.EMAIL_FROM_ADDRESS, [message.to_email], mime_msg.as_string())

            return EmailSendResult(success=True, provider=self.name, status="sent")
        except TimeoutError as exc:
            logger.warning("SMTP timeout while sending email subject=%r", message.subject)
            return EmailSendResult(
                success=False,
                provider=self.name,
                status="failed",
                error=f"SMTP delivery timed out: {type(exc).__name__}",
                ambiguous=True,
            )
        except Exception as exc:
            logger.warning("SMTP delivery failed subject=%r error=%s", message.subject, type(exc).__name__)
            return EmailSendResult(
                success=False,
                provider=self.name,
                status="failed",
                error=f"SMTP delivery failed: {str(exc)[:300]}",
            )


class ResendEmailProvider:
    name = "resend"

    def validate_configuration(self) -> tuple[bool, str | None]:
        if not config.RESEND_API_KEY:
            return False, "RESEND_API_KEY is missing."
        if not config.EMAIL_FROM_ADDRESS or "@" not in config.EMAIL_FROM_ADDRESS:
            return False, "EMAIL_FROM_ADDRESS is invalid."
        return True, None

    def send(self, message: EmailMessage) -> EmailSendResult:
        ok, reason = self.validate_configuration()
        if not ok:
            return EmailSendResult(success=False, provider=self.name, status="failed", error=reason)

        resend_payload: dict = {
            "from": f"{config.EMAIL_FROM_NAME} <{config.EMAIL_FROM_ADDRESS}>",
            "to": [message.to_email],
            "subject": message.subject,
            "text": message.text_body,
            "html": message.html_body,
        }
        if message.attachments:
            resend_payload["attachments"] = [
                {
                    "filename": fname,
                    "content": base64.b64encode(payload_bytes).decode("ascii"),
                }
                for fname, payload_bytes, _ in message.attachments
            ]

        resend_headers = {
            "Authorization": f"Bearer {config.RESEND_API_KEY}",
            "Content-Type": "application/json",
        }
        if message.idempotency_key:
            resend_headers["Idempotency-Key"] = message.idempotency_key

        try:
            response = httpx.post(
                "https://api.resend.com/emails",
                headers=resend_headers,
                json=resend_payload,
                timeout=config.EMAIL_TIMEOUT_SECONDS,
            )
            if response.status_code >= 400:
                return EmailSendResult(
                    success=False,
                    provider=self.name,
                    status="failed",
                    error=f"Email provider returned HTTP {response.status_code}",
                    ambiguous=response.status_code >= 500,
                )
            data = response.json() if response.content else {}
            return EmailSendResult(
                success=True,
                provider=self.name,
                status="sent",
                message_id=data.get("id"),
            )
        except httpx.TimeoutException:
            logger.warning("Resend API timeout while sending email subject=%r", message.subject)
            return EmailSendResult(
                success=False,
                provider=self.name,
                status="failed",
                error="Email provider request timed out.",
                ambiguous=True,
            )
        except Exception as exc:
            logger.warning("Resend delivery failed subject=%r error=%s", message.subject, type(exc).__name__)
            return EmailSendResult(
                success=False,
                provider=self.name,
                status="failed",
                error=f"Email provider error: {str(exc)[:300]}",
            )


def get_email_provider() -> EmailProvider:
    provider_name = (config.EMAIL_PROVIDER or "disabled").strip().lower()
    if provider_name == "smtp":
        return SMTPEmailProvider()
    if provider_name == "resend":
        return ResendEmailProvider()
    if provider_name == "console":
        return ConsoleEmailProvider()
    return DisabledEmailProvider()


class EmailService:
    """High-level email delivery facade (easily mockable in tests)."""

    def __init__(self, provider: EmailProvider | None = None):
        self._provider = provider

    @property
    def provider(self) -> EmailProvider:
        return self._provider if self._provider is not None else get_email_provider()

    def send_email(self, message: EmailMessage) -> EmailSendResult:
        if not message.to_email or "@" not in message.to_email:
            return EmailSendResult(
                success=False,
                provider=self.provider.name,
                status="failed",
                error="Recipient email address is invalid.",
            )
        return self.provider.send(message)


email_service = EmailService()


def build_portal_url(raw_token: str) -> str:
    return f"{config.FRONTEND_APP_URL}/supplier/rfq/{raw_token}"


def _format_deadline(deadline: datetime) -> str:
    dt = deadline.replace(tzinfo=timezone.utc) if deadline.tzinfo is None else deadline.astimezone(timezone.utc)
    return dt.strftime("%Y-%m-%d %H:%M UTC")


def build_rfq_invitation_email(
    *,
    to_email: str,
    supplier_name: str,
    organization_name: str,
    rfq_number: str,
    rfq_title: str,
    rfq_description: str | None,
    quantity: int,
    unit: str | None,
    submission_deadline: datetime,
    portal_url: str,
    is_reminder: bool = False,
) -> EmailMessage:
    """
    Construct sanitized RFQ invitation or reminder email.
    Never exposes budgets, internal notes, other suppliers, or approvals.
    """
    org_display = organization_name or "ProcureFlow Buyer Organization"
    deadline_str = _format_deadline(submission_deadline)
    unit_str = unit or "units"
    clean_desc = (rfq_description or "Please review the technical specifications on the supplier portal.").strip()

    prefix = "Reminder: " if is_reminder else ""
    subject = f"{prefix}Request for Quotation {rfq_number}: {rfq_title} ({org_display})"

    text_body = (
        f"Hello {supplier_name},\n\n"
        f"{org_display} invites you to submit a quotation for the following Request for Quotation:\n\n"
        f"RFQ Reference: {rfq_number}\n"
        f"Title: {rfq_title}\n"
        f"Quantity: {quantity} {unit_str}\n"
        f"Submission Deadline: {deadline_str}\n\n"
        f"Scope Summary:\n{clean_desc}\n\n"
        f"To review full specifications and submit or decline your quotation, open your secure supplier portal link:\n"
        f"{portal_url}\n\n"
        f"Please submit your quotation and supporting document (PDF or XLSX) before {deadline_str}.\n"
        f"Do not forward this link; it is unique to your company.\n"
    )

    escaped_org = html.escape(org_display)
    escaped_supplier = html.escape(supplier_name)
    escaped_num = html.escape(rfq_number)
    escaped_title = html.escape(rfq_title)
    escaped_desc = html.escape(clean_desc).replace("\n", "<br/>")
    escaped_deadline = html.escape(deadline_str)
    escaped_url = html.escape(portal_url, quote=True)

    banner_label = "RFQ SUBMISSION REMINDER" if is_reminder else "REQUEST FOR QUOTATION INVITATION"

    html_body = f"""<!DOCTYPE html>
<html>
  <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #1e293b; line-height: 1.5; margin: 0; padding: 24px; background: #f8fafc;">
    <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px;">
      <p style="font-size: 11px; font-weight: 700; letter-spacing: 0.08em; color: #2563eb; margin: 0 0 8px;">{banner_label}</p>
      <h2 style="margin: 0 0 16px; font-size: 20px; color: #0f172a;">{escaped_num}: {escaped_title}</h2>
      <p style="margin: 0 0 16px;">Hello {escaped_supplier},</p>
      <p style="margin: 0 0 16px;"><strong>{escaped_org}</strong> has invited your organization to review specifications and submit a quotation.</p>
      <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 14px; background: #f8fafc; border-radius: 8px;">
        <tr><td style="padding: 8px 12px; color: #64748b;">RFQ Reference</td><td style="padding: 8px 12px; font-weight: 600;">{escaped_num}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Quantity</td><td style="padding: 8px 12px; font-weight: 600;">{quantity} {html.escape(unit_str)}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Submission Deadline</td><td style="padding: 8px 12px; font-weight: 600; color: #b91c1c;">{escaped_deadline}</td></tr>
      </table>
      <p style="font-size: 13px; color: #475569; margin: 12px 0 20px;">{escaped_desc}</p>
      <p style="margin: 24px 0;">
        <a href="{escaped_url}" style="display: inline-block; background: #2563eb; color: #ffffff; text-decoration: none; font-weight: 600; padding: 12px 22px; border-radius: 8px;">Review RFQ &amp; Submit Quotation</a>
      </p>
      <p style="font-size: 12px; color: #64748b; margin-top: 24px;">Please submit your commercial quote and supporting document (.pdf or .xlsx) before {escaped_deadline}. This link is unique to your company.</p>
    </div>
  </body>
</html>"""

    return EmailMessage(
        to_email=to_email,
        subject=subject,
        text_body=text_body,
        html_body=html_body,
    )


def build_po_portal_url(raw_token: str) -> str:
    return f"{config.FRONTEND_APP_URL}/supplier/po/{raw_token}"


def build_po_dispatch_email(
    *,
    to_email: str,
    supplier_name: str,
    organization_name: str,
    po_number: str,
    revision_number: int,
    order_summary: str,
    total_amount_display: str,
    delivery_terms: str,
    payment_terms: str,
    portal_url: str,
    pdf_filename: str | None = None,
    pdf_bytes: bytes | None = None,
    idempotency_key: str | None = None,
) -> EmailMessage:
    """
    Construct sanitized official Purchase Order dispatch email.
    Never exposes internal evaluation scores, competing quotations, or internal notes.
    """
    org_display = organization_name or "ProcureFlow AI Buyer Organization"
    subject = f"Purchase Order {po_number} — ProcureFlow AI"

    text_body = (
        f"Hello {supplier_name},\n\n"
        f"{org_display} has issued an official Purchase Order for your company.\n\n"
        f"Purchase Order: {po_number} (Revision #{revision_number})\n"
        f"Order Summary: {order_summary}\n"
        f"Total Amount: {total_amount_display}\n"
        f"Delivery Terms: {delivery_terms}\n"
        f"Payment Terms: {payment_terms}\n\n"
        f"Please review, download the official PO PDF, acknowledge acceptance, and submit shipment tracking via your secure supplier portal link:\n"
        f"{portal_url}\n\n"
        f"Do not forward this link; it is scoped exclusively to this Purchase Order for your organization.\n"
    )

    escaped_org = html.escape(org_display)
    escaped_supplier = html.escape(supplier_name)
    escaped_po = html.escape(po_number)
    escaped_summary = html.escape(order_summary)
    escaped_total = html.escape(total_amount_display)
    escaped_delivery = html.escape(delivery_terms)
    escaped_payment = html.escape(payment_terms)
    escaped_url = html.escape(portal_url, quote=True)

    html_body = f"""<!DOCTYPE html>
<html>
  <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #1e293b; line-height: 1.5; margin: 0; padding: 24px; background: #f8fafc;">
    <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px;">
      <p style="font-size: 11px; font-weight: 700; letter-spacing: 0.08em; color: #1d4ed8; margin: 0 0 8px;">OFFICIAL PURCHASE ORDER</p>
      <h2 style="margin: 0 0 16px; font-size: 20px; color: #0f172a;">{escaped_po} (Revision #{revision_number})</h2>
      <p style="margin: 0 0 16px;">Hello {escaped_supplier},</p>
      <p style="margin: 0 0 16px;"><strong>{escaped_org}</strong> has issued an official Purchase Order. Please review the order details and acknowledge receipt using the secure portal link below.</p>
      <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 14px; background: #f8fafc; border-radius: 8px;">
        <tr><td style="padding: 8px 12px; color: #64748b;">PO Number</td><td style="padding: 8px 12px; font-weight: 600;">{escaped_po}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Summary</td><td style="padding: 8px 12px; font-weight: 600;">{escaped_summary}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Total Value</td><td style="padding: 8px 12px; font-weight: 700; color: #0f172a;">{escaped_total}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Delivery Terms</td><td style="padding: 8px 12px;">{escaped_delivery}</td></tr>
        <tr><td style="padding: 8px 12px; color: #64748b;">Payment Terms</td><td style="padding: 8px 12px;">{escaped_payment}</td></tr>
      </table>
      <p style="margin: 24px 0;">
        <a href="{escaped_url}" style="display: inline-block; background: #1d4ed8; color: #ffffff; text-decoration: none; font-weight: 600; padding: 12px 22px; border-radius: 8px;">Open PO Portal &amp; Acknowledge</a>
      </p>
      <p style="font-size: 12px; color: #64748b; margin-top: 24px;">The official PO PDF is attached for your records and can also be downloaded securely inside the portal. This link is unique to your company.</p>
    </div>
  </body>
</html>"""

    attachments: list[tuple[str, bytes, str]] = []
    if pdf_filename and pdf_bytes:
        attachments.append((pdf_filename, pdf_bytes, "application/pdf"))

    return EmailMessage(
        to_email=to_email,
        subject=subject,
        text_body=text_body,
        html_body=html_body,
        attachments=attachments,
        idempotency_key=idempotency_key,
    )
