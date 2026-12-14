"""Canonical phone normalization and deterministic hashing for deduplication."""
from typing import Optional
import re
import phonenumbers
from app.core.security import hash_value


def normalize_phone_e164(raw_phone: Optional[str], default_region: Optional[str] = None) -> Optional[str]:
    """Normalize a phone string to canonical E.164 format (e.g. +14155552671, +919810055501).

    Falls back to digit-only canonicalization when the region cannot be parsed so
    deduplication still behaves deterministically across formatting variations.
    """
    if not raw_phone or not str(raw_phone).strip():
        return None

    cleaned = str(raw_phone).strip()
    region = None
    if default_region and len(str(default_region).strip()) == 2:
        region = str(default_region).strip().upper()

    try:
        parsed = phonenumbers.parse(cleaned, region if not cleaned.startswith("+") else None)
        if phonenumbers.is_possible_number(parsed):
            return phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164)
    except Exception:
        pass

    digits = re.sub(r"\D", "", cleaned)
    if not digits:
        return None
    if cleaned.startswith("+"):
        return f"+{digits}"
    return digits


def hash_normalized_phone(raw_phone: Optional[str], default_region: Optional[str] = None) -> Optional[str]:
    """Return a deterministic SHA-256 hash of the canonicalized phone number."""
    normalized = normalize_phone_e164(raw_phone, default_region=default_region)
    if not normalized:
        return None
    return hash_value(normalized)
