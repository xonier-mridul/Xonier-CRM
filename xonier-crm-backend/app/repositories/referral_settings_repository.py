from app.db.models.referral_settings_model import ReferralSettingsModel
from app.repositories.base_repository import BaseRepository


class ReferralSettingsRepository(BaseRepository):
    def __init__(self):
        super().__init__(ReferralSettingsModel)
