"""Scheduled job to auto-release expired referral lead locks into the Open Pool."""
import logging
from app.services.referral_lead_service import ReferralLeadService

logger = logging.getLogger(__name__)


async def process_expired_referral_locks():
    try:
        count = await ReferralLeadService().release_expired_locks_sweep()
        if count:
            logger.info("Released %s expired referral lead lock(s) to Open Pool", count)
    except Exception as exc:
        logger.error("Referral lock expiry job failed: %s", exc)
