// Embeds every error_sites row that has no embedding yet, using Ollama locally.
// Run:  node --env-file=.env.local scripts/embed.mjs        (add --all to redo every row)
import pg from "pg";

const OLLAMA_URL = process.env.OLLAMA_URL ?? "http://localhost:11434";
const MODEL = process.env.OLLAMA_EMBED_MODEL ?? "nomic-embed-text";
const BATCH = 64;

// What gets embedded for each row. nomic-embed-text wants the "search_document: " prefix.
const toDocument = (r) =>
  "search_document: " +
  [
    `${r.level ?? "ERROR"}: ${r.message}`,
    r.detail && `DETAIL: ${r.detail}`,
    r.hint && `HINT: ${r.hint}`,
    `SQLSTATE ${r.sqlstate ?? "unknown"} (${r.condition ?? "unknown"})`,
    `raised in ${r.file}`,
  ].filter(Boolean).join("\n");

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
if (process.argv.includes("--all")) await db.query("update error_sites set embedding = null");

const { rows: [{ n }] } = await db.query("select count(*)::int as n from error_sites where embedding is null");
console.log(`${n} rows to embed with ${MODEL}`);
let done = 0;
const started = Date.now();

while (true) {
  const { rows } = await db.query(
    `select id, level, message, detail, hint, sqlstate, condition, file
       from error_sites where embedding is null order by id limit $1`, [BATCH]);
  if (rows.length === 0) break;

  const res = await fetch(`${OLLAMA_URL}/api/embed`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: MODEL, input: rows.map(toDocument) }),
  });
  if (!res.ok) throw new Error(`Ollama ${res.status}: ${await res.text()}`);
  const { embeddings } = await res.json();

  // One UPDATE per batch: unnest the ids and vectors side by side.
  await db.query(
    `update error_sites s set embedding = v.e::vector
       from unnest($1::bigint[], $2::text[]) as v(id, e) where s.id = v.id`,
    [rows.map((r) => r.id), embeddings.map((e) => JSON.stringify(e))]);

  done += rows.length;
  process.stdout.write(`\r${done}/${n}  (${((Date.now() - started) / 1000).toFixed(0)}s)`);
}
console.log("\nDone.");
await db.end();
