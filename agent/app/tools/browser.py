from playwright.async_api import async_playwright
import os, re, time
async def execute_browser(site_url, steps):
    started=time.time(); results=[]; console_errors=[]; final_url=site_url
    async with async_playwright() as p:
        browser=await p.chromium.launch(headless=os.getenv("PLAYWRIGHT_HEADLESS","true").lower()=="true",args=["--no-sandbox"])
        context=await browser.new_context(viewport={"width":1365,"height":850},ignore_https_errors=False)
        page=await context.new_page(); page.set_default_timeout(12000)
        page.on("console",lambda msg: console_errors.append(msg.text) if msg.type=="error" else None)
        page.on("pageerror",lambda err: console_errors.append(str(err)))
        try:
            for i,step in enumerate(steps):
                action=step.action; selector=step.selector; value=step.value or ""
                try:
                    if action=="visit":
                        target=value if value.startswith("http") else site_url.rstrip("/")+"/"+value.lstrip("/")
                        await page.goto(target,wait_until="domcontentloaded",timeout=25000)
                    elif action=="click": await page.locator(selector).first.click()
                    elif action=="type": await page.locator(selector).first.fill(value)
                    elif action=="select": await page.locator(selector).first.select_option(value)
                    elif action=="wait":
                        if selector: await page.locator(selector).first.wait_for(state="visible")
                        else: await page.wait_for_timeout(min(int(value or "1000"),10000))
                    elif action=="assert_text":
                        if value not in await page.locator("body").inner_text(): raise AssertionError(f"Expected text not found: {value[:100]}")
                    elif action=="assert_url":
                        if not re.search(value,page.url): raise AssertionError(f"URL did not match expected pattern: {value}")
                    shot=await page.screenshot(type="jpeg",quality=55,full_page=False)
                    results.append({"index":i,"action":action,"status":"passed","message":step.description or f"{action} completed","screenshotBase64":__import__("base64").b64encode(shot).decode()})
                except Exception as exc:
                    shot=None
                    try:
                        shot=await page.screenshot(type="jpeg",quality=50)
                    except Exception:
                        pass
                    results.append({"index":i,"action":action,"status":"failed","message":str(exc)[:300],"screenshotBase64":__import__("base64").b64encode(shot).decode() if shot else None})
                    break
            final_url=page.url
        finally: await browser.close()
    failed=any(x["status"]=="failed" for x in results); status="failed" if failed else "passed"
    summary=(f"The flow failed at step {next(x['index']+1 for x in results if x['status']=='failed')}: {next(x['message'] for x in results if x['status']=='failed')}") if failed else f"All {len(results)} steps completed successfully."
    return {"status":status,"durationMs":int((time.time()-started)*1000),"summary":summary,"steps":results,"consoleErrors":console_errors[:30],"finalUrl":final_url}
