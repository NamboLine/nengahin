import {
  GoogleGenAI,
  FunctionCallingConfigMode,
  type Content,
  type FunctionCall,
  type FunctionDeclaration,
  type Part,
} from "@google/genai";
import { z } from "zod";
import {
  AgentGuardrailError,
  getAgentConfig,
  withTimeout,
} from "./guardrails";

/**
 * Wrapper Gemini API untuk AI Agent Nengahin.
 *
 * Fitur utama:
 * - Lazy initialization (aman saat build / CI tanpa LLM_API_KEY)
 * - Mendukung input teks dan multimodal/vision (gambar bukti sengketa)
 * - Fallback otomatis ke LLM_FALLBACK_MODEL saat terkena rate limit (429) atau 503
 * - Structured output tervalidasi Zod agar respons LLM tidak melenceng
 */

export interface InlineMediaPart {
  mimeType: string;
  /** Konten berkas dalam format base64 (tanpa prefix data:...;base64,). */
  dataBase64: string;
}

export interface GenerateOptions {
  systemInstruction?: string;
  prompt: string;
  media?: InlineMediaPart[];
  temperature?: number;
  timeoutMs?: number;
}

export interface GenerateResult<T> {
  data: T;
  modelUsed: string;
  usedFallback: boolean;
  durationMs: number;
}

let cachedClient: GoogleGenAI | null = null;

function getGenAIClient(): GoogleGenAI {
  if (cachedClient) {
    return cachedClient;
  }

  const apiKey = process.env.LLM_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "LLM_API_KEY belum diatur di .env.local (khusus server-side, jangan pakai NEXT_PUBLIC_)."
    );
  }

  cachedClient = new GoogleGenAI({ apiKey });
  return cachedClient;
}

/**
 * Mendeteksi error yang layak memicu fallback ke model cadangan
 * (rate limit 429 / RESOURCE_EXHAUSTED atau layanan sibuk 503).
 */
export function isFallbackEligibleError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const maybeStatus = (error as { status?: number; code?: number }).status ??
    (error as { status?: number; code?: number }).code;
  if (maybeStatus === 429 || maybeStatus === 503) {
    return true;
  }

  const message =
    error instanceof Error ? error.message : JSON.stringify(error);
  return /429|RESOURCE_EXHAUSTED|Too Many Requests|503|UNAVAILABLE|overloaded/i.test(
    message
  );
}

function buildContentParts(prompt: string, media?: InlineMediaPart[]): Part[] {
  const parts: Part[] = [{ text: prompt }];

  if (media && media.length > 0) {
    for (const item of media) {
      parts.push({
        inlineData: {
          mimeType: item.mimeType,
          data: item.dataBase64,
        },
      });
    }
  }

  return parts;
}

async function callWithFallback<T>(
  label: string,
  timeoutMs: number,
  invoker: (model: string) => Promise<T>
): Promise<GenerateResult<T>> {
  const config = getAgentConfig();
  const startedAt = Date.now();

  try {
    const data = await withTimeout(
      invoker(config.primaryModel),
      timeoutMs,
      `${label} (${config.primaryModel})`
    );
    return {
      data,
      modelUsed: config.primaryModel,
      usedFallback: false,
      durationMs: Date.now() - startedAt,
    };
  } catch (primaryError) {
    const canFallback =
      config.fallbackModel !== config.primaryModel &&
      isFallbackEligibleError(primaryError);

    if (!canFallback) {
      throw primaryError;
    }

    const data = await withTimeout(
      invoker(config.fallbackModel),
      timeoutMs,
      `${label} fallback (${config.fallbackModel})`
    );
    return {
      data,
      modelUsed: config.fallbackModel,
      usedFallback: true,
      durationMs: Date.now() - startedAt,
    };
  }
}

/**
 * Memanggil Gemini API untuk menghasilkan teks biasa (bisa disertai gambar bukti).
 */
