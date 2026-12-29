import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { hashPassword } from "../lib/password";
import * as schema from "./schema";
import { users } from "./schema";
import { seedCases } from "./seed/cases";
import { seedCommerce } from "./seed/commerce";
import {
  buildDemoEvidenceAssets,
  uploadDemoEvidenceAssets,
} from "./seed/evidence-images";
import { seedPolicies } from "./seed/policies";

config({ path: ".env.local" });
config();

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
  const connectionString =
    process.env.DIRECT_URL ?? process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DIRECT_URL / DATABASE_URL belum diatur di .env.local");
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const evidenceBucket = process.env.SUPABASE_STORAGE_BUCKET ?? "evidence";

  if (!supabaseUrl || !supabaseServiceKey) {
    throw new Error(
      "SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY belum diatur di .env.local"
    );
  }

  const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
    auth: { persistSession: false },
  });

  const client = postgres(connectionString, {
    prepare: false,
    max: 1,
    connect_timeout: 15,
  });
  const db = drizzle(client, { schema });

  try {
    const seededUsers = [];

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

      seededUsers.push(row);
    }

    console.log("Berhasil seed 3 akun demo (users):");
    console.table(seededUsers);

    const buyer = seededUsers.find((u) => u.role === "BUYER");
    const seller = seededUsers.find((u) => u.role === "SELLER");

    if (!buyer || !seller) {
      throw new Error("Akun demo BUYER atau SELLER tidak ditemukan setelah seed.");
    }

    await seedPolicies(db);

    // Generate & upload 8 foto PNG bukti asli ke bucket Supabase Storage `evidence`
    const assets = buildDemoEvidenceAssets();
    if (!process.argv.includes("--skip-upload")) {
      await uploadDemoEvidenceAssets(supabaseAdmin, evidenceBucket, assets);
    }

    const commerce = await seedCommerce(db, {
      buyerId: buyer.id,
      sellerId: seller.id,
    });
    await seedCases(db, {
      buyerId: buyer.id,
      sellerId: seller.id,
      commerce,
      assets,
    });

    console.log(
      "\nSeluruh data demo Nengahin (5 pesanan, 3 kasus reset bersih, & 8 foto PNG di Storage) berhasil di-seed!"
    );
  } finally {
    await client.end();
  }
}

seed().catch((error) => {
  console.error("Gagal menjalankan seed:", error);
  process.exit(1);
});
