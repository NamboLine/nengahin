import { GoogleGenAI } from "@google/genai";
import { asc, cosineDistance, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { policyChunks } from "@/db/schema";
import { withTimeout } from "./guardrails";
import type { DisputeCategory, ReturnPolicyChunk } from "./types";

export const POLICY_EMBEDDING_DIMENSIONS = 768;
const DEFAULT_EMBEDDING_MODEL = "gemini-embedding-001";
const EMBED_TIMEOUT_MS = 8_000;

let cachedEmbedClient: GoogleGenAI | null = null;

function getEmbedClient(): GoogleGenAI | null {
  const apiKey = process.env.LLM_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }
  if (!cachedEmbedClient) {
    cachedEmbedClient = new GoogleGenAI({ apiKey });
  }
  return cachedEmbedClient;
}

export function getEmbeddingModelName(): string {
  return process.env.EMBEDDING_MODEL?.trim() || DEFAULT_EMBEDDING_MODEL;
}

/**
 * Normalisasi L2 wajib untuk vektor Matryoshka (< 3072 dimensi) pada gemini-embedding-001
 * dan tetap idempotent untuk vektor unit-normalized dari gemini-embedding-2.
 */
export function normalizeL2(values: number[]): number[] {
  let normSq = 0;
  for (const v of values) {
    normSq += v * v;
  }
  const norm = Math.sqrt(normSq);
  if (!Number.isFinite(norm) || norm === 0) {
    return values;
  }
  return values.map((v) => v / norm);
}

export async function embedPolicyDocument(params: {
  title: string;
  content: string;
  client?: GoogleGenAI;
}): Promise<number[]> {
  const ai = params.client ?? getEmbedClient();
  if (!ai) {
    throw new Error("LLM_API_KEY belum diatur untuk membuat embedding kebijakan.");
  }

  const model = getEmbeddingModelName();
  const isEmbeddings2 = model.includes("gemini-embedding-2");

  const response = await withTimeout(
    ai.models.embedContent({
      model,
      contents: isEmbeddings2
        ? `title: ${params.title} | text: ${params.content}`
        : `${params.title}\n\n${params.content}`,
      config: isEmbeddings2
        ? { outputDimensionality: POLICY_EMBEDDING_DIMENSIONS }
        : {
            outputDimensionality: POLICY_EMBEDDING_DIMENSIONS,
            taskType: "RETRIEVAL_DOCUMENT",
            title: params.title,
          },
    }),
    EMBED_TIMEOUT_MS,
    `embedPolicyDocument(${model})`
  );

  const values = response.embeddings?.[0]?.values;
  if (!values || values.length !== POLICY_EMBEDDING_DIMENSIONS) {
    throw new Error(
      `Model ${model} tidak mengembalikan vektor ${POLICY_EMBEDDING_DIMENSIONS} dimensi yang valid.`
    );
  }

  return normalizeL2(values);
}

export async function embedPolicyQuery(query: string): Promise<number[] | null> {
  const ai = getEmbedClient();
  if (!ai) {
    return null;
  }

  const model = getEmbeddingModelName();
  const isEmbeddings2 = model.includes("gemini-embedding-2");

  const response = await withTimeout(
    ai.models.embedContent({
      model,
      contents: isEmbeddings2
        ? `task: search result | query: ${query}`
        : query,
      config: isEmbeddings2
        ? { outputDimensionality: POLICY_EMBEDDING_DIMENSIONS }
        : {
            outputDimensionality: POLICY_EMBEDDING_DIMENSIONS,
            taskType: "RETRIEVAL_QUERY",
          },
    }),
    EMBED_TIMEOUT_MS,
    `embedPolicyQuery(${model})`
  );

  const values = response.embeddings?.[0]?.values;
  if (!values || values.length !== POLICY_EMBEDDING_DIMENSIONS) {
    return null;
  }

  return normalizeL2(values);
}

/**
 * Pencarian kebijakan retur berbasis Hybrid RAG di PostgreSQL:
 * 1. Jalur utama: pencarian vektor semantik native `pgvector` (`cosineDistance`)
 *    dengan sedikit boost pada kecocokan kategori sengketa.
 * 2. Jalur fallback: pencocokan kata kunci + kategori langsung dari tabel `policy_chunks`
 *    apabila vektor belum digenerate atau API embedding sedang terkena rate limit.
 */
export async function searchPoliciesFromDb(
  query: string,
  category?: DisputeCategory,
  topK = 3
): Promise<ReturnPolicyChunk[]> {
  // Cek apakah sudah ada baris policy_chunks yang memiliki embedding
  if (process.env.LLM_API_KEY?.trim()) {
    try {
      const [embeddedCheck] = await db
        .select({ id: policyChunks.id })
        .from(policyChunks)
        .where(isNotNull(policyChunks.embedding))
        .limit(1);

      if (embeddedCheck) {
        const queryVector = await embedPolicyQuery(query);
        if (queryVector) {
          const distanceExpr = cosineDistance(
            policyChunks.embedding,
            queryVector
          );
          const similarityExpr = sql<number>`1 - (${distanceExpr})`;

          const vectorRows = await db
            .select({
              id: policyChunks.id,
              clauseCode: policyChunks.clauseCode,
              title: policyChunks.title,
              content: policyChunks.content,
              category: policyChunks.category,
              policyVersion: policyChunks.policyVersion,
              similarity: similarityExpr,
            })
            .from(policyChunks)
            .where(isNotNull(policyChunks.embedding))
            .orderBy(asc(distanceExpr))
            .limit(Math.max(topK * 2, 5));

          if (vectorRows.length > 0) {
            return vectorRows
              .map((row) => {
                const baseSim = Number(row.similarity) || 0;
                const categoryBoost =
                  category && row.category === category ? 0.08 : 0;
                return {
                  id: row.id,
                  clauseCode: row.clauseCode,
                  title: row.title,
                  content: row.content,
                  category: row.category,
                  policyVersion: row.policyVersion,
                  relevanceScore: Number((baseSim + categoryBoost).toFixed(4)),
                };
              })
              .sort((a, b) => (b.relevanceScore ?? 0) - (a.relevanceScore ?? 0))
              .slice(0, topK);
          }
        }
      }
    } catch (error) {
      console.warn(
        "[RAG] Pencarian vektor gagal, beralih ke fallback keyword PostgreSQL:",
        error instanceof Error ? error.message : String(error)
      );
    }
  }

  // Fallback deterministik berbasis tabel PostgreSQL `policy_chunks`
  const rows = await db
    .select({
      id: policyChunks.id,
      clauseCode: policyChunks.clauseCode,
      title: policyChunks.title,
      content: policyChunks.content,
      category: policyChunks.category,
      policyVersion: policyChunks.policyVersion,
    })
    .from(policyChunks);

  const keywords = query
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length > 2);

  return rows
    .map((policy) => {
      const haystack = `${policy.title} ${policy.content}`.toLowerCase();
      let score = 0;

      if (category && policy.category === category) {
        score += 3;
      }
      for (const word of keywords) {
        if (haystack.includes(word)) {
          score += 1;
        }
      }

      return {
        ...policy,
        relevanceScore: score,
      };
    })
    .sort((a, b) => (b.relevanceScore ?? 0) - (a.relevanceScore ?? 0))
    .slice(0, topK);
}
