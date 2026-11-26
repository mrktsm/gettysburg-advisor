import sqlite3
from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from server.services.course_lookup import get_course_details
from server.services.course_cards import lookup_course_cards

router = APIRouter(prefix="/courses", tags=["courses"])

@router.get("")
def course_details(request: Request,
                   code: str = Query(..., min_length=1),
                   term: str = Query(..., min_length=1)):
    try:
        result = get_course_details(code, term,
                                    db_path=request.app.state.database_path)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except sqlite3.Error as exc:
        raise HTTPException(status_code=503, detail="Course data is temporarily unavailable.") from exc
    status = 404 if result["status"] in {"course_not_found", "term_not_found"} else 200
    return JSONResponse(status_code=status, content=result)


@router.get("/cards")
def course_cards(request: Request,
                 code: str = Query(..., min_length=1),
                 term: str | None = Query(None, min_length=1)):
    try:
        result = lookup_course_cards(code, term, db_path=request.app.state.database_path)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except sqlite3.Error as exc:
        raise HTTPException(status_code=503, detail="Course data is temporarily unavailable.") from exc
    status = 200 if result["status"] == "ok" else 404
    return JSONResponse(status_code=status, content=result)
