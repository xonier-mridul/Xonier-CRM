from typing import Optional

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field

from app.core.dependencies import Dependencies
from app.core.enums import FEATURE
from app.services.project_service import ProjectService
from app.utils.custom_response import successResponse

deps = Dependencies()
service = ProjectService()

router = APIRouter(
    dependencies=[
        Depends(deps.authorized),
        Depends(deps.company_active),
        Depends(deps.company_context),
        Depends(deps.feature_access(FEATURE.CRM)),
    ]
)


class ProjectCreateSchema(BaseModel):
    name: str = Field(..., min_length=2, max_length=200)
    clientName: str = Field(..., min_length=1, max_length=150)
    clientCompany: Optional[str] = Field(None, max_length=150)
    contractId: Optional[str] = None
    dealId: Optional[str] = None
    billingModel: str = Field("fixed_price")
    currency: str = Field("USD", max_length=10)
    budget: float = Field(0, ge=0)
    plannedHours: float = Field(160, ge=0)
    defaultCostRate: float = Field(25, ge=0)
    defaultBillableRate: float = Field(65, ge=0)
    startDate: Optional[str] = None
    endDate: Optional[str] = None
    status: str = Field("active")
    description: Optional[str] = Field(None, max_length=2000)


class ProjectStatusSchema(BaseModel):
    status: str


class MilestoneCreateSchema(BaseModel):
    title: str = Field(..., min_length=2, max_length=200)
    dueDate: Optional[str] = None
    amount: float = Field(0, ge=0)


class MilestoneStatusSchema(BaseModel):
    status: str


class ResourceCreateSchema(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    email: Optional[str] = Field(None, max_length=150)
    role: str = Field("Developer", max_length=80)
    weeklyHours: float = Field(20, ge=1, le=80)
    costRate: float = Field(25, ge=0)
    billableRate: float = Field(65, ge=0)


class TimesheetCreateSchema(BaseModel):
    memberName: Optional[str] = Field(None, max_length=120)
    memberEmail: Optional[str] = Field(None, max_length=150)
    workDate: Optional[str] = None
    hours: float = Field(..., gt=0, le=24)
    billable: bool = True
    costRate: Optional[float] = Field(None, ge=0)
    billableRate: Optional[float] = Field(None, ge=0)
    milestoneId: Optional[str] = None
    description: Optional[str] = Field(None, max_length=500)


def _company_id(request: Request):
    company = getattr(request.state, "company", None)
    return getattr(company, "id", None)


@router.get("")
async def list_projects(
    request: Request,
    status: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
):
    data = await service.list_projects(_company_id(request), status=status, search=search)
    return successResponse(200, "Projects fetched", data)


@router.post("", status_code=201)
async def create_project(request: Request, payload: ProjectCreateSchema):
    data = await service.create_project(_company_id(request), payload.model_dump(), request.state.user)
    return successResponse(201, "Project created", data)


@router.post("/from-contract/{contract_id}", status_code=201)
async def create_from_contract(request: Request, contract_id: str):
    data = await service.create_from_contract(_company_id(request), contract_id, request.state.user)
    return successResponse(201, "Project created from contract", data)


@router.get("/{project_id}")
async def get_project(request: Request, project_id: str):
    data = await service.get_project(_company_id(request), project_id)
    return successResponse(200, "Project fetched", data)


@router.patch("/{project_id}/status")
async def update_status(request: Request, project_id: str, payload: ProjectStatusSchema):
    data = await service.update_status(_company_id(request), project_id, payload.status)
    return successResponse(200, "Project status updated", data)


@router.delete("/{project_id}")
async def delete_project(request: Request, project_id: str):
    return successResponse(200, "Project deleted", await service.delete_project(_company_id(request), project_id))


@router.post("/{project_id}/milestones", status_code=201)
async def add_milestone(request: Request, project_id: str, payload: MilestoneCreateSchema):
    data = await service.add_milestone(_company_id(request), project_id, payload.model_dump())
    return successResponse(201, "Milestone added", data)


@router.patch("/{project_id}/milestones/{milestone_id}")
async def update_milestone_status(
    request: Request, project_id: str, milestone_id: str, payload: MilestoneStatusSchema
):
    data = await service.update_milestone_status(_company_id(request), project_id, milestone_id, payload.status)
    return successResponse(200, "Milestone updated", data)


@router.post("/{project_id}/resources", status_code=201)
async def add_resource(request: Request, project_id: str, payload: ResourceCreateSchema):
    data = await service.add_resource(_company_id(request), project_id, payload.model_dump())
    return successResponse(201, "Resource assigned", data)


@router.delete("/{project_id}/resources/{resource_id}")
async def remove_resource(request: Request, project_id: str, resource_id: str):
    data = await service.remove_resource(_company_id(request), project_id, resource_id)
    return successResponse(200, "Resource removed", data)


@router.post("/{project_id}/timesheets", status_code=201)
async def log_timesheet(request: Request, project_id: str, payload: TimesheetCreateSchema):
    data = await service.log_timesheet(_company_id(request), project_id, payload.model_dump(), request.state.user)
    return successResponse(201, "Hours logged", data)


@router.delete("/{project_id}/timesheets/{entry_id}")
async def delete_timesheet(request: Request, project_id: str, entry_id: str):
    return successResponse(200, "Timesheet deleted", await service.delete_timesheet(_company_id(request), project_id, entry_id))
