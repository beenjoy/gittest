from __future__ import annotations

import re


PROHIBITED_KEYWORDS = {
    "insert",
    "update",
    "delete",
    "drop",
    "alter",
    "truncate",
    "create",
    "grant",
    "revoke",
    "comment",
}


def ensure_readonly_sql(sql: str) -> None:
    cleaned = sql.strip()
    if not cleaned:
        raise ValueError("SQL ??????")

    normalized = re.sub(r"\s+", " ", cleaned.lower())

    if not re.search(r"\bselect\b", normalized):
        raise ValueError("??????SELECT???")

    if re.search(r";.+", cleaned, re.DOTALL):
        raise ValueError("????????????? SQL ??")

    for keyword in PROHIBITED_KEYWORDS:
        pattern = rf"\b{keyword}\b"
        if re.search(pattern, normalized):
            raise ValueError(f"???????????????{keyword}")
