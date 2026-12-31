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

## Common PostgreSQL errors

These screenshots show the first part of each explanation. Copy a message
into the app to see likely causes, checks, and suggested fixes.

### Duplicate key (`23505`)

```text
ERROR: duplicate key value violates unique constraint "users_email_key"
```

![The app matches 23505 to nbtinsert.c and explains that another user already has this email address.](docs/screenshots/duplicate-key.png)

<details>
<summary><strong>Missing table (42P01)</strong></summary>

```text
ERROR: relation "orders" does not exist
```

![The app shows three source locations for 42P01 and explains that PostgreSQL cannot find the orders table or view.](docs/screenshots/missing-table.png)

</details>

<details>
<summary><strong>Required column received NULL (23502)</strong></summary>

```text
ERROR: null value in column "email" of relation "users" violates not-null constraint
```

![The app matches 23502 to execMain.c and explains that the users table requires an email address.](docs/screenshots/not-null.png)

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
