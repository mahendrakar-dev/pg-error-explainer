# PostgreSQL Error Explainer design

A developer pastes a database error or describes a symptom. The app finds the
places in PostgreSQL that could have produced it and uses the surrounding code
to explain what to check next. It can suggest SQL, but it never runs a suggested
fix. Its database holds a catalog of errors, separate from the developer's data.

## Architecture

```mermaid
flowchart TD
    CSV["PostgreSQL error catalog"] -->|Import once| DB[("PostgreSQL + pgvector")]
    Job["Indexing script"] -->|Read rows and save vectors| DB
    Job -->|Encode messages| Embed["Ollama embedding model"]
    Browser["Browser"] -->|POST /api/explain| API["Next.js server"]
    API -->|Look up patterns or vectors| DB
    API -->|Encode descriptions when needed| Embed
    API -->|Guess a message or explain code| Chat["Ollama chat model"]
    API -->|Explanation and source links| Browser
```

The two models can run in one Ollama service. The chat model reads and writes
text. The embedding model converts text into a list of numbers called a vector
so that PostgreSQL can find similar messages. The server builds the GitHub links
from the catalog. It can answer a request without fetching code from GitHub.

## Trace a request

Suppose the browser sends this request to [the API](../app/api/explain/route.ts).

```sh
curl -sS http://localhost:3000/api/explain \
  -H 'Content-Type: application/json' \
  -d '{"error":"ERROR: deadlock detected"}'
```

1. The server trims the input and takes up to 4,000 characters. The database
   strips the `ERROR:` prefix and matches `deadlock detected`.
2. The catalog returns SQLSTATE `40P01`, the condition `deadlock_detected`,
   and the code around line 1131 of `src/backend/storage/lmgr/deadlock.c`.
3. The server sends the original question and matching code to the chat model.
   The [prompt](../lib/prompt.ts) asks for the meaning, likely causes, checks,
   and fixes. For a deadlock, a useful check is whether two transactions lock
   the same rows in opposite orders.
4. The browser receives `method`, `explanation`, and up to three `sites`.
   Here `method` is `exact`. Each site includes the message, error code,
   condition, file, line, and GitHub URL.

The server tries each lookup in order and stops at the first match.

| Method | When it runs | What it does |
| --- | --- | --- |
| `exact` | Every request | Match the input against message patterns. A table name can vary while the pattern stays the same. |
| `guess` | No pattern matched | Ask the chat model for a likely server message, then match that text against the same patterns. |
| `semantic` | The guess also missed | Encode the input and guess together. Use pgvector to find the three closest messages by cosine distance. |

The last two paths also return the model's `guess`. Trying patterns first
avoids extra model calls for recognizable errors. A similar message can still
be unrelated because the vector search has no minimum similarity threshold.

## Build it in stages

Follow the [local setup commands](../README.md#run-locally) for the services
and data import. You can check each stage separately.

### 1. Build the catalog and test exact matching

[The schema](../db/schema.sql) stores one row per source location. Multiple
locations can raise the same message. Each row records the message pattern,
error code, optional details and hints, source revision, file, line, and C code.
The [CSV](../data/error_sites.csv) contains 6,730 locations and 4,106 distinct
message templates from revision `4e088f2`.

Run this in the catalog database before starting the models.

```sql
SELECT sqlstate, condition, file, line
FROM match_error('ERROR: deadlock detected');
```

Expect `40P01` and `deadlock.c` at line 1131. An empty result here points to
the catalog or matching logic.

### 2. Connect the API and the page

Use the [database connection pool](../lib/db.ts) to call `match_error` with a
query parameter. Pass the best matches to the chat model and return the
explanation and links together. Start with the exact example above, then
connect [the form](../app/page.tsx). Show the match method so readers can tell
when the model inferred the message.

### 3. Add support for descriptions

Add the guess step, then prepare the vector search. The [indexing script](../scripts/embed.mjs)
reads 64 rows at a time and saves one 768-number vector per row. The
[query helper](../lib/embed.ts) uses the same embedding model. A pgvector
HNSW index speeds up the search.

```sql
SELECT count(*) AS total, count(embedding) AS indexed FROM error_sites;
```

Both counts should be 6,730 after indexing. Try describing a deadlock without
using the word “deadlock”. The model may guess the message directly or the
server may need vector search. Check whether the returned sources fit the symptom.

### 4. Check failures and updates

- Blank input returns HTTP 400. A database lookup or fallback search failure
  returns 500. If the final explanation fails, the API returns 502.
- Keep `PG_COMMIT` aligned with the imported revision so links point to the
  correct lines. The repository includes the extracted catalog. To target a
  different PostgreSQL revision, prepare a new CSV with the same columns and
  rebuild the catalog.
- Changing the chat model leaves the vectors usable. After changing the embedding
  model, check the vector dimensions in the schema and run
  `node --env-file=.env.local scripts/embed.mjs --all` to rebuild every vector.
