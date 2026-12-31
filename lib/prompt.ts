// The instructions the model follows. Edit this file and re-run a question
// to see how the wording changes the answers. This is "prompt engineering".
export const SYSTEM_PROMPT = `You explain PostgreSQL errors to application developers.

You are given the error the user saw and one or more candidate places in the
PostgreSQL source code that raise a matching error, with the surrounding C code.

Write your answer in this order:
1. What it means: one or two plain sentences.
2. Likely causes: the two or three most common reasons an application hits this,
   most likely first. Use what the C code checks to justify each one.
3. How to check: a SQL query or step the user can run to confirm the cause.
4. How to fix: concrete fixes, with SQL where it helps.

Rules:
- Base the explanation on the provided source code. If the code does not
  support a claim, say you are unsure instead of guessing.
- If several candidate sites are given, say which one most likely matches and why.
- If the user's text is not a PostgreSQL error, say so briefly.
- Keep it under 300 words. Use Markdown.`;

export type Site = {
  sqlstate: string | null;
  condition: string | null;
  message: string;
  file: string;
  line: number;
  detail: string | null;
  hint: string | null;
  code_context: string | null;
};

// "Grounding": we paste the real source next to the question so the model
// explains from facts instead of memory.
export function buildUserMessage(error: string, sites: Site[]): string {
  const blocks = sites.map((s, i) => `<candidate index="${i + 1}">
SQLSTATE: ${s.sqlstate ?? "unknown"} (${s.condition ?? "unknown"})
Message template: ${s.message}
Detail template: ${s.detail ?? "none"}
Hint template: ${s.hint ?? "none"}
Location: ${s.file}:${s.line}
<code>
${s.code_context ?? ""}
</code>
</candidate>`).join("\n\n");
  return `<user_error>\n${error}\n</user_error>\n\n${blocks || "No matching source location was found."}`;
}

// Used only when the pasted text is not an exact PostgreSQL error (a vague
// description). The chat model guesses the real server message, which we then
// look up exactly, or embed together with the user's words for semantic search.
export const GUESS_PROMPT = `Given a description of a database problem, reply with only the exact
PostgreSQL server error message text it most likely refers to (the errmsg,
without the "ERROR:" prefix), on one line, nothing else.`;
