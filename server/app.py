"""Run from repository root: python -m uvicorn server.app:app --reload."""
import asyncio
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI
from server.config import database_path, requirements_database_path, session_idle_minutes, user_database_path
from server.services.conversations import ConversationStore
from server.routes.courses import router
from server.routes.chat import router as chat_router
from server.routes.sessions import router as sessions_router
from server.routes.intake import router as intake_router
from server.routes.degree_progress import router as degree_progress_router
from server.routes.summary import router as summary_router
from server.services.session import sweep_idle_sessions

logger = logging.getLogger(__name__)

# Internal implementation detail, not configurable (only SESSION_IDLE_MINUTES is).
SWEEP_INTERVAL_SECONDS = 60

async def _sweep_loop(app):
    while True:
        await asyncio.sleep(SWEEP_INTERVAL_SECONDS)
        try:
            sweep_idle_sessions(app.state.user_database_path, idle_minutes=session_idle_minutes())
        except Exception:
            # A transient failure (locked DB, bad env var) must not kill the
            # loop for the rest of the process's life — log and keep ticking.
            logger.exception("Session sweep tick failed")

def _warm_knowledge_search():
    """Load the local embedding model and Chroma stores before the first student needs them.

    The first search_knowledge call otherwise spends 4-6 seconds loading the model inside a reply;
    later calls take a few hundredths of a second.
    """
    try:
        from server.services.knowledge_search import search_knowledge
        search_knowledge("major requirements")
    except Exception:
        # Missing index or model: the first real search reports it the usual way.
        logger.warning("Could not warm up knowledge search", exc_info=True)


def create_app(db_path=None, user_db_path=None, requirements_db_path=None, start_sweep=False, warm_search=False):
    @asynccontextmanager
    async def lifespan(app):
        task = asyncio.create_task(_sweep_loop(app)) if start_sweep else None
        if warm_search:
            # In the background, so the server answers requests while the model loads.
            asyncio.get_running_loop().run_in_executor(None, _warm_knowledge_search)
        try:
            yield
        finally:
            if task is not None:
                task.cancel()
                try:
                    await task
                except asyncio.CancelledError:
                    pass

    app = FastAPI(title="Course Advisor API", version="0.1.0", lifespan=lifespan)
    app.state.database_path = Path(db_path) if db_path is not None else database_path()
    app.state.user_database_path = Path(user_db_path) if user_db_path is not None else user_database_path()
    app.state.conversations = ConversationStore()
    app.state.requirements_database_path = (
        Path(requirements_db_path) if requirements_db_path is not None else requirements_database_path()
    )
    app.include_router(router)
    app.include_router(chat_router)
    app.include_router(sessions_router)
    app.include_router(intake_router)
    app.include_router(degree_progress_router)
    app.include_router(summary_router)

    # Health check endpoint
    @app.get("/health", tags=["health"])
    def health():
        """Liveness only; does not assert database or provider availability."""
        return {"status": "ok"}

    return app

app = create_app(start_sweep=True, warm_search=True)
