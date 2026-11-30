"""
Supplier profile extractor — Phase 4 Supplier Intelligence.

Uses the Gemini API to convert raw scraped Markdown from a supplier website
into a structured supplier profile.  Returns field-level provenance and
data-quality annotations (extracted vs. unverified_claim).
"""

import json
import logging
import re
import time
from typing import Any

from google import genai
from google.genai import types as genai_types

from app.core.config import GEMINI_API_KEY, GEMINI_MODEL

logger = logging.getLogger(__name__)

_client = genai.Client(api_key=GEMINI_API_KEY)

_SYSTEM_PROMPT = """
You are a procurement data extraction assistant.
You will receive Markdown text scraped from a supplier or business website.
Extract the following information and return a valid JSON object.
If a field cannot be found, return null for that field.

JSON schema:
{
  "company_name": string | null,
  "contact_email": string | null,
  "contact_phone": string | null,
  "website": string | null,
  "country": string | null,
  "description": string | null,       // 1-3 sentence company description
  "certifications": string[],         // ISO, API, or other quality certifications
  "indicative_pricing": string | null // e.g. "USD 500–800 per tonne (indicative)"
}

Rules:
- Extract only what is explicitly stated.  Do not infer or fabricate.
- For certifications, include ONLY explicitly mentioned standards (ISO 9001, API 5L, etc).
- For indicative_pricing, include only pricing found on the page; label it "indicative".
- Return ONLY the JSON object.  No markdown code fences, no explanatory text.
""".strip()


def extract_supplier_profile(
    markdown_content: str,
    source_url: str,
) -> dict[str, Any]:
    """
    Extract a structured supplier profile from scraped Markdown.

    Returns a dict with keys:
        profile       — the extracted fields (company_name, email, …)
        source_evidence — per-field provenance annotation
        data_quality    — per-field data quality classification
    """
    if not markdown_content or not markdown_content.strip():
        return _empty_result()

    # Truncate very long pages to stay within token budget (~120k chars ≈ 30k tokens)
    content = markdown_content[:120_000]

    prompt = (
        f"Source URL: {source_url}\n\n"
        f"Scraped content:\n\n{content}"
    )

    raw = ""
    for attempt in range(3):
        try:
            response = _client.models.generate_content(
                model=GEMINI_MODEL,
                contents=prompt,
                config=genai_types.GenerateContentConfig(
                    system_instruction=_SYSTEM_PROMPT,
                    temperature=0.0,
                ),
            )
            raw = (response.text or "").strip()
            if raw:
                break
        except Exception as exc:
            if attempt < 2:
                logger.warning(
                    "Gemini extraction transient error for %r (attempt %d/3): %s; retrying in 2s",
                    source_url, attempt + 1, exc,
                )
                time.sleep(2.0)
            else:
                logger.error("Gemini extraction failed after retries for %r: %s", source_url, exc)
                return _empty_result()

    # Strip any accidental markdown fencing
    raw = re.sub(r"^```(?:json)?\s*", "", raw)
    raw = re.sub(r"\s*```$", "", raw)

    try:
        profile: dict[str, Any] = json.loads(raw)
    except json.JSONDecodeError as exc:
        logger.error("Gemini returned invalid JSON for %r: %s — raw: %r", source_url, exc, raw[:300])
        return _empty_result()

    # Normalise expected keys
    normalised = {
        "company_name": _str_or_none(profile.get("company_name")),
        "contact_email": _str_or_none(profile.get("contact_email")),
        "contact_phone": _str_or_none(profile.get("contact_phone")),
        "website": _str_or_none(profile.get("website")),
        "country": _str_or_none(profile.get("country")),
        "description": _str_or_none(profile.get("description")),
        "certifications": _list_of_str(profile.get("certifications")),
        "indicative_pricing": _str_or_none(profile.get("indicative_pricing")),
    }

    source_evidence: dict[str, Any] = {}
    data_quality: dict[str, Any] = {}

    for field, value in normalised.items():
        if value is None or value == []:
            continue
        source_evidence[field] = {
            "value": value,
            "source_url": source_url,
            "extraction_method": "gemini_extracted",
            "confidence": _confidence_for_field(field),
        }
        # Certifications and pricing are unverified supplier claims
        if field in ("certifications", "indicative_pricing"):
            data_quality[field] = "unverified_claim"
        else:
            data_quality[field] = "extracted"

    return {
        "profile": normalised,
        "source_evidence": source_evidence,
        "data_quality": data_quality,
    }


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _empty_result() -> dict[str, Any]:
    return {
        "profile": {
            "company_name": None,
            "contact_email": None,
            "contact_phone": None,
            "website": None,
            "country": None,
            "description": None,
            "certifications": [],
            "indicative_pricing": None,
        },
        "source_evidence": {},
        "data_quality": {},
    }


def _str_or_none(value: Any) -> str | None:
    if value is None:
        return None
    s = str(value).strip()
    return s if s else None


def _list_of_str(value: Any) -> list[str]:
    if not isinstance(value, list):
        return []
    return [str(v).strip() for v in value if v and str(v).strip()]


def _confidence_for_field(field: str) -> str:
    high_confidence_fields = {"company_name", "website", "country"}
    low_confidence_fields = {"certifications", "indicative_pricing"}
    if field in high_confidence_fields:
        return "high"
    if field in low_confidence_fields:
        return "low"
    return "medium"
