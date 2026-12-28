/**
 * A backend that speaks Anthropic's Messages API: a chat completion is rewritten on its way out
 * and the answer on its way back, so a caller sees the same shapes as from any other backend.
 */
import type { ServerResponse } from "node:http";
import { StringDecoder } from "node:string_decoder";

import type { CacheTtl } from "../config/backends.js";
import { streamErrorFrame } from "./emulate.js";
import { MAX_HELD_CHARS, type UpstreamResponse } from "./upstream.js";
import type { Meter } from "../observe/usage.js";

type Doc = Record<string, unknown>;
const isObj = (v: unknown): v is Doc => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** The API version every call names. */
export const ANTHROPIC_VERSION = "2023-06-01";
/** What an answer may run to when the request does not say; the Messages API will not choose. */
const DEFAULT_MAX_TOKENS = 4096;

/**
 * `reasoning_effort` as the Messages API's `output_config.effort`. Its lowest level stands in for
 * none and minimal: several models refuse any way of switching thinking off.
 */
const EFFORT: Record<string, string> = { none: "low", minimal: "low", low: "low", medium: "medium", high: "high", xhigh: "xhigh", max: "max" };

/** A message's text, whether it was sent as a string or as parts. */
const textOf = (content: unknown): string =>
  typeof content === "string" ? content : list(content).map((p) => (isObj(p) && typeof p.text === "string" ? p.text : "")).join("");

/** A message's content as Messages blocks. Empty text is left out: the API refuses it. */
function blocks(content: unknown): Doc[] {
  if (typeof content === "string") return content === "" ? [] : [{ type: "text", text: content }];
  return list(content).flatMap((p): Doc[] => {
    if (!isObj(p)) return [];
    if (p.type === "text" && typeof p.text === "string") return p.text === "" ? [] : [{ type: "text", text: p.text }];
    if (p.type !== "image_url") return [];
    const url = isObj(p.image_url) ? p.image_url.url : p.image_url;
    if (typeof url !== "string") return [];
    const data = /^data:([^;,]+);base64,(.*)$/s.exec(url);
    return [{ type: "image", source: data ? { type: "base64", media_type: data[1], data: data[2] } : { type: "url", url } }];
  });
}

/** A tool call's arguments as the object they spell; text that is not JSON is kept under `_raw`. */
export function args(text: unknown): Doc {
  try {
    const v: unknown = JSON.parse(typeof text === "string" && text !== "" ? text : "{}");
    return isObj(v) ? v : { _raw: v };
  } catch {
    return { _raw: text };
  }
}

const isThinking = (b: Doc): boolean => b.type === "thinking" || b.type === "redacted_thinking";

/** The last of these that takes a mark, marked as where a cached prefix ends; a thinking block takes none. */
function marked<T extends Doc>(items: T[], ttl: CacheTtl): T[] {
  const at = items.findLastIndex((b) => !isThinking(b));
  return items.map((b, i) => (i === at ? { ...b, cache_control: { type: "ephemeral", ...(ttl === "5m" ? {} : { ttl }) } } : b));
}

/** The `format` of the `reasoning_details` entry that carries an answer's thinking to the caller and back. */
const SEALED = "hearth-messages-v1";

/**
 * An answer's thinking as `reasoning_details`, for the caller to send back with the message: the model
 * reads it on the next step of a tool loop, and without it works the same things out again. A chat
 * completion has no order among its text, calls and thinking, and the API checks thinking against all
 * that came before it, so the one entry holds the thinking blocks as they came and where each text (by
 * its length) and each call (by its id) stood among them. One entry, because clients merge neighbouring
 * ones and keep a single signature. Null when there is no thinking to keep.
 */
function seal(content: Doc[]): Doc[] | null {
  // Thinking cut off before its signature came is refused when sent back.
  const whole = (b: Doc): boolean => b.type === "redacted_thinking" || (typeof b.signature === "string" && b.signature !== "");
  if (!content.some((b) => isThinking(b) && whole(b))) return null;
  const layout = content.flatMap((b): Doc[] =>
    isThinking(b) ? (whole(b) ? [b] : []) : b.type === "text" ? [{ type: "text", length: String(b.text ?? "").length }] : b.type === "tool_use" ? [{ type: "tool_use", id: b.id }] : []);
  return [{ type: "reasoning.encrypted", format: SEALED, index: 0, data: JSON.stringify(layout) }];
}

