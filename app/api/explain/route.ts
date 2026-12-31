import { SYSTEM_PROMPT, GUESS_PROMPT, buildUserMessage, type Site } from "@/lib/prompt";
import { db } from "@/lib/db";
import { embed, asQuery } from "@/lib/embed";

// Runs on the server (your Mac), not in the browser.
// Ollama runs a local model on your Mac and listens on port 11434.
const OLLAMA_URL = process.env.OLLAMA_URL ?? "http://localhost:11434";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL ?? "qwen2.5-coder:7b";

// One non-streaming chat call to the local model.
async function chat(system: string, user: string, options: object = {}): Promise<string> {
  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      stream: false,
      options,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return (await res.json()).message.content;
}

export async function POST(req: Request) {
  const { error } = (await req.json()) as { error?: string };
  const text = (error ?? "").trim().slice(0, 4000);
  if (!text) return Response.json({ message: "Paste an error first." }, { status: 400 });

  // 1. Exact match against the errmsg templates (no AI).
  let method: "exact" | "guess" | "semantic" = "exact";
  let sites: Site[];
  try {
    sites = (await db.query<Site>("select * from match_error($1)", [text])).rows;
  } catch (e) {
    return Response.json({ message: `Database error: ${(e as Error).message}` }, { status: 500 });
  }

  // 2. No exact hit: probably a description in the user's own words.
  //    a) Ask the model which real PostgreSQL message it most likely means.
  //    b) Look that guess up exactly; if that fails, embed the user's words plus
  //       the guess and find the nearest error sites by meaning.
  let guess: string | undefined;
  if (sites.length === 0) {
    method = "guess";
    try {
      guess = (await chat(GUESS_PROMPT, text, { temperature: 0, num_predict: 60 })).trim().split("\n")[0];
      sites = (await db.query<Site>("select * from match_error($1)", [guess])).rows;
      if (sites.length === 0) {
        method = "semantic";
        const [vector] = await embed([asQuery(`${text}\n${guess}`)]);
        sites = (await db.query<Site>("select * from search_errors($1::vector, 3)", [JSON.stringify(vector)])).rows;
      }
    } catch (e) {
      return Response.json({ message: `Semantic search failed: ${(e as Error).message}` }, { status: 500 });
    }
  }
  sites = sites.slice(0, 3);

  // 3. Ask the local model to explain, grounded in the source we found.
  let explanation: string;
  try {
    explanation = await chat(SYSTEM_PROMPT, buildUserMessage(text, sites));
  } catch (e) {
    return Response.json(
      { message: `Could not reach Ollama (${(e as Error).message}). Is the Ollama app running and the model pulled?` },
      { status: 502 },
    );
  }

  return Response.json({
    method,
    guess,
    explanation,
    sites: sites.map((s) => ({
      sqlstate: s.sqlstate,
      condition: s.condition,
      message: s.message,
      file: s.file,
      line: s.line,
      url: `https://github.com/postgres/postgres/blob/${process.env.PG_COMMIT ?? "master"}/${s.file}#L${s.line}`,
    })),
  });
}
