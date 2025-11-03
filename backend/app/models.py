from __future__ import annotations

from typing import Any, Optional

from pydantic import BaseModel, Field


class SQLRequest(BaseModel):
    sql: str = Field(..., description="???? SQL ????")
    params: Optional[list[Any]] = Field(
        default=None,
        description="???????????? SQL ??",
    )


class SQLResponse(BaseModel):
    rowcount: int
    rows: list[dict[str, Any]]