/** The blocks of an answer that came with sealed thinking, in the order they came; null when this message carries none. */
function unseal(details: unknown, said: Doc[], calls: Doc[]): Doc[] | null {
  const data = list(details).find((d): d is Doc => isObj(d) && d.format === SEALED)?.data;
  let layout: Doc[];
  try {
    layout = list(JSON.parse(String(data))).filter(isObj);
  } catch {
    return null;
  }
  if (!layout.some(isThinking)) return null;
  let text = textOf(said);
  const others = said.filter((b) => b.type !== "text");
  const left = [...calls];
  // Text the caller changed no longer splits where it did: it goes where the text began.
  const edited = layout.reduce((n, b) => n + (b.type === "text" ? Number(b.length) : 0), 0) !== text.length;
  const out = layout.flatMap((b): Doc[] => {
    if (isThinking(b)) return [b];
    if (b.type === "text") {
      const piece = edited ? text : text.slice(0, Number(b.length));
      text = text.slice(piece.length);
      return piece === "" ? [] : [{ type: "text", text: piece }];
    }
    const at = left.findIndex((c) => c.id === b.id);
    return at < 0 ? [] : left.splice(at, 1);
  });
  return [...out, ...(text === "" ? [] : [{ type: "text", text }]), ...others, ...left];
}

/**
 * A chat completion request as a Messages request. With `cache`, the tools, the system prompt and
 * the conversation so far are each marked as a cached prefix, so the next turn of the same
 * conversation is billed for them as a read.
 */
export function toAnthropic(body: Doc, cache: boolean, ttl: CacheTtl = "5m"): Doc {
  let system: Doc[] = [];
  const messages: { role: string; content: Doc[] }[] = [];
  // The API takes turns that alternate; neighbours of one role are one turn.
  const add = (role: string, content: Doc[]): void => {
    if (content.length === 0) return;
    const last = messages.at(-1);
    if (last?.role !== role) messages.push({ role, content });
    // Results answer the turn before, and the API wants them ahead of anything else said in theirs.
    else if (content[0]!.type === "tool_result") last.content.splice(last.content.findLastIndex((b) => b.type === "tool_result") + 1, 0, ...content);
    else last.content.push(...content);
  };
  for (const m of list(body.messages)) {
    if (!isObj(m)) continue;
    // Only what opens the conversation is the system prompt. A system message said later stays where it
    // stands: moved up, it would change the start of a prefix the provider has cached, and all of it is paid for again.
    if (m.role === "system" || m.role === "developer") {
      if (messages.length === 0) system.push(...blocks(m.content));
      else add("user", blocks(m.content));
    } else if (m.role === "tool") add("user", [{ type: "tool_result", tool_use_id: String(m.tool_call_id ?? ""), content: textOf(m.content) }]);
    else if (m.role === "assistant") {
      const calls = list(m.tool_calls).flatMap((c): Doc[] =>
        isObj(c) && isObj(c.function) ? [{ type: "tool_use", id: String(c.id ?? ""), name: String(c.function.name ?? ""), input: args(c.function.arguments) }] : []);
      const said = blocks(m.content);
      add("assistant", unseal(m.reasoning_details, said, calls) ?? [...said, ...calls]);
    } else add("user", blocks(m.content));
  }
  let tools = list(body.tools).flatMap((t): Doc[] =>
    isObj(t) && isObj(t.function) ? [{ name: String(t.function.name ?? ""), ...(typeof t.function.description === "string" ? { description: t.function.description } : {}), input_schema: isObj(t.function.parameters) ? t.function.parameters : { type: "object", properties: {} } }] : []);
  if (cache) {
    system = marked(system, ttl);
    tools = marked(tools, ttl);
    // The turn before the last is marked too: a caller that rewrites its newest message between
    // requests leaves nothing at the last mark to read, and the conversation up to it still is.
    for (const turn of messages.slice(-2)) turn.content = marked(turn.content, ttl);
  }
  const choice = body.tool_choice;
  const stop = typeof body.stop === "string" ? [body.stop] : list(body.stop).filter((s) => typeof s === "string");
  const limit = [body.max_tokens, body.max_completion_tokens].find((n) => typeof n === "number" && n > 0);
  const effort = typeof body.reasoning_effort === "string" ? EFFORT[body.reasoning_effort] : undefined;
  // A caller that asks for an effort is asked for the thinking too: the API returns it empty unless summarized.
  const thinks = effort !== undefined && body.reasoning_effort !== "none" && body.reasoning_effort !== "minimal";
  return {
    model: body.model,
    max_tokens: limit ?? DEFAULT_MAX_TOKENS,
    messages,
    ...(system.length > 0 ? { system } : {}),
    ...(tools.length > 0 ? { tools } : {}),
    ...(tools.length > 0 && choice !== undefined
      ? { tool_choice: choice === "required" ? { type: "any" } : choice === "none" ? { type: "none" } : isObj(choice) && isObj(choice.function) ? { type: "tool", name: choice.function.name } : { type: "auto" } }
      : {}),
    ...(typeof body.temperature === "number" ? { temperature: body.temperature } : {}),
    ...(typeof body.top_p === "number" ? { top_p: body.top_p } : {}),
    ...(stop.length > 0 ? { stop_sequences: stop } : {}),
    ...(effort !== undefined ? { output_config: { effort } } : {}),
    ...(thinks ? { thinking: { type: "adaptive", display: "summarized" } } : {}),
    ...(body.stream === true ? { stream: true } : {}),
  };
}

