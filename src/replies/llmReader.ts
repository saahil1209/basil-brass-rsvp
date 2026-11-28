import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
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

const MAX_TOKENS = 1024;
const TIMEOUT_MS = 20_000;
const ATTEMPTS = 2;

export interface LlmReaderConfig {
  readonly apiKey: string;
  readonly model: string;
  readonly onError?: (error: unknown) => void;
}

/**
 * Claude reader: structured output validated by zod, one retry, then the keyword parser.
 * Note: Claude Haiku 5.5 rejects non-default temperature, so none is sent (see DECISIONS.md).
 */
export function createLlmReader(config: LlmReaderConfig): ReplyReader {
  const client = new Anthropic({ apiKey: config.apiKey, maxRetries: 0, timeout: TIMEOUT_MS });

  async function callOnce(text: string, context: ReplyContext): Promise<ParsedReply> {
    const response = await client.messages.parse({
      model: config.model,
      max_tokens: MAX_TOKENS,
      system: READER_SYSTEM_PROMPT,
      messages: [{ role: "user", content: readerUserMessage(text, context.clarificationAsked) }],
      output_config: { format: zodOutputFormat(LlmReplySchema), effort: "low" },
    });
    if (response.stop_reason === "refusal") throw new Error("model refused");
    const parsed = LlmReplySchema.safeParse(response.parsed_output);
    if (!parsed.success) throw new Error(`invalid reader output: ${parsed.error.message}`);
    return fromLlm(parsed.data);
  }

  return {
    async read(cleanText: string, context: ReplyContext): Promise<ParsedReply> {
      if (cleanText.trim() === "") return keywordParse(cleanText);
      for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
        try {
          return await callOnce(cleanText, context);
        } catch (error: unknown) {
          config.onError?.(error);
        }
      }
      return keywordParse(cleanText);
    },
  };
}

/** Reader that never calls an API. Used when no key is configured, and in tests. */
export function createKeywordReader(): ReplyReader {
  return { read: async (text) => keywordParse(text) };
}
