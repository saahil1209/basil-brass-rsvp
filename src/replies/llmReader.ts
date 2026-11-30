import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import type { ParsedReply } from "../domain/types";
import { normaliseDietary } from "../messages/dietary";
import { keywordParse } from "./keywordParser";
import { READER_SYSTEM_PROMPT, readerUserMessage } from "./prompt";

export const LlmReplySchema = z.object({
  intent: z.enum(["attending", "declined", "unclear", "opt_out"]),
  plus_ones: z.number().int().min(0).max(50).nullable(),
  dietary: z.array(z.object({ label: z.string().min(1).max(80), count: z.number().int().min(1).max(50) })).max(20),
  reason: z.string().max(500),
});
export type LlmReply = z.infer<typeof LlmReplySchema>;

export interface ReplyContext {
  readonly clarificationAsked: boolean;
}

/** Turns cleaned reply text into a ParsedReply. Implementations must never throw. */
export interface ReplyReader {
  read(cleanText: string, context: ReplyContext): Promise<ParsedReply>;
}

export function fromLlm(reply: LlmReply): ParsedReply {
  const isAttending = reply.intent === "attending";
  return {
    intent: reply.intent,
    plusOnes: reply.intent === "unclear" ? reply.plus_ones : isAttending ? reply.plus_ones : 0,
    dietary: isAttending ? normaliseDietary(reply.dietary) : [],
    reason: reply.reason,
    source: "llm",
  };
}

const MAX_OUTPUT_TOKENS = 1024;
const TIMEOUT_MS = 20_000;
const ATTEMPTS = 2;

/** JSON schema sent to Gemini so it can only answer in the reader's shape. */
export const READER_JSON_SCHEMA: Record<string, unknown> = (() => {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(LlmReplySchema) as Record<string, unknown>;
  return schema;
})();

/** One model call: system prompt + user message in, raw JSON text out. */
export type GenerateJson = (system: string, user: string) => Promise<string>;

export interface LlmReaderConfig {
  readonly apiKey: string;
  readonly model: string;
  readonly onError?: (error: unknown) => void;
}

export function parseReaderOutput(raw: string): ParsedReply {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("reader output is not JSON");
  }
  const parsed = LlmReplySchema.safeParse(data);
  if (!parsed.success) throw new Error(`invalid reader output: ${parsed.error.message}`);
  return fromLlm(parsed.data);
}

/** Two attempts at the model, then the keyword parser. Never throws. */
export function createReaderFromGenerate(generate: GenerateJson, onError?: (error: unknown) => void): ReplyReader {
  return {
    async read(cleanText: string, context: ReplyContext): Promise<ParsedReply> {
      if (cleanText.trim() === "") return keywordParse(cleanText);
      const user = readerUserMessage(cleanText, context.clarificationAsked);
      for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
        try {
          return parseReaderOutput(await generate(READER_SYSTEM_PROMPT, user));
        } catch (error: unknown) {
          onError?.(error);
        }
      }
      return keywordParse(cleanText);
    },
  };
}

/** Gemini reader: JSON-schema output at temperature 0, validated by zod, one retry, then the keyword parser. */
export function createLlmReader(config: LlmReaderConfig): ReplyReader {
  const client = new GoogleGenAI({ apiKey: config.apiKey, httpOptions: { timeout: TIMEOUT_MS } });
  const generate: GenerateJson = async (system, user) => {
    const response = await client.models.generateContent({
      model: config.model,
      contents: user,
      config: {
        systemInstruction: system,
        temperature: 0,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        responseMimeType: "application/json",
        responseJsonSchema: READER_JSON_SCHEMA,
      },
    });
    const text = response.text;
    if (!text) throw new Error(`empty reader response (${response.candidates?.[0]?.finishReason ?? "no candidate"})`);
    return text;
  };
  return createReaderFromGenerate(generate, config.onError);
}

/** Reader that never calls an API. Used when no key is configured, and in tests. */
export function createKeywordReader(): ReplyReader {
  return { read: async (text) => keywordParse(text) };
}
