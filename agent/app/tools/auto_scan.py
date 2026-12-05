"""Autonomous, same-origin deployment scanner with safe SPA navigation discovery."""
import time, base64, re
from urllib.parse import urljoin, urlparse, urldefrag
from playwright.async_api import async_playwright
from .browser import _authenticate

NAV_WORDS = re.compile(
    r"overview|dashboard|home|job postings?|applications?|candidates?|interviews?|"
    r"employees?|users?|settings|reports?|analytics|profile|departments?|tickets?",
    re.I,
)

async def execute_auto_scan(site_url, auth_config=None, max_pages=12):
    started = time.time()
    checks, pages, console_errors, network_errors = [], [], [], []
    seen = set()
    base = urlparse(site_url)
    base_host = (base.hostname or "").lower()
    base_origin = f"{base.scheme}://{base.netloc}"

    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=["--no-sandbox"])
        context = await browser.new_context(
            viewport={"width": 1365, "height": 850},
            ignore_https_errors=False,
        )
        page = await context.new_page()
        page.set_default_timeout(8000)

        def on_console(msg):
            if msg.type == "error":
                console_errors.append(msg.text[:1000])

        def on_page_error(err):
            console_errors.append(str(err)[:1000])

        def on_response(response):
            if response.status >= 400:
                host = (urlparse(response.url).hostname or "").lower()
                network_errors.append({
                    "url": response.url,
                    "status": response.status,
                    "sameOrigin": host == base_host,
                    "kind": "application" if host == base_host else "third_party",
                })

        def on_request_failed(request):
            host = (urlparse(request.url).hostname or "").lower()
            failure = request.failure or "request failed"
            # Browser aborts caused by route changes are common and not deployment failures.
            benign_abort = "ERR_ABORTED" in failure or "NS_BINDING_ABORTED" in failure
            network_errors.append({
                "url": request.url,
                "failure": failure,
                "sameOrigin": host == base_host,
                "kind": "benign_abort" if benign_abort else ("application" if host == base_host else "third_party"),
            })

        page.on("console", on_console)
        page.on("pageerror", on_page_error)
        page.on("response", on_response)
        page.on("requestfailed", on_request_failed)

        auth_result = None
        spa_views = []
        try:
            if auth_config and auth_config.get("enabled"):
                from types import SimpleNamespace
                await page.goto(site_url, wait_until="domcontentloaded", timeout=30000)
                if not auth_config.get("login_url"):
                    # Discover an in-origin login link if present.
                    login_links = page.locator('a[href]')
                    for i in range(min(await login_links.count(), 80)):
                        link = login_links.nth(i)
                        try:
                            label = ((await link.inner_text()) or "") + " " + (await link.get_attribute("aria-label") or "")
                            href = await link.get_attribute("href")
                            candidate = urljoin(page.url, href or "")
                            if re.search(r"log\s*in|sign\s*in", label, re.I) and urlparse(candidate).netloc == base.netloc:
                                await page.goto(candidate, wait_until="domcontentloaded", timeout=20000)
                                break
                        except Exception:
                            continue
                auth_result = await _authenticate(page, SimpleNamespace(**auth_config))
                checks.append({
                    "index": len(checks), "action": "authentication", "status": "passed",
                    "message": "Login completed and an authenticated state was detected.",
                    "details": {"verification": auth_result.get("verification"), "finalUrl": auth_result.get("finalUrl")}
                })

            queue = [site_url]
            while queue and len(pages) < max_pages:
                url = queue.pop(0)
                url, _ = urldefrag(url)
                parsed = urlparse(url)
                if parsed.netloc.lower() != base.netloc.lower() or parsed.scheme not in ("http", "https") or url in seen:
                    continue
                seen.add(url)
                page_check = {
                    "url": url, "title": "", "status": "passed", "links": [],
                    "buttons": [], "forms": [], "issues": [], "screenshotBase64": None,
                }
                try:
                    response = await page.goto(url, wait_until="domcontentloaded", timeout=30000)
                    await page.wait_for_timeout(600)
                    page_check["httpStatus"] = response.status if response else None
                    page_check["finalUrl"] = page.url
                    if urlparse(page.url).netloc.lower() != base.netloc.lower():
                        page_check["status"] = "failed"
                        page_check["issues"].append("Navigation redirected outside the configured website origin.")
                        pages.append(page_check)
                        checks.append({"index": len(checks), "action": "page_scan", "status": "failed", "url": url, "message": "Cross-origin redirect blocked."})
                        continue
                    page_check["title"] = await page.title()
                    if response and response.status >= 400:
                        page_check["issues"].append(f"Page returned HTTP {response.status}")

                    data = await page.evaluate("""() => {
                      const visible = e => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
                      const label = e => (e.innerText || e.value || e.getAttribute('aria-label') || e.getAttribute('title') || '').trim().slice(0,100);
                      return {
                        links:[...document.querySelectorAll('a[href]')].map(a=>({text:label(a),href:a.href,visible:visible(a)})).filter(x=>x.href && x.visible).slice(0,150),
                        buttons:[...document.querySelectorAll('button,input[type=button],input[type=submit],[role=button],[role=tab]')].map(b=>({text:label(b),disabled:!!b.disabled,visible:visible(b),role:b.getAttribute('role')||b.tagName.toLowerCase()})).filter(x=>x.visible).slice(0,120),
                        forms:[...document.forms].map(f=>({action:f.action,method:(f.method||'get').toUpperCase(),fields:[...f.querySelectorAll('input,textarea,select')].map(x=>({type:x.type||x.tagName.toLowerCase(),name:x.name||'',label:x.labels?.[0]?.innerText||x.getAttribute('aria-label')||x.placeholder||'',required:!!x.required})).slice(0,40)})),
                        headings:[...document.querySelectorAll('h1,h2,h3')].map(x=>x.innerText.trim()).filter(Boolean).slice(0,40),
                        bodyText:(document.body?.innerText||'').slice(0,1600)
                      };
                    }""")
                    page_check.update(data)

                    # Collect ordinary in-origin links.
                    for link in data["links"]:
                        if re.search(r"\blog\s*out\b|\bsign\s*out\b|\blogout\b|\bsignout\b", link.get("text", ""), re.I):
                            continue
                        candidate, _ = urldefrag(link["href"])
                        lp = urlparse(candidate)
                        if lp.netloc.lower() == base.netloc.lower() and lp.scheme in ("http", "https") and candidate not in seen and candidate not in queue:
                            queue.append(candidate)

                    # Discover client-side routes through navigation controls and tabs only.
                    # Do not click arbitrary page buttons, form submit buttons, delete, publish,
                    # payment, or other business-action controls.
                    nav_controls = page.locator(
                        'nav button, aside button, [role="navigation"] button, '
                        'nav [role="tab"], aside [role="tab"], [role="navigation"] [role="tab"]'
                    )
                    count = min(await nav_controls.count(), 40)
                    for idx in range(count):
                        if len(queue) + len(pages) >= max_pages * 2:
                            break
                        control = nav_controls.nth(idx)
                        try:
                            if not await control.is_visible() or not await control.is_enabled():
                                continue
                            label = ((await control.inner_text()) or "") + " " + (await control.get_attribute("aria-label") or "")
                            label = re.sub(r"\s+", " ", label).strip()
                            if not label or not NAV_WORDS.search(label):
                                continue
                            before = page.url
                            await control.click(timeout=2500)
                            await page.wait_for_timeout(350)
                            after = page.url
                            if urlparse(after).netloc.lower() == base.netloc.lower():
                                route, _ = urldefrag(after)
                                if route != before and route not in seen and route not in queue:
                                    queue.append(route)
                                elif route == before:
                                    # A tab may switch content without changing URL. Save a virtual view.
                                    headings = await page.locator("h1,h2,h3").all_inner_texts()
                                    body = (await page.locator("body").inner_text())[:500]
                                    view_key = (label.lower(), tuple(headings[:4]))
                                    if not any(v.get("_key") == view_key for v in spa_views):
                                        spa_views.append({
                                            "_key": view_key,
                                            "label": label,
                                            "url": after,
                                            "headings": headings[:12],
                                            "bodyPreview": body,
                                        })
                        except Exception:
                            # A navigation control may disappear after route transition.
                            continue
                        # Return to this page before testing the next candidate control.
                        if page.url != url:
                            try:
                                await page.goto(url, wait_until="domcontentloaded", timeout=15000)
                            except Exception:
                                pass

                    if not page_check["title"]:
                        page_check["issues"].append("Page title is empty")
                    if not data["headings"]:
                        page_check["issues"].append("No H1/H2/H3 heading found")
                    if not data["bodyText"].strip():
                        page_check["issues"].append("Page has no readable body text")
                    shot = await page.screenshot(type="jpeg", quality=45, full_page=False)
                    page_check["screenshotBase64"] = base64.b64encode(shot).decode()
                except Exception as exc:
                    page_check["status"] = "failed"
                    page_check["issues"].append(str(exc)[:1000])
                if page_check["issues"]:
                    page_check["status"] = "failed"
                pages.append(page_check)
                checks.append({
                    "index": len(checks), "action": "page_scan", "status": page_check["status"],
                    "url": url, "message": f"Scanned {url}; {len(page_check['issues'])} issue(s) found."
                })

            app_network_errors = [x for x in network_errors if x.get("sameOrigin") and x.get("kind") != "benign_abort"]
            third_party_errors = [x for x in network_errors if not x.get("sameOrigin") and x.get("kind") != "benign_abort"]
            benign_aborts = [x for x in network_errors if x.get("kind") == "benign_abort"]

            if console_errors:
                checks.append({
                    "index": len(checks), "action": "browser_console", "status": "failed",
                    "message": f"Captured {len(console_errors)} browser console error(s).",
                    "details": console_errors[:20],
                })
            if app_network_errors:
                checks.append({
                    "index": len(checks), "action": "network", "status": "failed",
                    "message": f"Captured {len(app_network_errors)} failed or HTTP-error request(s) to your application.",
                    "details": app_network_errors[:30],
                })
            if third_party_errors:
                checks.append({
                    "index": len(checks), "action": "network_warning", "status": "passed",
                    "message": f"Captured {len(third_party_errors)} third-party network warning(s); these do not fail the application scan.",
                    "details": third_party_errors[:30],
                })
            if benign_aborts:
                checks.append({
                    "index": len(checks), "action": "navigation_notice", "status": "passed",
                    "message": f"Ignored {len(benign_aborts)} normal browser request abort(s) during navigation.",
                })
        finally:
            await browser.close()

    failed_pages = sum(1 for x in pages if x["status"] == "failed")
    app_network_errors = [x for x in network_errors if x.get("sameOrigin") and x.get("kind") != "benign_abort"]
    third_party_errors = [x for x in network_errors if not x.get("sameOrigin") and x.get("kind") != "benign_abort"]
    status = "failed" if failed_pages or console_errors or app_network_errors else "passed"
    # Remove private helper keys from virtual view objects.
    for view in spa_views:
        view.pop("_key", None)
    return {
        "status": status,
        "durationMs": int((time.time() - started) * 1000),
        "summary": (
            f"Scanned {len(pages)} URL page(s) and discovered {len(spa_views)} SPA tab/view(s). "
            f"{failed_pages} page(s) had issues, {len(console_errors)} console error(s), "
            f"{len(app_network_errors)} application network issue(s), and "
            f"{len(third_party_errors)} third-party warning(s)."
        ),
        "steps": checks,
        "pages": pages,
        "spaViews": spa_views,
        "consoleErrors": console_errors[:50],
        "networkErrors": network_errors[:50],
        "finalUrl": pages[-1].get("finalUrl") if pages else site_url,
        "authResult": auth_result,
    }
