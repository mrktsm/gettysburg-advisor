"""Run from repository root: python -m uvicorn backend.app:app --reload."""
from pathlib import Path
from fastapi import FastAPI
from backend.config import database_path
from backend.routes.courses import router
from backend.routes.chat import router as chat_router

def create_app(db_path=None):
    app = FastAPI(title="Course Advisor API", version="0.1.0")
    app.state.database_path = Path(db_path) if db_path is not None else database_path()
    app.include_router(router)
    app.include_router(chat_router)

    # Health check endpoint
    @app.get("/health", tags=["health"])
    def health():
        """Liveness only; does not assert database or provider availability."""
        return {"status": "ok"}

    return app

app = create_app()
