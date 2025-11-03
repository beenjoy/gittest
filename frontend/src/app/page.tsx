"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import styles from "./page.module.css";

type TableColumn = {
  name: string;
  data_type: string;
  is_nullable: boolean;
};

type ForeignKey = {
  constraint_name: string;
  columns: string[];
  referenced_table: { schema: string; name: string };
  referenced_columns: string[];
};

type TableInfo = {
  schema: string;
  name: string;
  columns: TableColumn[];
  primary_key: string[];
  foreign_keys: ForeignKey[];
};

type Relationship = {
  constraint_name: string;
  source_table: { schema: string; name: string };
  target_table: { schema: string; name: string };
  source_columns: string[];
  target_columns: string[];
};

type SchemaData = {
  tables: TableInfo[];
  relationships: Relationship[];
};

type QueryResult = {
  rows: Record<string, unknown>[];
  rowcount: number;
};

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sql?: string;
  explanation?: string;
  result?: QueryResult;
  error?: string;
};

const backendBase = (process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:8000").replace(/\/$/, "");

const createId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `msg-${Date.now()}-${Math.random().toString(16).slice(2)}`;

function createChatHistory(messages: Message[]) {
  return messages.map((msg) => ({
    role: msg.role,
    content:
      msg.role === "assistant" && msg.sql
        ? `${msg.content}\nSQL: ${msg.sql}`
        : msg.content,
  }));
}

function getResultColumns(result?: QueryResult) {
  if (!result || !result.rows?.length) {
    return [];
  }
  const cols = new Set<string>();
  for (const row of result.rows) {
    Object.keys(row ?? {}).forEach((key) => cols.add(key));
  }
  return Array.from(cols);
}

export default function Home() {
  const [schema, setSchema] = useState<SchemaData | null>(null);
  const [schemaError, setSchemaError] = useState<string | null>(null);
  const [isLoadingSchema, setIsLoadingSchema] = useState<boolean>(true);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [showSchema, setShowSchema] = useState(false);

  const loadSchema = useCallback(async () => {
    setIsLoadingSchema(true);
    setSchemaError(null);

    try {
      const [tablesRes, relationshipsRes] = await Promise.all([
        fetch(`${backendBase}/schema/tables`, { cache: "no-store" }),
        fetch(`${backendBase}/schema/relationships`, { cache: "no-store" }),
      ]);

      if (!tablesRes.ok) {
        throw new Error(`讀取表資訊失敗：${tablesRes.status}`);
      }
      if (!relationshipsRes.ok) {
        throw new Error(`讀取關聯資訊失敗：${relationshipsRes.status}`);
      }

      const tablesData = await tablesRes.json();
      const relationshipsData = await relationshipsRes.json();

      setSchema({
        tables: tablesData.tables ?? [],
        relationships: relationshipsData.relationships ?? [],
      });
    } catch (error) {
      setSchemaError(error instanceof Error ? error.message : "載入資料庫結構時發生未知錯誤");
    } finally {
      setIsLoadingSchema(false);
    }
  }, []);

  useEffect(() => {
    loadSchema();
  }, [loadSchema]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const question = input.trim();
    if (!question || !schema) {
      return;
    }

    const userMessage: Message = {
      id: createId(),
      role: "user",
      content: question,
    };

    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    setIsGenerating(true);

    const chatHistory = createChatHistory([...messages, userMessage]);

    try {
      const genResponse = await fetch("/api/generate-sql", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, schema, chatHistory }),
      });

      if (!genResponse.ok) {
        const errorData = await genResponse.json().catch(() => ({}));
        const assistantError: Message = {
          id: createId(),
          role: "assistant",
          content: "無法生成 SQL，請稍後再試。",
          error: errorData.error ?? `生成 SQL 時發生錯誤 (${genResponse.status})`,
        };
        setMessages((prev) => [...prev, assistantError]);
        return;
      }

      const { sql, explanation } = await genResponse.json();
      const assistantId = createId();
      const assistantMessage: Message = {
        id: assistantId,
        role: "assistant",
        content: explanation ?? "已生成 SQL，如下所示。",
        sql,
        explanation,
      };

      setMessages((prev) => [...prev, assistantMessage]);

      const runResponse = await fetch("/api/run-sql", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sql }),
      });

      const runData = await runResponse.json().catch(() => ({}));

      if (!runResponse.ok) {
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === assistantId
              ? {
                  ...msg,
                  error: runData.error ?? `後端執行 SQL 失敗 (${runResponse.status})`,
                }
              : msg
          )
        );
        return;
      }

      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === assistantId
            ? {
                ...msg,
                result: {
                  rows: runData.rows ?? [],
                  rowcount: runData.rowcount ?? 0,
                },
              }
            : msg
        )
      );
    } catch (error) {
      const assistantError: Message = {
        id: createId(),
        role: "assistant",
        content: "處理請求時發生例外。",
        error: error instanceof Error ? error.message : "未知錯誤",
      };
      setMessages((prev) => [...prev, assistantError]);
    } finally {
      setIsGenerating(false);
    }
  };

  const schemaSummary = useMemo(() => {
    if (!schema) return null;
    return `共 ${schema.tables.length} 張資料表，${schema.relationships.length} 條主外鍵關聯。`;
  }, [schema]);

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <div>
          <h1>智慧 SQL 助手</h1>
          <p className={styles.subtitle}>
            依據資料庫結構自動產生 SQL 並回傳查詢結果。
          </p>
          {isLoadingSchema && <p className={styles.infoText}>正在讀取資料庫結構...</p>}
          {schemaError && (
            <p className={styles.errorText}>
              {schemaError}
              <button className={styles.retryButton} onClick={loadSchema}>
                重新嘗試
              </button>
            </p>
          )}
          {schema && !schemaError && !isLoadingSchema && (
            <p className={styles.infoText}>{schemaSummary}</p>
          )}
        </div>
        <button
          type="button"
          className={styles.toggleSchema}
          onClick={() => setShowSchema((prev) => !prev)}
          disabled={isLoadingSchema || !schema}
        >
          {showSchema ? "隱藏資料庫結構" : "查看資料庫結構"}
        </button>
      </header>

      {showSchema && schema && (
        <section className={styles.schemaPanel}>
          {schema.tables.map((table) => (
            <details key={`${table.schema}.${table.name}`} className={styles.tableCard}>
              <summary>
                <span className={styles.tableName}>{table.schema}.{table.name}</span>
                <span className={styles.tableMeta}>
                  欄位 {table.columns.length}
                  {table.primary_key.length > 0 && ` · PK: ${table.primary_key.join(", ")}`}
                </span>
              </summary>
              <ul className={styles.columnList}>
                {table.columns.map((column) => (
                  <li key={column.name}>
                    <span className={styles.columnName}>{column.name}</span>
                    <span className={styles.columnType}>{column.data_type}</span>
                    <span className={styles.columnNullable}>{column.is_nullable ? "可為空" : "不可空"}</span>
                  </li>
                ))}
              </ul>
              {table.foreign_keys.length > 0 && (
                <div className={styles.foreignKeys}>
                  <strong>外鍵：</strong>
                  <ul>
                    {table.foreign_keys.map((fk) => (
                      <li key={fk.constraint_name}>
                        {fk.columns.join(", ")} → {fk.referenced_table.schema}.{fk.referenced_table.name} ({fk.referenced_columns.join(", ")})
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </details>
          ))}
        </section>
      )}

      <main className={styles.chatArea}>
        <div className={styles.messages}>
          {messages.length === 0 && (
            <div className={styles.placeholder}>輸入查詢問題，例如：「找出租借次數最多的前 5 位顧客」。</div>
          )}
          {messages.map((message) => {
            const columns = getResultColumns(message.result);
            return (
              <div
                key={message.id}
                className={`${styles.message} ${message.role === "user" ? styles.userMessage : styles.assistantMessage}`}
              >
                <div className={styles.messageRole}>{message.role === "user" ? "使用者" : "助手"}</div>
                <div className={styles.messageBody}>
                  <p>{message.content}</p>
                  {message.sql && (
                    <pre className={styles.sqlBlock}>
                      <code>{message.sql}</code>
                    </pre>
                  )}
                  {message.error && <p className={styles.errorText}>{message.error}</p>}
                  {message.result && (
                    <div className={styles.resultWrapper}>
                      <p className={styles.resultMeta}>共 {message.result.rowcount} 筆資料</p>
                      <div className={styles.resultTableWrapper}>
                        <table>
                          <thead>
                            <tr>
                              {columns.map((col) => (
                                <th key={col}>{col}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {message.result.rows.map((row, index) => (
                              <tr key={index}>
                                {columns.map((col) => (
                                  <td key={col}>{String(row?.[col] ?? "")}</td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <form className={styles.inputArea} onSubmit={handleSubmit}>
          <textarea
            className={styles.textarea}
            placeholder={schema ? "描述想要的查詢..." : "等待載入資料庫結構..."}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            disabled={isGenerating || !schema}
            rows={3}
          />
          <button type="submit" className={styles.submitButton} disabled={isGenerating || !schema || !input.trim()}>
            {isGenerating ? "生成中..." : "送出"}
          </button>
        </form>
      </main>
    </div>
  );
}