/**
 * A request written for the Messages API, marked for the prompt cache where `toAnthropic` marks one.
 * A request that carries a mark of its own is left as it is: its caller has chosen what to cache.
 */
export function cachedRequest(body: Doc, ttl: CacheTtl = "5m"): Doc {
  const parts = (content: unknown): Doc[] => (typeof content === "string" ? (content === "" ? [] : [{ type: "text", text: content }]) : list(content).filter(isObj));
  const turns = list(body.messages).filter(isObj);
  const own = (items: Doc[]): boolean => items.some((b) => "cache_control" in b);
  if ("cache_control" in body || own(parts(body.system)) || own(list(body.tools).filter(isObj)) || turns.some((m) => own(parts(m.content)))) return body;
  const system = marked(parts(body.system), ttl);
  const tools = marked(list(body.tools).filter(isObj), ttl);
  const messages = turns.map((m, i) => (i < turns.length - 2 || parts(m.content).length === 0 ? m : { ...m, content: marked(parts(m.content), ttl) }));
  return { ...body, messages, ...(system.length > 0 ? { system } : {}), ...(tools.length > 0 ? { tools } : {}) };
}

/** The API's version of a request in which thinking that no longer fits what came before it is left out, not refused. */
const BINDING_BETA = "thinking-binding-controls-2026-08-01";

/**
 * Whether a refusal says the thinking sent back was produced under a different history: the system
 * prompt, the tools or an earlier message has changed since. The API has no code for it, only these words.
 */
export const staleThinking = (status: number, said: string): boolean => status === 400 && said.includes("bound to a different conversation");

/** The same request with its stale thinking left out by the API, which keeps what still fits, and the headers that ask for it. */
export function withoutStale(body: Doc, headers: Record<string, string>): { json: Doc; headers: Record<string, string> } {
  const beta = [headers["anthropic-beta"], BINDING_BETA].filter(Boolean).join(",");
  const thinking = isObj(body.thinking) ? body.thinking : { type: "adaptive" };
  return { json: { ...body, thinking: { ...thinking, block_binding: { prefix_mismatch_behavior: "drop_block" } } }, headers: { ...headers, "anthropic-beta": beta } };
}

const FINISH: Record<string, string> = { end_turn: "stop", stop_sequence: "stop", max_tokens: "length", tool_use: "tool_calls" };

/**
 * What a Messages answer cost, as a chat completion's `usage`: input counts what was read from and
 * written to the cache too, and the details say how much of each, since each is billed at its own price.
 */
