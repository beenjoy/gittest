from __future__ import annotations

from contextlib import contextmanager
from typing import Any, Iterable, Optional

from psycopg_pool import ConnectionPool
from psycopg.rows import dict_row

from .config import settings


class Database:
    def __init__(self, dsn: str) -> None:
        self._dsn = dsn
        self._pool: Optional[ConnectionPool] = None

    def init_pool(self) -> None:
        if self._pool is None:
            self._pool = ConnectionPool(
                conninfo=self._dsn,
                min_size=1,
                max_size=10,
                open=False,
                kwargs={"autocommit": True},
            )

    def open(self) -> None:
        if self._pool is None:
            raise RuntimeError("Connection pool has not been initialized")
        if self._pool.closed:
            self._pool.open()

    def close(self) -> None:
        if self._pool is not None and not self._pool.closed:
            self._pool.close()

    @contextmanager
    def connection(self):
        if self._pool is None:
            raise RuntimeError("Connection pool is not ready")
        with self._pool.connection() as conn:
            yield conn

    def fetch_all(self, query: str, params: Optional[Iterable[Any]] = None) -> list[dict[str, Any]]:
        if self._pool is None:
            raise RuntimeError("Connection pool is not ready")
        with self._pool.connection() as conn:
            with conn.cursor(row_factory=dict_row) as cur:
                cur.execute(query, params)
                return list(cur.fetchall())

    def fetch_one(self, query: str, params: Optional[Iterable[Any]] = None) -> Optional[dict[str, Any]]:
        if self._pool is None:
            raise RuntimeError("Connection pool is not ready")
        with self._pool.connection() as conn:
            with conn.cursor(row_factory=dict_row) as cur:
                cur.execute(query, params)
                return cur.fetchone()

    def execute(self, query: str, params: Optional[Iterable[Any]] = None) -> None:
        if self._pool is None:
            raise RuntimeError("Connection pool is not ready")
        with self._pool.connection() as conn:
            with conn.cursor() as cur:
                cur.execute(query, params)


db = Database(settings.postgres_dsn)
