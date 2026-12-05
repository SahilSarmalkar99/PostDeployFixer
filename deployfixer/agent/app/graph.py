import os, json
from langchain_groq import ChatGroq
from langchain_core.prompts import ChatPromptTemplate
from .schemas import Step

def generate_steps(site_url, description):
    key=os.getenv("GROQ_API_KEY")
    if not key: raise RuntimeError("GROQ_API_KEY is not configured")
    llm=ChatGroq(api_key=key,model=os.getenv("GROQ_MODEL","llama-3.3-70b-versatile"),temperature=0)
    prompt=ChatPromptTemplate.from_messages([("system","Convert the user's website journey into a safe ordered browser test. Return only JSON array. Allowed actions: visit, click, type, select, wait, assert_text, assert_url. Each object has action, selector (optional), value (optional), description. Never invent credentials. Prefer robust accessible selectors; use CSS selectors only when needed."),("human","Website: {url}\nJourney: {description}\nReturn JSON array only.")])
    raw=(prompt|llm).invoke({"url":site_url,"description":description}).content
    if isinstance(raw,list): raw="".join(x.get("text","") for x in raw)
    raw=str(raw).strip().removeprefix("```json").removesuffix("```").strip()
    data=json.loads(raw)
    return [Step.model_validate(x).model_dump() for x in data]
