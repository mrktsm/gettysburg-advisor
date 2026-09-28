"""Interactive login: opens Chrome, you sign in through Microsoft SSO, cookies are saved.

    python -m scraper.auth

The saved session file (.auth/peoplesoft_state.json) is equivalent to being logged in
as you. It is gitignored and chmod 600; don't share or commit it.
"""

import re
import sys

from playwright.sync_api import Error as PlaywrightError
from playwright.sync_api import sync_playwright

from . import config

LOGIN_TIMEOUT_MS = 5 * 60 * 1000
# Any HCX page: after SSO you may land on the dashboard rather than where you started.
LANDED = re.compile(r"psinfo1\.gettysburg\.edu/ps[cp]/.*IScript_")


def login() -> None:
    config.AUTH_STATE.parent.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        try:
            browser = p.chromium.launch(channel="chrome", headless=False)
        except PlaywrightError:
            # No system Chrome; needs `playwright install chromium` first.
            browser = p.chromium.launch(headless=False)
        context = browser.new_context()
        page = context.new_page()
        page.goto(config.BROWSE_CLASSES_MAIN)
        print("Log in to PeopleSoft in the browser window that just opened (waiting up to 5 minutes)...")
        page.wait_for_url(LANDED, timeout=LOGIN_TIMEOUT_MS)
        # Let the app settle, but don't fail the login over it: not every HCX page
        # exposes window.highpoint, and the cookies are what we actually need.
        try:
            page.wait_for_function("() => window.highpoint", timeout=15_000)
        except PlaywrightError:
            pass
        context.storage_state(path=str(config.AUTH_STATE))
        browser.close()
    config.AUTH_STATE.chmod(0o600)
    print(f"Saved session to {config.AUTH_STATE.relative_to(config.ROOT)}")

    # Verify with a real request rather than by guessing at page internals.
    from .client import PeopleSoftClient

    try:
        terms = PeopleSoftClient(delay=0).bootstrap()["terms"]
    except Exception as e:  # noqa: BLE001 - report whatever went wrong
        sys.exit(f"Session saved but not working ({e}). Try `python -m scraper.auth` again.")
    print(f"Session works: {len(terms)} terms visible.")


if __name__ == "__main__":
    try:
        login()
    except PlaywrightError as e:
        sys.exit(f"Login failed: {e}")
