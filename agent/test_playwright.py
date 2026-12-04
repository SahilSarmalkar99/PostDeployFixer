
import asyncio
from playwright.async_api import async_playwright

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        print("PLAYWRIGHT WORKING")
        await browser.close()

if __name__ == "__main__":
    asyncio.set_event_loop_policy(
        asyncio.WindowsProactorEventLoopPolicy()
    )
    asyncio.run(main())
