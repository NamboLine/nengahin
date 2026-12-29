import { GoogleGenAI } from "@google/genai";
import { config } from "dotenv";
import { eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { policyChunks } from "./schema";

// Muat .env.local terlebih dahulu SEBELUM dynamic import modul yang mengakses `@/db`
config({ path: ".env.local" });
config();

async function embedPolicies() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL belum diatur di .env.local");
  }

  const apiKey = process.env.LLM_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "LLM_API_KEY belum diatur di .env.local. Isi API key Gemini untuk mengisi vektor policy_chunks."
    );
  }

  const { embedPolicyDocument, getEmbeddingModelName } = await import(
    "../lib/agent/rag"
  );

  const forceAll = process.argv.includes("--force");
  const ai = new GoogleGenAI({ apiKey });
  const client = postgres(connectionString, { prepare: false });
  const db = drizzle(client, { schema });

  try {
    const targets = forceAll
      ? await db
          .select({
            id: policyChunks.id,
            clauseCode: policyChunks.clauseCode,
            title: policyChunks.title,
            content: policyChunks.content,
          })
          .from(policyChunks)
      : await db
          .select({
            id: policyChunks.id,
            clauseCode: policyChunks.clauseCode,
            title: policyChunks.title,
            content: policyChunks.content,
          })
          .from(policyChunks)
          .where(isNull(policyChunks.embedding));

    if (targets.length === 0) {
      console.log(
        "Seluruh baris policy_chunks sudah memiliki vektor embedding (gunakan --force untuk generate ulang)."
      );
      return;
    }

    console.log(
      `Mengisi embedding 768-dim (${getEmbeddingModelName()}) untuk ${targets.length} klausa kebijakan...`
    );

    const updated = [];
    for (const row of targets) {
      const vector = await embedPolicyDocument({
        title: row.title,
        content: row.content,
        client: ai,
      });

      await db
        .update(policyChunks)
        .set({ embedding: vector })
        .where(eq(policyChunks.id, row.id));

      updated.push({
        clauseCode: row.clauseCode,
        title: row.title,
        dimensions: vector.length,
      });
    }

    console.table(updated);
    console.log("Selesai menyimpan vektor embedding ke policy_chunks!");
  } finally {
    await client.end();
  }
}

embedPolicies()
  .then(() => {
    process.exit(0);
  })
  .catch((error) => {
    console.error("Gagal menjalankan embed-policies:", error);
    process.exit(1);
  });
