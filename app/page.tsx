"use client"; // this page runs in the browser, so it can react to typing and clicks

import { useState } from "react";

type Result = {
  method: "exact" | "guess" | "semantic";
  guess?: string;
  explanation: string;
  sites: { sqlstate: string; condition: string; message: string; file: string; line: number; url: string }[];
};

export default function Home() {
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [problem, setProblem] = useState("");
  const [loading, setLoading] = useState(false);

  async function explain() {
    setLoading(true);
    setProblem("");
    setResult(null);
    const res = await fetch("/api/explain", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error }),
    });
    const data = await res.json();
    if (res.ok) setResult(data);
    else setProblem(data.message ?? "Something went wrong.");
    setLoading(false);
  }

  return (
    <main style={{ maxWidth: 760, margin: "40px auto", padding: "0 16px", fontFamily: "system-ui, sans-serif" }}>
      <h1>Postgres error explainer</h1>
      <p>Paste a PostgreSQL error, or describe it in your own words.</p>
      <textarea
        value={error}
        onChange={(e) => setError(e.target.value)}
        rows={5}
        style={{ width: "100%", fontFamily: "monospace", fontSize: 14 }}
        placeholder='ERROR:  new row violates row-level security policy for table "tasks"'
      />
      <button onClick={explain} disabled={loading || !error.trim()} style={{ marginTop: 8, padding: "8px 16px" }}>
        {loading ? "Explaining…" : "Explain"}
      </button>

      {problem && <p style={{ color: "crimson" }}>{problem}</p>}

      {result && (
        <section style={{ marginTop: 24 }}>
          <p style={{ color: "#666" }}>
            Found by{" "}
            {{ exact: "exact template match", guess: "model's guess, then exact match", semantic: "semantic search (embeddings)" }[result.method]}
            {result.guess && <> · model guessed: <code>{result.guess}</code></>}
          </p>
          <ul>
            {result.sites.map((s) => (
              <li key={`${s.file}:${s.line}`}>
                <code>{s.sqlstate}</code> {s.condition} —{" "}
                <a href={s.url} target="_blank" rel="noreferrer">{s.file}:{s.line}</a>
              </li>
            ))}
          </ul>
          <div style={{ whiteSpace: "pre-wrap", lineHeight: 1.5, background: "rgba(127, 127, 127, 0.15)", padding: 16, borderRadius: 8 }}>
            {result.explanation}
          </div>
        </section>
      )}
    </main>
  );
}
