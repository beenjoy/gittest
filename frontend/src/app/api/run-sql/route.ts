import { NextResponse } from "next/server";

type RunSqlRequest = {
  sql: string;
  params?: unknown[];
};

const backendBase = (process.env.BACKEND_URL ?? process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:8000").replace(/\/$/, "");

export async function POST(request: Request) {
  const body = (await request.json()) as RunSqlRequest;

  if (!body.sql) {
    return NextResponse.json({ error: "缺少 SQL 語句" }, { status: 400 });
  }

  try {
    const response = await fetch(`${backendBase}/query`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sql: body.sql, params: body.params }),
    });

    const data = await response.json();
    if (!response.ok) {
      return NextResponse.json({ error: data?.detail ?? data?.error ?? "執行 SQL 失敗" }, { status: response.status });
    }

    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "未知錯誤" },
      { status: 500 }
    );
  }
}
