from pydantic import BaseModel, Field
from typing import Literal, Optional
class Step(BaseModel):
    action: Literal["visit","click","type","select","wait","assert_text","assert_url"]
    selector: Optional[str] = None
    value: Optional[str] = None
    description: Optional[str] = None
class RunRequest(BaseModel):
    site_url: str
    flow_steps: list[Step] = Field(default_factory=list)
    run_id: Optional[str] = None
class GenerateRequest(BaseModel):
    site_url: str
    description: str
