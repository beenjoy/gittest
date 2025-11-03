from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from psycopg import Error as PsycopgError

from .db import db
from .models import SQLRequest, SQLResponse
from .services import get_relationships, get_tables_metadata
from .sql_validation import ensure_readonly_sql


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.init_pool()
    db.open()
    try:
        yield
    finally:
        db.close()


app = FastAPI(title="LLM SQL Assistant Backend", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health_check() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/schema/tables")
def list_tables() -> dict[str, list[dict[str, object]]]:
    tables = get_tables_metadata()
    return {"tables": tables}


@app.get("/schema/relationships")
def list_relationships() -> dict[str, list[dict[str, object]]]:
    relationships = get_relationships()
    return {"relationships": relationships}


@app.post("/query", response_model=SQLResponse)
def execute_query(payload: SQLRequest) -> SQLResponse:
    try:
        ensure_readonly_sql(payload.sql)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    params = payload.params
    try:
        rows = db.fetch_all(payload.sql, params)
    except PsycopgError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return SQLResponse(rowcount=len(rows), rows=rows)
