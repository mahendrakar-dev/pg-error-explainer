import { Pool } from "pg";

// One shared connection pool to your Postgres (any Postgres 13+ with pgvector).
export const db = new Pool({ connectionString: process.env.DATABASE_URL });
