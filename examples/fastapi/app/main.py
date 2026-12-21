from fastapi import FastAPI

from .routers import users

app = FastAPI()
app.include_router(users.router, prefix="/api")


@app.get("/health")
def health():
    return {"ok": True}
