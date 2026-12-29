import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL belum diatur di .env.local");
}

// Singleton supaya hot-reload saat next dev tidak membuat koneksi menumpuk
const globalForDb = globalThis as unknown as {
  pgClient?: ReturnType<typeof postgres>;
};

// WAJIB prepare: false karena pakai Supabase Transaction Pooler (port 6543)
const client =
  globalForDb.pgClient ??
  postgres(connectionString, {
    prepare: false,
    max: 10,
    idle_timeout: 20,
    max_lifetime: 300,
    connect_timeout: 15,
  });

if (process.env.NODE_ENV !== "production") {
  globalForDb.pgClient = client;
}

export const db = drizzle(client, { schema });