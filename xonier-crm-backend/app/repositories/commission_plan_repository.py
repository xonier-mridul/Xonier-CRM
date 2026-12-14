from app.db.models.commission_plan_model import CommissionPlanModel
from app.repositories.base_repository import BaseRepository


class CommissionPlanRepository(BaseRepository):
    def __init__(self):
        super().__init__(CommissionPlanModel)