function usageOf(u: Doc): Doc {
  const n = (k: string): number => (typeof u[k] === "number" ? (u[k] as number) : 0);
  const read = n("cache_read_input_tokens");
  const written = n("cache_creation_input_tokens");
  const input = n("input_tokens") + read + written;
  return {
    prompt_tokens: input, completion_tokens: n("output_tokens"), total_tokens: input + n("output_tokens"),
    prompt_tokens_details: { cached_tokens: read, ...(written > 0 ? { cache_write_tokens: written } : {}) },
  };
}

/** A Messages answer as a chat completion. */
export function fromAnthropic(msg: Doc, model: string): Doc {
  const parts = list(msg.content).filter(isObj);
  const text = parts.filter((p) => p.type === "text").map((p) => String(p.text ?? "")).join("");
  const thought = parts.filter((p) => p.type === "thinking").map((p) => String(p.thinking ?? "")).join("");
  const sealed = seal(parts);
  const calls = parts.filter((p) => p.type === "tool_use").map((p) => ({ id: p.id, type: "function", function: { name: p.name, arguments: JSON.stringify(p.input ?? {}) } }));
  return {
    id: `chatcmpl-${String(msg.id ?? "")}`, object: "chat.completion", created: Math.floor(Date.now() / 1000), model,
    choices: [{
      index: 0,
      message: { role: "assistant", content: text === "" && calls.length > 0 ? null : text, ...(thought ? { reasoning_content: thought } : {}), ...(sealed ? { reasoning_details: sealed } : {}), ...(calls.length > 0 ? { tool_calls: calls } : {}) },
      finish_reason: FINISH[String(msg.stop_reason)] ?? "stop",
    }],
    usage: usageOf(isObj(msg.usage) ? msg.usage : {}),
  };
}

/** A Messages stream read event by event, each answered with the chat completion chunks it amounts to. */
export class AnthropicStream {
  private id = "";
  private readonly created = Math.floor(Date.now() / 1000);
  private usage: Doc = {};
  private finish = "stop";
  /** Which tool call each content block is, by the block's index. */
  private readonly calls = new Map<number, number>();
  /** The answer's blocks as far as they have come, for the thinking to be sealed with at its end. */
  private readonly content: Doc[] = [];
  /** The usage event, once the answer has ended: sent on only to a caller who asked for it. */
  report: string | null = null;

  constructor(private readonly model: string) {}

