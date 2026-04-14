import { Pool } from "pg";
import { DEFAULT_EVENT } from "./constants.js";

const connectionString = process.env.POSTGRES_URL || process.env.DATABASE_URL || "";
const ssl =
  process.env.POSTGRES_SSL === "disable" || process.env.NODE_ENV === "development"
    ? false
    : { rejectUnauthorized: false };

const pool = connectionString ? new Pool({ connectionString, ssl }) : null;
let schemaPromise = null;

function requirePool() {
  if (!pool) {
    throw new Error(
      "POSTGRES_URL is not configured. Add a Postgres database before running the app."
    );
  }

  return pool;
}

export async function ensureSchema() {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      const db = requirePool();

      await db.query(`
        CREATE TABLE IF NOT EXISTS event_config (
          id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
          name TEXT NOT NULL,
          description TEXT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS questions (
          id UUID PRIMARY KEY,
          text TEXT NOT NULL,
          author TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'asked', 'hidden')),
          pinned BOOLEAN NOT NULL DEFAULT FALSE
        );

        CREATE TABLE IF NOT EXISTS votes (
          question_id UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
          device_id TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (question_id, device_id)
        );
      `);

      await db.query(
        `
          INSERT INTO event_config (id, name, description)
          VALUES (1, $1, $2)
          ON CONFLICT (id) DO NOTHING
        `,
        [DEFAULT_EVENT.name, DEFAULT_EVENT.description]
      );
    })().catch((error) => {
      schemaPromise = null;
      throw error;
    });
  }

  await schemaPromise;
}

export async function query(text, params = []) {
  await ensureSchema();
  return requirePool().query(text, params);
}

export async function withTransaction(callback) {
  await ensureSchema();
  const client = await requirePool().connect();

  try {
    await client.query("BEGIN");
    const result = await callback(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
