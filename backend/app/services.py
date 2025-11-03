from __future__ import annotations

from collections import defaultdict
from typing import Any

from .db import db

EXCLUDED_SCHEMAS = {"pg_catalog", "information_schema"}


def get_tables_metadata() -> list[dict[str, Any]]:
    tables_query = """
        SELECT table_schema, table_name
        FROM information_schema.tables
        WHERE table_type = 'BASE TABLE'
          AND table_schema NOT IN (%s, %s)
        ORDER BY table_schema, table_name;
    """

    columns_query = """
        SELECT table_schema,
               table_name,
               column_name,
               data_type,
               is_nullable,
               column_default,
               character_maximum_length,
               numeric_precision,
               numeric_scale
        FROM information_schema.columns
        WHERE table_schema NOT IN (%s, %s)
        ORDER BY table_schema, table_name, ordinal_position;
    """

    pk_query = """
        SELECT tc.table_schema,
               tc.table_name,
               kcu.column_name,
               kcu.ordinal_position
        FROM information_schema.table_constraints AS tc
        JOIN information_schema.key_column_usage AS kcu
          ON tc.constraint_name = kcu.constraint_name
         AND tc.table_schema = kcu.table_schema
         AND tc.table_name = kcu.table_name
        WHERE tc.constraint_type = 'PRIMARY KEY'
        ORDER BY tc.table_schema, tc.table_name, kcu.ordinal_position;
    """

    fk_query = """
        SELECT
            tc.constraint_name,
            tc.table_schema    AS source_schema,
            tc.table_name      AS source_table,
            kcu.column_name    AS source_column,
            ccu.table_schema   AS target_schema,
            ccu.table_name     AS target_table,
            ccu.column_name    AS target_column,
            kcu.ordinal_position
        FROM information_schema.table_constraints AS tc
        JOIN information_schema.key_column_usage AS kcu
          ON tc.constraint_name = kcu.constraint_name
         AND tc.table_schema = kcu.table_schema
        JOIN information_schema.constraint_column_usage AS ccu
          ON tc.constraint_name = ccu.constraint_name
         AND tc.table_schema = ccu.table_schema
        WHERE tc.constraint_type = 'FOREIGN KEY'
        ORDER BY tc.table_schema, tc.table_name, tc.constraint_name, kcu.ordinal_position;
    """

    tables = db.fetch_all(tables_query, tuple(EXCLUDED_SCHEMAS))
    columns = db.fetch_all(columns_query, tuple(EXCLUDED_SCHEMAS))
    primary_keys = db.fetch_all(pk_query)
    foreign_keys = db.fetch_all(fk_query)

    columns_by_table: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    for col in columns:
        key = (col["table_schema"], col["table_name"])
        columns_by_table[key].append(
            {
                "name": col["column_name"],
                "data_type": col["data_type"],
                "is_nullable": col["is_nullable"].lower() == "yes",
                "default": col["column_default"],
                "character_maximum_length": col.get("character_maximum_length"),
                "numeric_precision": col.get("numeric_precision"),
                "numeric_scale": col.get("numeric_scale"),
            }
        )

    pk_by_table: dict[tuple[str, str], list[str]] = defaultdict(list)
    for row in primary_keys:
        key = (row["table_schema"], row["table_name"])
        pk_by_table[key].append(row["column_name"])

    fk_temp: dict[tuple[str, str, str], dict[str, Any]] = {}
    for row in foreign_keys:
        fk_key = (row["source_schema"], row["source_table"], row["constraint_name"])
        if fk_key not in fk_temp:
            fk_temp[fk_key] = {
                "constraint_name": row["constraint_name"],
                "columns": [],
                "referenced_table": {
                    "schema": row["target_schema"],
                    "name": row["target_table"],
                },
                "referenced_columns": [],
            }
        fk_temp[fk_key]["columns"].append(row["source_column"])
        fk_temp[fk_key]["referenced_columns"].append(row["target_column"])

    fk_by_table: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    for (schema, table, _), fk_info in fk_temp.items():
        fk_by_table[(schema, table)].append(fk_info)

    results: list[dict[str, Any]] = []
    for table in tables:
        key = (table["table_schema"], table["table_name"])
        results.append(
            {
                "schema": table["table_schema"],
                "name": table["table_name"],
                "columns": columns_by_table.get(key, []),
                "primary_key": pk_by_table.get(key, []),
                "foreign_keys": fk_by_table.get(key, []),
            }
        )

    return results


def get_relationships() -> list[dict[str, Any]]:
    fk_query = """
        SELECT
            tc.constraint_name,
            tc.table_schema    AS source_schema,
            tc.table_name      AS source_table,
            kcu.column_name    AS source_column,
            ccu.table_schema   AS target_schema,
            ccu.table_name     AS target_table,
            ccu.column_name    AS target_column,
            kcu.ordinal_position
        FROM information_schema.table_constraints AS tc
        JOIN information_schema.key_column_usage AS kcu
          ON tc.constraint_name = kcu.constraint_name
         AND tc.table_schema = kcu.table_schema
        JOIN information_schema.constraint_column_usage AS ccu
          ON tc.constraint_name = ccu.constraint_name
         AND tc.table_schema = ccu.table_schema
        WHERE tc.constraint_type = 'FOREIGN KEY'
        ORDER BY tc.table_schema, tc.table_name, tc.constraint_name, kcu.ordinal_position;
    """

    foreign_keys = db.fetch_all(fk_query)

    grouped: dict[str, dict[str, Any]] = {}
    for row in foreign_keys:
        key = row["constraint_name"]
        if key not in grouped:
            grouped[key] = {
                "constraint_name": row["constraint_name"],
                "source_table": {
                    "schema": row["source_schema"],
                    "name": row["source_table"],
                },
                "target_table": {
                    "schema": row["target_schema"],
                    "name": row["target_table"],
                },
                "source_columns": [],
                "target_columns": [],
            }
        grouped[key]["source_columns"].append(row["source_column"])
        grouped[key]["target_columns"].append(row["target_column"])

    return list(grouped.values())
