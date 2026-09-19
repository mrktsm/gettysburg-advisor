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
LANDED = re.compile(r"psinfo1\.gettysburg\.edu/ps[cp]/.*IScript_Main")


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
        page.wait_for_function("() => window.highpoint && window.highpoint.terms", timeout=60_000)
        context.storage_state(path=str(config.AUTH_STATE))
        browser.close()
    config.AUTH_STATE.chmod(0o600)
    print(f"Saved session to {config.AUTH_STATE.relative_to(config.ROOT)}")


if __name__ == "__main__":
    try:
        login()
    except PlaywrightError as e:
        sys.exit(f"Login failed: {e}")
