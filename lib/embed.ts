// Turns text into a vector with a local Ollama embedding model.
// Rows and questions MUST use the same model, or distances mean nothing.
const OLLAMA_URL = process.env.OLLAMA_URL ?? "http://localhost:11434";
export const EMBED_MODEL = process.env.OLLAMA_EMBED_MODEL ?? "nomic-embed-text";

export async function embed(texts: string[]): Promise<number[][]> {
  const res = await fetch(`${OLLAMA_URL}/api/embed`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: EMBED_MODEL, input: texts }),
  });
  if (!res.ok) throw new Error(`Ollama embed ${res.status}: ${await res.text()}`);
  return (await res.json()).embeddings;
}

// nomic-embed-text expects these task prefixes.
export const asQuery = (t: string) => `search_query: ${t}`;
