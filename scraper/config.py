"""Endpoints and paths for Gettysburg's PeopleSoft (HighPoint Campus Experience) class data.

All data comes from IScript endpoints behind the Browse Classes page. They return
JSON, except Class Details, which embeds base64-encoded JSON in its HTML.
"""

from pathlib import Path

HOST = "https://psinfo1.gettysburg.edu"
INSTITUTION = "GBURG"
DEFAULT_CAREER = "UGRD"

_PSC = f"{HOST}/psc/SA8PROD/EMPLOYEE/SA/s"
BROWSE_CLASSES = f"{_PSC}/WEBLIB_HCX_CM.H_BROWSE_CLASSES.FieldFormula.IScript_"
COURSE_CATALOG = f"{_PSC}/WEBLIB_HCX_CM.H_COURSE_CATALOG.FieldFormula.IScript_"
CLASS_DETAILS = f"{_PSC}/WEBLIB_HCX_CM.H_CLASS_DETAILS.FieldFormula.IScript_"
CLASS_SEARCH = f"{_PSC}/WEBLIB_HCX_CM.H_CLASS_SEARCH.FieldFormula.IScript_"

# Page the login flow should end on; also the page whose bootstrap JSON lists terms.
BROWSE_CLASSES_MAIN = BROWSE_CLASSES + "Main"

ROOT = Path(__file__).resolve().parent.parent
AUTH_STATE = ROOT / ".auth" / "peoplesoft_state.json"
DATA_DIR = ROOT / "data"
RAW_CACHE_DIR = DATA_DIR / "raw"

USER_AGENT = "cs440-course-advisor/0.1 (Gettysburg College capstone; course data scraper)"
