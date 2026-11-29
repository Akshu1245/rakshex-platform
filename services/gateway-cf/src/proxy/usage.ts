/**
 * Usage extraction for both providers, non-streaming and SSE.
 * Ported from apps/api/services/gateway/{openAiProxy,anthropicProxy}.ts.
 */

export interface Usage {
  /** Prompt tokens. OpenAI: prompt_tokens (includes cached). Anthropic: input + cache reads. */
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? Math.max(0, n) : NaN;
};

function obj(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : undefined;
}

/** OpenAI chat completion `usage` (also used per SSE chunk). Undefined when absent/invalid. */
export function extractOpenAiUsage(payload: unknown): Usage | undefined {
  const usage = obj(obj(payload)?.usage);
  if (!usage) return undefined;
  const prompt = num(usage.prompt_tokens);
  const completion = num(usage.completion_tokens);
  const cached = num(obj(usage.prompt_tokens_details)?.cached_tokens);
  if (![prompt, completion, cached].every(Number.isFinite)) return undefined;
  // completion_tokens already include reasoning tokens (billed at the output rate).
  return {
    inputTokens: prompt,
    outputTokens: completion,
    cacheReadTokens: cached,
    cacheWriteTokens: 0,
  };
}

/**
 * Anthropic reports cache reads and writes OUTSIDE input_tokens. Both are billed.
 * inputTokens here = input_tokens + cache_read_input_tokens (same as the reference).
 */
export function extractAnthropicUsage(payload: unknown): Usage | undefined {
  const usage = obj(obj(payload)?.usage);
  if (!usage) return undefined;
  const input = num(usage.input_tokens);
  const output = num(usage.output_tokens);
  const read = num(usage.cache_read_input_tokens);
  const write = num(usage.cache_creation_input_tokens);
  if (![input, output, read, write].every(Number.isFinite)) return undefined;
  return {
    inputTokens: input + read,
    outputTokens: output,
    cacheReadTokens: read,
    cacheWriteTokens: write,
  };
}

/** Incremental SSE reader. Feed text; it keeps only the usage. */
export interface UsageCollector {
  feed(text: string): void;
  /** Flush a trailing partial line. */
  end(): void;
  /** Usage only when the stream carried a complete figure; else undefined. */
  result(): Usage | undefined;
}

const MAX_PENDING_LINE = 1024 * 1024;

function lineReader(onData: (data: unknown) => void) {
  let pending = "";
  const handle = (line: string) => {
    if (!line.startsWith("data:")) return;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") return;
    try {
      onData(JSON.parse(data));
    } catch {
      // Ignore partial or non-JSON event lines.
    }
  };
  return {
    feed(text: string) {
      pending += text;
      let nl: number;
      while ((nl = pending.indexOf("\n")) >= 0) {
        handle(pending.slice(0, nl).replace(/\r$/, ""));
        pending = pending.slice(nl + 1);
      }
      if (pending.length > MAX_PENDING_LINE) pending = "";
    },
    end() {
      if (pending) handle(pending.replace(/\r$/, ""));
      pending = "";
    },
  };
}

/** OpenAI: the last chunk with a non-null `usage` (stream_options.include_usage). */
export function openAiCollector(): UsageCollector {
  let latest: Usage | undefined;
  const r = lineReader((d) => {
    latest = extractOpenAiUsage(d) ?? latest;
  });
  return { feed: r.feed, end: r.end, result: () => latest };
}

/**
 * Anthropic: `message_start` carries input and cache tokens, `message_delta`
 * carries the cumulative output tokens. A stream without message_delta never
 * finished, so its output is unknown and we return undefined (settle reserved).
 */
export function anthropicCollector(): UsageCollector {
  let input = 0;
  let read = 0;
  let write = 0;
  let output = 0;
  let sawStart = false;
  let sawDelta = false;
  const r = lineReader((d) => {
    const o = obj(d);
    if (!o) return;
    if (o.type === "message_start") {
      const u = extractAnthropicUsage(obj(o.message));
      if (!u) return;
      sawStart = true;
      input = u.inputTokens - u.cacheReadTokens;
      read = u.cacheReadTokens;
      write = u.cacheWriteTokens;
      output = u.outputTokens;
    } else if (o.type === "message_delta") {
      const u = obj(o.usage);
      if (!u) return;
      const out = num(u.output_tokens);
      if (!Number.isFinite(out)) return;
      sawDelta = true;
      output = out;
      // Newer API versions may repeat the input figures here; take them if present.
      for (const [field, set] of [
        ["input_tokens", (n: number) => (input = n)],
        ["cache_read_input_tokens", (n: number) => (read = n)],
        ["cache_creation_input_tokens", (n: number) => (write = n)],
      ] as const) {
        const n = num(u[field]);
        if (u[field] !== undefined && Number.isFinite(n)) set(n);
      }
    }
  });
  return {
    feed: r.feed,
    end: r.end,
    result: () =>
      sawStart && sawDelta
        ? {
            inputTokens: input + read,
            outputTokens: output,
            cacheReadTokens: read,
            cacheWriteTokens: write,
          }
        : undefined,
  };
}

/**
 * OpenAI Responses API `usage`: input_tokens (includes cached), output_tokens
 * (includes reasoning), input_tokens_details.cached_tokens.
 */
export function extractResponsesUsage(payload: unknown): Usage | undefined {
  const usage = obj(obj(payload)?.usage);
  if (!usage) return undefined;
  const input = num(usage.input_tokens);
  const output = num(usage.output_tokens);
  const cached = num(obj(usage.input_tokens_details)?.cached_tokens);
  if (![input, output, cached].every(Number.isFinite)) return undefined;
  return { inputTokens: input, outputTokens: output, cacheReadTokens: cached, cacheWriteTokens: 0 };
}

/** OpenAI embeddings `usage`: prompt_tokens only (no output). */
export function extractEmbeddingsUsage(payload: unknown): Usage | undefined {
  const usage = obj(obj(payload)?.usage);
  if (!usage) return undefined;
  const prompt = num(usage.prompt_tokens);
  if (!Number.isFinite(prompt)) return undefined;
  return { inputTokens: prompt, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
}

/**
 * Responses API stream: the final event (`response.completed`, or
 * `response.incomplete` when cut by max_output_tokens) carries
 * `response.usage`. A stream without it never finished: undefined (settle reserved).
 */
export function responsesCollector(): UsageCollector {
  let latest: Usage | undefined;
  const r = lineReader((d) => {
    const o = obj(d);
    if (!o || typeof o.type !== "string") return;
    if (
      o.type === "response.completed" ||
      o.type === "response.incomplete" ||
      o.type === "response.failed"
    ) {
      latest = extractResponsesUsage(obj(o.response)) ?? latest;
    }
  });
  return { feed: r.feed, end: r.end, result: () => latest };
}
