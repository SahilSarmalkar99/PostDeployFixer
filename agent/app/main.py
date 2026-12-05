import os
from dotenv import load_dotenv
from fastapi import FastAPI, Header, HTTPException
from .schemas import RunRequest, GenerateRequest
from .tools.browser import execute_browser
from .tools.auto_scan import execute_auto_scan
from .graph import generate_steps
load_dotenv(); app=FastAPI(title="Post Deploy Flow Checker Agent",version="1.0.0")
def authorize(key):
    if not os.getenv("AGENT_KEY") or key!=os.getenv("AGENT_KEY"): raise HTTPException(401,"Unauthorized agent request")
@app.get("/health")
def health(): return {"status":"ok","service":"browser-agent"}
@app.post("/agent/run-flow")
async def run_flow(body:RunRequest,x_agent_key:str=Header(default="")):
    authorize(x_agent_key)
    if len(body.flow_steps)>100: raise HTTPException(400,"Maximum 100 steps per flow")
    return await execute_browser(body.site_url,body.flow_steps,body.auth_config)
@app.post("/agent/generate-flow")
def create_flow(body:GenerateRequest,x_agent_key:str=Header(default="")):
    authorize(x_agent_key)
    try: return {"steps":generate_steps(body.site_url,body.description)}
    except Exception as e: raise HTTPException(502,str(e))

@app.post("/agent/auto-scan")
async def auto_scan(body: RunRequest, x_agent_key: str = Header(default="")):
    authorize(x_agent_key)
    auth = body.auth_config.model_dump() if body.auth_config else None
    try:
        max_pages = max(1, min(int(os.getenv("AUTO_SCAN_MAX_PAGES", "30")), 50))
        return await execute_auto_scan(body.site_url, auth_config=auth, max_pages=max_pages)
    except Exception as e:
        raise HTTPException(502, f"Automatic scan failed: {str(e)}")
