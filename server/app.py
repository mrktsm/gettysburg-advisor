"""Run from repository root: python -m uvicorn server.app:app --reload."""
from pathlib import Path
from fastapi import FastAPI
from server.config import database_path
from server.routes.courses import router
from server.routes.chat import router as chat_router
from server.routes.summary import router as summary_router

def create_app(db_path=None):
    app = FastAPI(title="Course Advisor API", version="0.1.0")
    app.state.database_path = Path(db_path) if db_path is not None else database_path()
    app.include_router(router)
    app.include_router(chat_router)
    app.include_router(summary_router)

    # Health check endpoint
    @app.get("/health", tags=["health"])
    def health():
        """Liveness only; does not assert database or provider availability."""
        return {"status": "ok"}

    return app

app = create_app()
