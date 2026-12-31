# PostgreSQL Error Explainer

Paste a PostgreSQL error or describe what went wrong. The app explains what the
error means, suggests likely causes, and gives you steps to check and fix it.
Each match links to the code in PostgreSQL that raises the error.

For example, try `ERROR: deadlock detected`. The app finds error code `40P01`
and links to [the deadlock report in PostgreSQL](https://github.com/postgres/postgres/blob/4e088f2/src/backend/storage/lmgr/deadlock.c#L1131).
You can also describe the problem in your own words, such as “Two transactions
are waiting for each other and one gets cancelled.”

The app can run entirely on your computer. It uses a separate database of
PostgreSQL error messages and a local AI model through [Ollama](https://ollama.com).
You can use it without giving it access to the database that raised the error.

## PostgreSQL security and server errors

Copy any message into the app to try it. Each screenshot shows the matching
PostgreSQL source and the start of the explanation.

### Row-level security blocks a write (`42501`)

```text
ERROR: new row violates row-level security policy for table "tasks"
```

A user can have permission to insert into `tasks` and still fail the
[row-level policy check](https://www.postgresql.org/docs/current/sql-createpolicy.html).
Check which policies apply to the current role and whether the proposed row
satisfies their `WITH CHECK` conditions.

![The app traces the rejected row to the security check in execMain.c.](docs/screenshots/row-level-security.png)

<details>
<summary><strong>Database shutdown blocks a new connection (57P03)</strong></summary>

```text
FATAL: the database system is shutting down
```

[PostgreSQL rejects the connection](https://github.com/postgres/postgres/blob/4e088f2/src/backend/tcop/backend_startup.c#L345)
because shutdown is underway. Check the server log at the time of the failed
connection to see what triggered the shutdown.

![The app matches the shutdown message to cannot_connect_now in backend_startup.c.](docs/screenshots/shutdown.png)

</details>

<details>
<summary><strong>No shared buffer available for reuse (53000)</strong></summary>

```text
ERROR: could not find an unpinned shared buffer
```

A pin keeps a buffer in use. [The buffer manager](https://github.com/postgres/postgres/blob/4e088f2/src/backend/storage/buffer/freelist.c#L274)
found every buffer pinned when it checked. This message alone cannot tell
you whether increasing `shared_buffers` would help.

![The app traces the failed search for an unpinned shared buffer to freelist.c.](docs/screenshots/shared-buffers.png)

</details>

<details>
<summary><strong>Background worker slots exhausted (53400)</strong></summary>

```text
ERROR: out of background worker slots
```

The same message appears in two places in this PostgreSQL revision.
[REPACK](https://github.com/postgres/postgres/blob/4e088f2/src/backend/commands/repack.c#L3934)
raises an error, while the [logical replication launcher](https://github.com/postgres/postgres/blob/4e088f2/src/backend/replication/logical/launcher.c#L565)
logs a warning. Both point to `max_worker_processes` as the limit to check.

![The app lists both repack.c and launcher.c for the background worker limit.](docs/screenshots/background-workers.png)

</details>

## How it works

1. The Next.js server checks your text against patterns from PostgreSQL source code.
2. If nothing matches, it asks the model for the likely error message and tries again.
   If that fails, it uses pgvector to find messages with similar meanings.
3. The server gives the model up to three matching code excerpts to explain the
   problem. The page shows the explanation, how the match was found, and source links.

See the **[high-level design and build guide](docs/design.md)** for the architecture
diagram, an example request, and a step-by-step way to build and test each part.

## Run locally

You need Node.js 20.9 or later, npm, PostgreSQL 13 or later with
[pgvector](https://github.com/pgvector/pgvector), and Ollama.

### 1. Start the services

On macOS with Homebrew, install and start PostgreSQL and Ollama.

```sh
brew install postgresql@18 pgvector ollama
brew services start postgresql@18
brew services start ollama
```

Download the two models. The first writes explanations and the second helps
search for errors by meaning.

```sh
ollama pull qwen2.5-coder:7b
ollama pull nomic-embed-text
```

For a smaller chat model, pull `qwen2.5-coder:3b` and set `OLLAMA_MODEL` to that
name in `.env.local`.

### 2. Install the app

```sh
git clone https://github.com/mahendrakar-dev/pg-error-explainer.git
cd pg-error-explainer
npm ci
cp .env.example .env.local
```

The example settings use a local database named `pg_error_explainer` and Ollama
on port `11434`. Keep credentials in `.env.local`.

### 3. Load the error catalog

Run these commands from the project folder. Import the CSV once into an empty
table. Repeating the import adds duplicate rows.

```sh
createdb pg_error_explainer
psql -d pg_error_explainer -v ON_ERROR_STOP=1 -f db/schema.sql
psql -d pg_error_explainer -c "\copy error_sites (pg_commit,file,line,level,sqlstate,condition,message,pattern,detail,hint,code_context) from 'data/error_sites.csv' csv header"
node --env-file=.env.local scripts/embed.mjs
```

The last command creates a search vector for each row. You can rerun it to
resume an interrupted job. To use an existing hosted database with pgvector,
skip `createdb`, set `DATABASE_URL` in `.env.local`, and use that same connection
string with both `psql` commands in place of `pg_error_explainer`.

### 4. Try an error

```sh
npm run dev
```

Open [localhost:3000](http://localhost:3000), paste `ERROR: deadlock detected`,
and click **Explain**. Look for an exact match with code `40P01`.

## Limits

- The catalog comes from one PostgreSQL revision. Other versions may report the
  same error on different lines.
- Search by meaning can return a weak match for unrelated text. Check the
  source links and confirm the cause before using a suggested fix.

## License

The application uses the [MIT License](LICENSE). The error catalog and its
PostgreSQL source excerpts are covered by the [PostgreSQL License](data/LICENSE).