export async function generateText(
  options: GenerateOptions
): Promise<GenerateResult<string>> {
  const config = getAgentConfig();
  const client = getGenAIClient();
  const parts = buildContentParts(options.prompt, options.media);

  return callWithFallback(
    "generateText",
    options.timeoutMs ?? config.stepTimeoutMs,
    async (model) => {
      const response = await client.models.generateContent({
        model,
        contents: [{ role: "user", parts }],
        config: {
          systemInstruction: options.systemInstruction,
          temperature: options.temperature ?? 0.2,
        },
      });

      const text = response.text?.trim();
      if (!text) {
        throw new AgentGuardrailError(
          "INVALID_OUTPUT",
          `Model ${model} mengembalikan respons teks kosong.`
        );
      }

      return text;
    }
  );
}

/**
 * Memanggil Gemini API dengan output JSON terstruktur yang langsung
 * divalidasi menggunakan schema Zod.
 */
export async function generateStructured<TSchema extends z.ZodType>(
  options: GenerateOptions & { schema: TSchema }
): Promise<GenerateResult<z.infer<TSchema>>> {
  const config = getAgentConfig();
  const client = getGenAIClient();
  const parts = buildContentParts(options.prompt, options.media);
  const responseJsonSchema = z.toJSONSchema(options.schema) as Record<
    string,
    unknown
  >;

  return callWithFallback(
    "generateStructured",
    options.timeoutMs ?? config.stepTimeoutMs,
    async (model) => {
      const response = await client.models.generateContent({
        model,
        contents: [{ role: "user", parts }],
        config: {
          systemInstruction: options.systemInstruction,
          temperature: options.temperature ?? 0.1,
          responseMimeType: "application/json",
          responseJsonSchema,
        },
      });

      const rawText = response.text?.trim();
      if (!rawText) {
        throw new AgentGuardrailError(
          "INVALID_OUTPUT",
          `Model ${model} mengembalikan respons JSON kosong.`
        );
      }

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawText);
      } catch (err) {
        throw new AgentGuardrailError(
          "INVALID_OUTPUT",
          `Respons model ${model} bukan JSON yang valid.`,
          { rawText, error: err instanceof Error ? err.message : String(err) }
        );
      }

      const validated = options.schema.safeParse(parsedJson);
      if (!validated.success) {
        throw new AgentGuardrailError(
          "INVALID_OUTPUT",
          `Respons JSON dari model ${model} tidak sesuai kontrak schema.`,
          z.treeifyError(validated.error)
        );
      }

      return validated.data;
    }
  );
}

export interface GenerateWithToolsOptions {
  systemInstruction?: string;
  contents: Content[];
  functionDeclarations: FunctionDeclaration[];
  toolMode?: FunctionCallingConfigMode;
  temperature?: number;
  timeoutMs?: number;
}

export interface ToolTurnOutput {
  /** Content asli dari model (wajib diteruskan utuh ke giliran berikutnya termasuk thoughtSignature). */
  modelContent: Content | null;
  text: string | null;
  functionCalls: FunctionCall[];
}

/**
 * Memanggil Gemini API dalam mode native Function Calling (Tool Calling) multi-turn.
 * Mendukung fallback otomatis (429/503) dan batas timeout per langkah.
 */
export async function generateWithTools(
  options: GenerateWithToolsOptions
): Promise<GenerateResult<ToolTurnOutput>> {
  const config = getAgentConfig();
  const client = getGenAIClient();

  return callWithFallback(
    "generateWithTools",
    options.timeoutMs ?? config.stepTimeoutMs,
    async (model) => {
      const response = await client.models.generateContent({
        model,
        contents: options.contents,
        config: {
          systemInstruction: options.systemInstruction,
          temperature: options.temperature ?? 0.1,
          tools: [{ functionDeclarations: options.functionDeclarations }],
          toolConfig: options.toolMode
            ? {
                functionCallingConfig: {
                  mode: options.toolMode,
                },
              }
            : undefined,
        },
      });

      const modelContent = response.candidates?.[0]?.content ?? null;
      const functionCalls = response.functionCalls ?? [];
      const text =
        functionCalls.length > 0 ? null : (response.text?.trim() || null);

      return {
        modelContent,
        text,
        functionCalls,
      };
    }
  );
}
