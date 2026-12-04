from typing import Dict, Any
from beanie import PydanticObjectId
from app.utils.custom_exception import AppException
from app.utils.slug_generator import generate_slug
from app.db.models.team_category_model import infer_department_type
from app.repositories.team_category_repository import TeamCategoryRepository
from app.repositories.team_repository import TeamRepository
from app.db.db import Client
from fastapi.encoders import jsonable_encoder
from typing import Optional
from bson import ObjectId
from datetime import datetime, timezone



class TeamCategoryService:
    def __init__(self):
        self.repo = TeamCategoryRepository()
        self.team_repo = TeamRepository()
        self.client = Client

    async def create(self, payload: Dict[str, Any], createdBy: str):
        async with await self.client.start_session() as session:
          async with session.start_transaction():
            try:
                name = payload.get("name")
                if not name:
                    raise AppException(400, "Category name is required")

                slug = generate_slug(name)

                is_exist = await self.repo.find_by_slug(slug, None, session)

                if is_exist:
                    raise AppException(400, "Category already exist, please use different name")
                
                department_type = infer_department_type(name, payload.get("departmentType"))
                new_payload = {
                    **payload,
                    "departmentType": department_type,
                    "slug": slug,
                    "createdBy": PydanticObjectId(createdBy)
                }

                team_category = await self.repo.create(new_payload, session)

                if not team_category:
                    raise AppException(400, "Team category creation failed")
                
                dumped = team_category.model_dump(mode="json")
                dumped["departmentType"] = infer_department_type(dumped.get("name"), dumped.get("departmentType"))
                return dumped



            except AppException as e:
                raise e

            except Exception as e:
                raise AppException(status_code=500, message=f"internal server error: {e}")


    async def get_all(self, filters: Dict[str, Any] = {}):
        try:
            
            page:int = 1
            limit: int = 10
            if "page" in filters:
                page:int = int(filters["page"])

            if "limit" in filters:
                limit:int = int(filters["limit"])

            query: Dict[str, Any] = {}

            if "name" in filters:
                query.update({"name": filters["name"]})

            if "slug" in filters:
                query.update({"slug": filters["slug"]})
            if "search" in filters and filters["search"].strip():
                regex_data = {"$regex": filters["search"], "$options": "i"}

                query.update({"$or": [{"name": regex_data}, {"slug": regex_data }]})
          
            result = await self.repo.get_all(page, limit, query, ["createdBy"], sort=["-createdAt"])

            if not result:
                raise AppException(404, "Team categories data not found")
            
            encoded = jsonable_encoder(result)
            if isinstance(encoded, dict) and isinstance(encoded.get("data"), list):
                for item in encoded["data"]:
                    if isinstance(item, dict):
                        item["departmentType"] = infer_department_type(item.get("name"), item.get("departmentType"))
            return encoded

        except AppException as e:
            raise e

        except Exception as e:
            raise AppException(status_code=500, message="internal server error")


    async def get_all_without_pagination(self, filters: Optional[Dict[str, Any]] = {}):
        try:
            query = {}

           


            if "name" in filters:
                query.update({"name": filters["name"]})


            if "slug" in filters:
                query.update({"slug": filters["slug"]})

            result = await self.repo.get_all_without_pagination(query)

            if not result:
                raise AppException(404, "Team category not found")
            

            encoded = jsonable_encoder(result)
            if isinstance(encoded, list):
                for item in encoded:
                    if isinstance(item, dict):
                        item["departmentType"] = infer_department_type(item.get("name"), item.get("departmentType"))
            return encoded



        except AppException:
            raise

        except Exception as e:
            raise AppException(status_code=500, message="internal server error")
        

    async def update(self, id: str, user: Dict[str, Any], payload: Dict[str, Any]):
        async with await self.client.start_session() as session:
            async with session.start_transaction():
                try:
                    
                    if not ObjectId.is_valid(id):
                        raise AppException(400, "Invalid category id")

                    is_exist = await self.repo.find_by_id(
                        id=PydanticObjectId(id), session=session
                    )
                    if not is_exist:
                        raise AppException(404, "Team category not found")
                    
                    new_name = payload.get("name", "").strip()
                    new_slug = generate_slug(new_name)

                    
                    slug_conflict = await self.repo.find_by_slug(
                        new_slug, None, session
                    )

                    if slug_conflict and str(slug_conflict.id) != id:
                        raise AppException(
                            400,
                            "A category with this name already exists, please use a different name"
                        )

                    update_data = {
                        "name": new_name,
                        "slug": new_slug,
                        "updatedBy": user["_id"],
                        "updatedAt": datetime.now(timezone.utc)
                    }

                    if "description" in payload:
                        update_data["description"] = payload["description"]

                    if payload.get("departmentType") is not None:
                        update_data["departmentType"] = infer_department_type(new_name, payload.get("departmentType"))
                    elif getattr(is_exist, "departmentType", None) is None:
                        update_data["departmentType"] = infer_department_type(new_name, None)

                    

                    updated = await self.repo.update(
                        id=PydanticObjectId(id),
                        data=update_data,
                        session=session
                    )

                    if not updated:
                        raise AppException(400, "Team category update failed")
                    
                    

                    return jsonable_encoder(updated)

                except AppException:
                    raise

                except Exception as e:
                    raise AppException(status_code=500, message=f"Internal server error: {e}")


    async def delete(self, id: str)->bool:
        async with await self.client.start_session() as session:
            async with session.start_transaction():
                try:
                    is_exist = await self.repo.find_by_id(id=PydanticObjectId(id), session=session)

                    if not is_exist:
                        raise AppException(404, "Category not found")
                    
                    used_in = await self.team_repo.find_by_category(categoryId=PydanticObjectId(id), session=session)

                    if used_in:
                        raise AppException(400, f"Not deleted,category used in '{used_in.name}' team, so delete this team first")
                    
                    
                    is_delete = await self.repo.delete_by_id(id=PydanticObjectId(id), session=session)

                    if not is_delete:
                        raise AppException(400, f"Category not deleted {id}")
                    
                    return True


                except Exception:
                    raise

                except Exception as e:
                    raise AppException(status_code=500, message="internal server error")

        