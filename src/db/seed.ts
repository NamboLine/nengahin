import { config } from "dotenv";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { hashPassword } from "../lib/password";
import * as schema from "./schema";
import { users } from "./schema";

config({ path: ".env.local" });

const DEMO_PASSWORD = "demo1234";

const DEMO_USERS = [
  {
    email: "moderator@nengahin.demo",
    name: "Moderator Demo",
    role: "MODERATOR" as const,
    storeName: null,
  },
  {
    email: "buyer@nengahin.demo",
    name: "Pembeli Demo",
    role: "BUYER" as const,
    storeName: null,
  },
  {
    email: "seller@nengahin.demo",
    name: "Penjual Demo",
    role: "SELLER" as const,
    storeName: "Toko Demo Nengahin",
  },
];

async function seed() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL belum diatur di .env.local");
  }

  // WAJIB prepare: false karena pakai Supabase Transaction Pooler (port 6543)
  const client = postgres(connectionString, { prepare: false });
  const db = drizzle(client, { schema });

  try {
    const seeded = [];

    for (const user of DEMO_USERS) {
      const passwordHash = hashPassword(DEMO_PASSWORD);
      const [row] = await db
        .insert(users)
        .values({
          email: user.email,
          name: user.name,
          role: user.role,
          storeName: user.storeName,
          passwordHash,
        })
        .onConflictDoUpdate({
          target: users.email,
          set: {
            name: user.name,
            role: user.role,
            storeName: user.storeName,
            passwordHash,
          },
        })
        .returning({
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
          storeName: users.storeName,
        });

      seeded.push(row);
    }

    console.log("Berhasil seed 3 akun demo:");
    console.table(seeded);
  } finally {
    await client.end();
  }
}

seed().catch((error) => {
  console.error("Gagal menjalankan seed:", error);
  process.exit(1);
});
