from playwright.async_api import async_playwright, TimeoutError as PlaywrightTimeoutError
from urllib.parse import urlparse
import os
import re
import time
import base64


USERNAME_CANDIDATES = [
    'input[type="email"]',
    'input[autocomplete="username"]',
    'input[name="email"]',
    'input[name="username"]',
    'input[id*="email" i]',
    'input[id*="user" i]',
    'input[placeholder*="email" i]',
    'input[placeholder*="username" i]',
    'input[type="text"]',
]
PASSWORD_CANDIDATES = ['input[type="password"]']
SUBMIT_CANDIDATES = [
    'button[type="submit"]',
    'input[type="submit"]',
    'button:has-text("Sign in")',
    'button:has-text("Log in")',
    'button:has-text("Login")',
    'button:has-text("Continue")',
]


def _step_value(step, key, default=None):
    if isinstance(step, dict):
        return step.get(key, default)
    return getattr(step, key, default)


async def _first_visible(page, selectors, label):
    for selector in selectors:
        if not selector:
            continue
        try:
            matches = page.locator(selector)
            count = await matches.count()
            for index in range(min(count, 20)):
                locator = matches.nth(index)
                if await locator.is_visible() and await locator.is_enabled():
                    return locator, selector
        except Exception:
            continue
    raise RuntimeError(
        f"Could not detect a visible {label}. Open Authentication > Advanced settings and enter its CSS selector."
    )


async def _authenticate(page, auth):
    if not auth.login_url:
        raise RuntimeError("Login page address is missing in the saved authentication settings.")
    if not auth.username or not auth.password:
        raise RuntimeError("Saved test username or password is missing. Re-save the authentication settings.")

    parsed_site = urlparse(page.url)
    parsed_login = urlparse(auth.login_url)
    if parsed_site.netloc and parsed_login.netloc and parsed_site.netloc.lower() != parsed_login.netloc.lower():
        raise RuntimeError("Login page must use the same website origin as the configured site.")

    await page.goto(auth.login_url, wait_until="domcontentloaded", timeout=30000)

    user_selectors = ([auth.username_selector] if auth.username_selector else []) + USERNAME_CANDIDATES
    pass_selectors = ([auth.password_selector] if auth.password_selector else []) + PASSWORD_CANDIDATES
    submit_selectors = ([auth.submit_selector] if auth.submit_selector else []) + SUBMIT_CANDIDATES

    username, username_used = await _first_visible(page, user_selectors, "username/email field")
    password, password_used = await _first_visible(page, pass_selectors, "password field")
    submit, submit_used = await _first_visible(page, submit_selectors, "sign-in button")

    await username.fill(auth.username)
    await password.fill(auth.password)
    before_url = page.url
    await submit.click()

    try:
        await page.wait_for_load_state("domcontentloaded", timeout=8000)
    except PlaywrightTimeoutError:
        pass
    await page.wait_for_timeout(1200)

    if auth.success_selector:
        await page.locator(auth.success_selector).first.wait_for(state="visible", timeout=15000)
    if auth.success_text:
        try:
            await page.get_by_text(auth.success_text, exact=False).first.wait_for(state="visible", timeout=15000)
        except PlaywrightTimeoutError as exc:
            raise RuntimeError(f"Login submitted, but expected page text was not found: {auth.success_text}") from exc
    if auth.success_url and not re.search(auth.success_url, page.url):
        raise RuntimeError(f"Login submitted, but URL did not match expected pattern '{auth.success_url}'. Current URL: {page.url}")

    if not any([auth.success_selector, auth.success_text, auth.success_url]):
        # Do not treat a still-visible login form as a successful sign-in.
        user_visible = False
        pass_visible = False
        try:
            user_visible = await page.locator(username_used).first.is_visible()
        except Exception:
            pass
        try:
            pass_visible = await page.locator(password_used).first.is_visible()
        except Exception:
            pass
        if user_visible and pass_visible and page.url == before_url:
            body = (await page.locator("body").inner_text())[:1200]
            raise RuntimeError(
                "Login could not be confirmed: the login form is still visible and the URL did not change. "
                "Check the test credentials or add an expected dashboard URL/page text in Advanced settings. "
                f"Visible page text: {body}"
            )

    return {"usernameSelector": username_used, "passwordSelector": password_used, "submitSelector": submit_used}


