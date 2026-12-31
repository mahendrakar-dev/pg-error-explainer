-- Postgres error explainer: schema for any PostgreSQL 13+ with pgvector.
-- Run:  psql "$DATABASE_URL" -f db/schema.sql

create extension if not exists vector;

-- One row per ereport/errmsg call site in the PostgreSQL source tree.
create table if not exists error_sites (
  id           bigint generated always as identity primary key,
  pg_commit    text not null,            -- postgres/postgres commit the row was extracted from
  file         text not null,            -- e.g. src/backend/catalog/aclchk.c
  line         integer not null,
  level        text,                     -- ERROR, FATAL, PANIC, WARNING
  sqlstate     text,                     -- e.g. 42501
  condition    text,                     -- e.g. insufficient_privilege
  message      text not null,            -- errmsg template, e.g. permission denied for table %s
  pattern      text,                     -- anchored regex built from the template
  detail       text,                     -- errdetail template, if any
  hint         text,                     -- errhint template, if any
  code_context text,                     -- surrounding C source lines
  embedding    vector(768)               -- nomic-embed-text vector, filled by scripts/embed.mjs
);

create index if not exists error_sites_sqlstate_idx on error_sites (sqlstate);
create index if not exists error_sites_embedding_idx
  on error_sites using hnsw (embedding vector_cosine_ops);

-- Exact lookup: strip client/psql prefixes and the severity label from each
-- line of the pasted text, then test it against every message template.
create or replace function match_error(err text)
returns table (
  sqlstate text, condition text, message text, file text, line integer,
  detail text, hint text, code_context text, similarity double precision
)
language sql stable
as $$
  with lines as (
    select distinct
      btrim(regexp_replace(
        l,
        '^(psql:[^:]*:[0-9]+: )?((error|fatal|panic|warning|notice|log|info|debug[0-9]?):\s+)?([0-9A-Z]{5}:\s+)?',
        '', 'i')) as msg
    from regexp_split_to_table(err, '\r?\n') as l
  )
  select s.sqlstate, s.condition, s.message, s.file, s.line,
         s.detail, s.hint, s.code_context, null::double precision
  from error_sites s
  join lines on lines.msg <> '' and lines.msg ~ s.pattern
  order by length(s.pattern) desc, s.file, s.line
  limit 10
$$;

-- Semantic lookup: nearest call sites to a query embedding (cosine distance).
create or replace function search_errors(q vector(768), k integer default 3)
returns table (
  sqlstate text, condition text, message text, file text, line integer,
  detail text, hint text, code_context text, similarity double precision
)
language sql stable
as $$
  select s.sqlstate, s.condition, s.message, s.file, s.line,
         s.detail, s.hint, s.code_context, 1 - (s.embedding <=> q)
  from error_sites s
  where s.embedding is not null
  order by s.embedding <=> q
  limit k
$$;
