from app.db.models.referral_partner_model import ReferralPartnerModel
from app.repositories.base_repository import BaseRepository


class ReferralPartnerRepository(BaseRepository):
    def __init__(self):
        super().__init__(ReferralPartnerModel)
