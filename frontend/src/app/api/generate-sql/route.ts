import { NextResponse } from "next/server";

type SchemaPayload = {
  tables: Array<{
    schema: string;
    name: string;
    columns: Array<{
      name: string;
      data_type: string;
      is_nullable: boolean;
    }>;
    primary_key: string[];
    foreign_keys: Array<{
      constraint_name: string;
      columns: string[];
      referenced_table: { schema: string; name: string };
      referenced_columns: string[];
    }>;
  }>;
  relationships?: unknown;
};

type GenerateSqlRequest = {
  question: string;
  schema: SchemaPayload;
  chatHistory?: Array<{ role: "user" | "assistant"; content: string }>;
};

const DEFAULT_MODEL = process.env.DEEPSEEK_MODEL ?? "deepseek-chat";
const DEEPSEEK_API_BASE = (process.env.DEEPSEEK_API_BASE ?? "https://api.deepseek.com/v1").replace(/\/$/, "");

function formatSchemaForPrompt(schema: SchemaPayload): string {
  const lines: string[] = [];
  for (const table of schema.tables ?? []) {
    lines.push(`TABLE ${table.schema}.${table.name}`);
    for (const column of table.columns ?? []) {
      const nullable = column.is_nullable ? "NULL" : "NOT NULL";
      lines.push(`  - ${column.name} ${column.data_type} ${nullable}`);
    }
    if (table.primary_key?.length) {
      lines.push(`  PK: ${table.primary_key.join(", ")}`);
    }
    if (table.foreign_keys?.length) {
      for (const fk of table.foreign_keys) {
        lines.push(
          `  FK ${fk.columns.join(", ")} -> ${fk.referenced_table.schema}.${fk.referenced_table.name}(${fk.referenced_columns.join(", ")})`
        );
      }
    }
    lines.push("");
  }
  return lines.join("\n");
}

function extractJson(content: string): { sql: string; explanation?: string } {
  const cleaned = content
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();

  try {
    const parsed = JSON.parse(cleaned);
    if (!parsed.sql || typeof parsed.sql !== "string") {
      throw new Error("回應中缺少 sql 欄位");
    }
    return { sql: parsed.sql, explanation: parsed.explanation };
  } catch {
    throw new Error(`無法解析模型回傳內容，請重試。原始內容: ${content}`);
  }
}

export async function POST(request: Request) {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "伺服端缺少 DeepSeek API Key 設定" },
      { status: 500 }
    );
  }

  const body = (await request.json()) as GenerateSqlRequest;

  if (!body.question || !body.schema) {
    return NextResponse.json(
      { error: "請提供 question 與 schema" },
      { status: 400 }
    );
  }

  const schemaPrompt = formatSchemaForPrompt(body.schema);

  const systemPrompt = `你是一位嚴謹的 PostgreSQL 專家，負責根據使用者需求撰寫 SQL。\n` +
    `請只根據以下資料庫結構產生查詢，避免猜測不存在的表格與欄位。\n` +
    `輸出格式必須為 JSON，結構如下：{"sql": "...", "explanation": "用中文簡要說明邏輯"}。` +
    `\n\n資料庫結構：\n${schemaPrompt}`;

  const messages = [
    { role: "system", content: systemPrompt },
    ...(body.chatHistory ?? []),
    { role: "user", content: body.question },
  ];

  try {
    const response = await fetch(`${DEEPSEEK_API_BASE}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: DEFAULT_MODEL,
        temperature: 0,
        messages,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      return NextResponse.json(
        { error: `DeepSeek API 請求失敗: ${response.status} ${errorText}` },
        { status: 502 }
      );
    }

    const result = await response.json();
    const content = result?.choices?.[0]?.message?.content;

    if (typeof content !== "string") {
      return NextResponse.json(
        { error: "無法從 DeepSeek 取得有效回應" },
        { status: 502 }
      );
    }

    const parsed = extractJson(content);

    return NextResponse.json(parsed);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "未知錯誤" },
      { status: 500 }
    );
  }
}
