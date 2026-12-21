from fastapi import APIRouter, HTTPException

router = APIRouter(prefix="/users", tags=["users"])
USERS = {1: {"id": 1, "name": "Ada"}}


@router.get("/{user_id}")
async def get_user(user_id: int):
    user = USERS.get(user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="not found")
    return user


@router.post("", status_code=201)
async def create_user(body: dict):
    return body
