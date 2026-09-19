"""HTTP client for the PeopleSoft IScript endpoints.

Handles the saved login session, polite rate limiting, retries, detecting an expired
session, and an on-disk cache of raw responses (so re-running normalization is free).
"""

import base64
import hashlib
import json
import re
import time
from pathlib import Path

import requests

from . import config


class AuthExpired(RuntimeError):
    pass


class PeopleSoftError(RuntimeError):
    pass


_EMBEDDED_JSON = re.compile(r"window\.highpoint\s*=\s*JSON\.parse\(decodeURIComponent\(escape\(atob\(`([^`]+)`\)")
_LOGIN_MARKERS = ("login.microsoftonline.com", "cmd=login", "SAMLRequest")


def decode_embedded_json(html: str) -> dict:
    """Pages like Class Details ship their data as `window.highpoint = JSON.parse(... atob(`<b64>`))`."""
    m = _EMBEDDED_JSON.search(html)
    if not m:
        raise PeopleSoftError(f"No embedded window.highpoint JSON found: {html[:200]!r}")
    return json.loads(base64.b64decode(m.group(1)).decode("utf-8"))


class PeopleSoftClient:
    def __init__(self, delay: float = 0.75, use_cache: bool = True, cache_dir: Path = config.RAW_CACHE_DIR):
        if not config.AUTH_STATE.exists():
            raise AuthExpired("No saved session. Run `python -m scraper.auth` first.")
        self.delay = delay
        self.use_cache = use_cache
        self.cache_dir = cache_dir
        self.requests_made = 0
        self._last_request = 0.0
        self.session = requests.Session()
        self.session.headers["User-Agent"] = config.USER_AGENT
        state = json.loads(config.AUTH_STATE.read_text())
        for c in state["cookies"]:
            self.session.cookies.set(c["name"], c["value"], domain=c["domain"], path=c["path"])

    # -- endpoints ---------------------------------------------------------------

    def bootstrap(self) -> dict:
        """Browse Classes page config: terms list, default term, careers."""
        html = self._get_text(config.BROWSE_CLASSES_MAIN, {})
        return decode_embedded_json(html)

    def subjects(self, term: str, career: str) -> list[dict]:
        params = {"institution": config.INSTITUTION, "term": term, "acad_career": career}
        return self._get_json(config.BROWSE_CLASSES + "Subjects", params)["subjects"]

    def browse_courses(self, term: str, career: str, subject: str = "") -> list[dict]:
        """Courses with sections in `term`. An empty subject returns every subject."""
        params = {"institution": config.INSTITUTION, "term": term, "acad_career": career, "subject": subject}
        return self._get_json(config.BROWSE_CLASSES + "BrowseCourses", params)["courses"]

    def browse_sections(self, term: str, career: str, subject: str, catalog_nbr: str, course_id: str) -> list[dict]:
        params = {
            "institution": config.INSTITUTION,
            "term": term,
            "x_acad_career": career,
            "subject": subject,
            "catalog_nbr": catalog_nbr,
            "course_id": course_id,
            "campus": "",
            "location": "",
        }
        return self._get_json(config.BROWSE_CLASSES + "BrowseSections", params)["sections"]

    def course_details(self, course_id: str) -> dict:
        params = {"institution": config.INSTITUTION, "course_id": course_id}
        return self._get_json(config.COURSE_CATALOG + "CatalogCourseDetails", params)["course_details"]

    def catalog_subjects(self, career: str) -> list[dict]:
        """Every subject in the course catalog, including ones with nothing scheduled."""
        params = {"institution": config.INSTITUTION, "x_acad_career": career}
        return self._get_json(config.COURSE_CATALOG + "CatalogSubjects", params)["subjects"]

    def catalog_subject_courses(self, subject: str, career: str) -> list[dict]:
        """Every catalog course in a subject, whether or not it's offered in any given term."""
        params = {"institution": config.INSTITUTION, "x_acad_career": career, "subject": subject}
        return self._get_json(config.COURSE_CATALOG + "SubjectCourses", params)["courses"]

    def class_search(self, term: str, subject: str) -> list[dict]:
        """All sections of a subject from Class Search (a second, independent listing,
        used to cross-check BrowseSections)."""
        classes, page = [], 1
        while True:
            params = {"institution": config.INSTITUTION, "term": term, "subject": subject, "enrl_stat": "", "page": str(page)}
            data = self._get_json(config.CLASS_SEARCH + "ClassSearch", params)
            classes.extend(data["classes"])
            if page >= data.get("pageCount", 1):
                return classes
            page += 1

    def class_details(self, term: str, class_nbr: int) -> dict:
        """Per-section extras (class notes, consent, textbooks). Only `section_info` is kept;
        the rest of the page payload is about the logged-in student."""
        params = {"institution": config.INSTITUTION, "x_term": term, "class_nbr": str(class_nbr)}
        key = self._cache_key("ClassDetails", params)
        cached = self._read_cache(key)
        if cached is not None:
            return cached
        html = self._get_text(config.CLASS_DETAILS + "Main", params)
        section_info = decode_embedded_json(html)["section_info"]
        self._write_cache(key, section_info)
        return section_info

    # -- plumbing ----------------------------------------------------------------

    def _get_json(self, url: str, params: dict):
        key = self._cache_key(url.rsplit("IScript_", 1)[-1], params)
        cached = self._read_cache(key)
        if cached is not None:
            return cached
        text = self._get_text(url, params)
        try:
            data = json.loads(text)
        except json.JSONDecodeError:
            raise PeopleSoftError(f"Expected JSON from {url} {params}, got: {text[:300]!r}") from None
        self._write_cache(key, data)
        return data

    def _get_text(self, url: str, params: dict) -> str:
        for attempt in range(3):
            wait = self.delay - (time.monotonic() - self._last_request)
            if wait > 0:
                time.sleep(wait)
            self._last_request = time.monotonic()
            self.requests_made += 1
            try:
                r = self.session.get(url, params=params, allow_redirects=False, timeout=30)
            except requests.RequestException:
                if attempt == 2:
                    raise
                time.sleep(2 ** attempt * 2)
                continue
            if r.is_redirect or any(m in r.text[:2000] for m in _LOGIN_MARKERS):
                raise AuthExpired("PeopleSoft session expired. Run `python -m scraper.auth` again.")
            if r.status_code >= 500 and attempt < 2:
                time.sleep(2 ** attempt * 2)
                continue
            r.raise_for_status()
            return r.text
        raise PeopleSoftError(f"Gave up on {url}")

    @staticmethod
    def _cache_key(endpoint: str, params: dict) -> str:
        blob = json.dumps(params, sort_keys=True)
        readable = "_".join(str(v) for v in params.values() if v and v != config.INSTITUTION)
        return f"{endpoint}/{readable}_{hashlib.sha1(blob.encode()).hexdigest()[:8]}"

    def _read_cache(self, key: str):
        path = self.cache_dir / f"{key}.json"
        if self.use_cache and path.exists():
            return json.loads(path.read_text())
        return None

    def _write_cache(self, key: str, data) -> None:
        path = self.cache_dir / f"{key}.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(data, indent=1))
