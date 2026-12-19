import "server-only";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "./schema";

function connect() {
  const url = process.env.TURSO_DATABASE_URL;
  const authToken = process.env.TURSO_AUTH_TOKEN;

  if (!url) {
    throw new Error("TURSO_DATABASE_URL is not set. See .env.example.");
  }
  if (!url.startsWith("file:") && !authToken) {
    throw new Error("TURSO_AUTH_TOKEN is required for a remote Turso database.");
  }

  return drizzle(createClient({ url, authToken }), { schema });
}

let db: ReturnType<typeof connect> | undefined;

// Connects on first use, so builds do not need database credentials.
export function getDb() {
  return (db ??= connect());
}