  private chunk(delta: Doc, finish: string | null = null): string {
    return `data: ${JSON.stringify({ id: this.id, object: "chat.completion.chunk", created: this.created, model: this.model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  }

  /** One event's `data`, parsed. */
  event(e: Doc): string {
    if (e.type === "message_start" && isObj(e.message)) {
      this.id = `chatcmpl-${String(e.message.id ?? "")}`;
      if (isObj(e.message.usage)) this.usage = { ...e.message.usage };
      return this.chunk({ role: "assistant", content: "" });
    }
    if (e.type === "content_block_start" && isObj(e.content_block)) this.content[Number(e.index)] = { ...e.content_block };
    if (e.type === "content_block_start" && isObj(e.content_block) && e.content_block.type === "tool_use") {
      const at = this.calls.size;
      this.calls.set(Number(e.index), at);
      return this.chunk({ tool_calls: [{ index: at, id: e.content_block.id, type: "function", function: { name: e.content_block.name, arguments: "" } }] });
    }
    if (e.type === "content_block_delta" && isObj(e.delta)) {
      const block = this.content[Number(e.index)];
      for (const k of ["text", "thinking", "signature"]) if (block && typeof e.delta[k] === "string") block[k] = String(block[k] ?? "") + e.delta[k];
      if (e.delta.type === "text_delta") return this.chunk({ content: e.delta.text });
      if (e.delta.type === "thinking_delta") return this.chunk({ reasoning_content: e.delta.thinking });
      if (e.delta.type === "input_json_delta") return this.chunk({ tool_calls: [{ index: this.calls.get(Number(e.index)) ?? 0, function: { arguments: e.delta.partial_json } }] });
      return "";
    }
    if (e.type === "message_delta") {
      if (isObj(e.delta) && typeof e.delta.stop_reason === "string") this.finish = FINISH[e.delta.stop_reason] ?? "stop";
      if (isObj(e.usage)) this.usage = { ...this.usage, ...e.usage };
      return "";
    }
    if (e.type === "message_stop") {
      this.report = `data: ${JSON.stringify({ id: this.id, object: "chat.completion.chunk", created: this.created, model: this.model, choices: [], usage: usageOf(this.usage) })}\n\n`;
      const sealed = seal(this.content.filter(isObj));
      return (sealed ? this.chunk({ reasoning_details: sealed }) : "") + this.chunk({}, this.finish);
    }
    if (e.type === "error" && isObj(e.error)) return streamErrorFrame(502, String(e.error.message ?? "the backend reported an error"));
    return "";
  }
}

/** What a failed Messages call said, as a chat completion error body. */
function errorBody(raw: string): Doc {
  try {
    const e = (JSON.parse(raw) as Doc).error;
    if (isObj(e)) return { error: { message: String(e.message ?? raw).slice(0, 500), type: String(e.type ?? "server_error") } };
  } catch {
    // Not JSON: said as it came.
  }
  return { error: { message: raw.slice(0, 500), type: "server_error" } };
}

/** A caller that reads the Messages API itself, given the backend's answer as it came beside the chat completion written for this node's own count. */
export interface OwnAnswer {
  /** An answer or a refusal that came whole. */
  whole(status: number, raw: string): void;
  /** The next bytes of a stream. */
  part(chunk: Buffer): void;
}

/**
 * Relays a Messages answer as a chat completion's; returns the status. `usage` is whether the caller
 * asked for a stream's usage event; `meter` is given it either way. `own` is given the answer as it came.
 */
export async function relayAnthropic(up: UpstreamResponse, res: ServerResponse, o: { model: string; usage: boolean; meter?: Meter; own?: OwnAnswer }): Promise<number> {
  // A stream opened early to report queue position already has its headers; failures then go in-band.
  const early = res.headersSent;
  const type = String(up.headers["content-type"] ?? "");
  if (up.status >= 400 || !type.includes("text/event-stream")) {
    const raw = await up.text();
    if (!early) o.own?.whole(up.status, raw);
    if (up.status >= 400) {
      if (early) res.end(streamErrorFrame(up.status, String((errorBody(raw).error as Doc).message)));
      else res.writeHead(up.status, { "Content-Type": "application/json" }).end(JSON.stringify(errorBody(raw)));
      return up.status;
    }
    let out: Doc;
    try {
      out = fromAnthropic(JSON.parse(raw) as Doc, o.model);
    } catch {
      out = { error: { message: "the backend's answer could not be read", type: "server_error" } };
    }
    res.writeHead("error" in out ? 502 : 200, { "Content-Type": "application/json" }).end(JSON.stringify(out));
    return "error" in out ? 502 : 200;
  }
  if (!early) res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", "X-Accel-Buffering": "no" });
  const stream = new AnthropicStream(o.model);
  const decoder = new StringDecoder("utf8");
  let held = "";
  const take = (): void => {
    for (let end = /\r?\n\r?\n/.exec(held); end; end = /\r?\n\r?\n/.exec(held)) {
      const data = held.slice(0, end.index).split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("");
      held = held.slice(end.index + end[0].length);
      if (data === "") continue;
      try {
        const out = stream.event(JSON.parse(data) as Doc);
        if (out) res.write(out);
      } catch {
        // An event that is not JSON says nothing a caller could use.
      }
    }
  };
  for await (const c of up.body) {
    o.own?.part(c as Buffer);
    held += decoder.write(c as Buffer);
    take();
    // Not an event stream at all: nothing in it will ever be an event.
    if (held.length > MAX_HELD_CHARS) held = "";
  }
  held += `${decoder.end()}\n\n`;
  take();
  if (stream.report) {
    if (o.usage) res.write(stream.report);
    else o.meter?.feed(stream.report);
  }
  res.end("data: [DONE]\n\n");
  return 200;
}
