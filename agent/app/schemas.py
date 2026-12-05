from pydantic import BaseModel, Field, ConfigDict, model_validator
from typing import Optional, Literal


class Step(BaseModel):
    model_config = ConfigDict(extra="ignore")

    action: Literal["visit", "click", "type", "select", "wait", "assert_text", "assert_url"]
    selector: Optional[str] = None
    target: Optional[str] = None
    value: Optional[str] = None
    description: Optional[str] = None

    @model_validator(mode="before")
    @classmethod
    def accept_target_as_selector(cls, data):
        if isinstance(data, dict):
            data = dict(data)
            if not data.get("selector") and data.get("target"):
                data["selector"] = data["target"]
        return data


class AuthConfig(BaseModel):
    model_config = ConfigDict(extra="ignore")

    enabled: bool = False
    login_url: Optional[str] = None
    username: Optional[str] = None
    password: Optional[str] = None
    username_selector: Optional[str] = None
    password_selector: Optional[str] = None
    submit_selector: Optional[str] = None
    success_selector: Optional[str] = None
    success_text: Optional[str] = None
    success_url: Optional[str] = None


class RunRequest(BaseModel):
    site_url: str
    flow_steps: list[Step] = Field(default_factory=list, max_length=100)
    auth_config: Optional[AuthConfig] = None
    run_id: Optional[str] = None


class GenerateRequest(BaseModel):
    site_url: str
    description: str