async def execute_browser(site_url, steps, auth_config=None):
    started = time.time()
    results = []
    console_errors = []
    final_url = site_url

    async with async_playwright() as p:
        browser = await p.chromium.launch(
            headless=os.getenv("PLAYWRIGHT_HEADLESS", "true").lower() == "true",
            args=["--no-sandbox"],
        )
        context = await browser.new_context(
            viewport={"width": 1365, "height": 850},
            ignore_https_errors=False,
        )
        page = await context.new_page()
        page.set_default_timeout(15000)

        if auth_config and auth_config.enabled:
            try:
                detected = await _authenticate(page, auth_config)
                results.append({
                    "index": -1,
                    "action": "authenticate",
                    "selector": detected["submitSelector"],
                    "value": "",
                    "status": "passed",
                    "message": "Successfully signed in using the saved authentication profile.",
                })
            except Exception as exc:
                screenshot = None
                try:
                    screenshot = await page.screenshot(type="jpeg", quality=55)
                except Exception:
                    pass
                results.append({
                    "index": -1,
                    "action": "authenticate",
                    "selector": None,
                    "value": "",
                    "status": "failed",
                    "message": ("Authentication failed: " + str(exc))[:3000],
                    "screenshotBase64": base64.b64encode(screenshot).decode() if screenshot else None,
                })
                final_url = page.url
                await browser.close()
                return {
                    "status": "failed",
                    "durationMs": int((time.time() - started) * 1000),
                    "summary": results[-1]["message"],
                    "steps": results,
                    "consoleErrors": console_errors[:30],
                    "finalUrl": final_url,
                }

        page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
        page.on("pageerror", lambda err: console_errors.append(str(err)))

        try:
            for i, step in enumerate(steps):
                action = _step_value(step, "action")
                selector = _step_value(step, "selector") or _step_value(step, "target")
                value = _step_value(step, "value") or ""
                description = _step_value(step, "description")
                try:
                    if action == "visit":
                        target = value if value.startswith(("http://", "https://")) else site_url.rstrip("/") + "/" + value.lstrip("/")
                        await page.goto(target, wait_until="domcontentloaded", timeout=30000)
                    elif action == "click":
                        if not selector:
                            raise ValueError("Click step requires a CSS or Playwright selector in 'selector' or 'target'.")
                        await page.locator(selector).first.click()
                    elif action == "type":
                        if not selector:
                            raise ValueError("Type step requires a field selector.")
                        await page.locator(selector).first.fill(value)
                    elif action == "select":
                        if not selector:
                            raise ValueError("Select step requires a dropdown selector.")
                        await page.locator(selector).first.select_option(value)
                    elif action == "wait":
                        if selector:
                            await page.locator(selector).first.wait_for(state="visible")
                        else:
                            amount = float(value or 1000)
                            # JSON values under 100 are treated as seconds; larger values as milliseconds.
                            milliseconds = amount * 1000 if amount <= 100 else amount
                            await page.wait_for_timeout(min(max(milliseconds, 0), 30000))
                    elif action == "assert_text":
                        if not value:
                            raise ValueError("Check page text requires the expected text in 'value'.")
                        await page.get_by_text(value, exact=False).first.wait_for(state="visible", timeout=15000)
                    elif action == "assert_url":
                        if not value:
                            raise ValueError("Check URL requires an expected URL or regular-expression pattern in 'value'.")
                        try:
                            matched = re.search(value, page.url) is not None
                        except re.error:
                            matched = value in page.url
                        if not matched:
                            raise AssertionError(f"URL did not match expected pattern '{value}'. Current URL: {page.url}")

                    screenshot = await page.screenshot(type="jpeg", quality=50)
                    results.append({
                        "index": i,
                        "action": action,
                        "selector": selector,
                        "value": value,
                        "status": "passed",
                        "message": description or f"{action} completed successfully.",
                        "screenshotBase64": base64.b64encode(screenshot).decode(),
                    })
                except Exception as exc:
                    screenshot = None
                    try:
                        screenshot = await page.screenshot(type="jpeg", quality=55)
                    except Exception:
                        pass
                    results.append({
                        "index": i,
                        "action": action,
                        "selector": selector,
                        "value": value,
                        "status": "failed",
                        "message": str(exc)[:3000],
                        "screenshotBase64": base64.b64encode(screenshot).decode() if screenshot else None,
                    })
                    break
            final_url = page.url
        finally:
            await browser.close()

    failed = any(item["status"] == "failed" for item in results)
    status = "failed" if failed else "passed"
    if failed:
        failed_step = next(item for item in results if item["status"] == "failed")
        summary = f"The flow failed at step {failed_step['index'] + 1}: {failed_step['message']}"
    else:
        summary = f"All {len(results)} steps completed successfully."
    return {
        "status": status,
        "durationMs": int((time.time() - started) * 1000),
        "summary": summary,
        "steps": results,
        "consoleErrors": console_errors[:30],
        "finalUrl": final_url,
    }

