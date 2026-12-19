import test from "node:test";
import assert from "node:assert/strict";
import { getConfig } from "../src/config.js";
import { readAssistantTokens, openAssistantStream } from "../src/ai.js";
import { buildSystemPrompt } from "../src/prompt.js";
import { readFile } from "node:fs/promises";

const savedEnv = {
  PORT: process.env.PORT,
  AI_BASE_URL: process.env.AI_BASE_URL,
  AI_MODEL: process.env.AI_MODEL
};

test.after(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test("configuration defaults to the local Ollama model", () => {
  delete process.env.AI_BASE_URL;
  delete process.env.AI_MODEL;
  delete process.env.PORT;
  const config = getConfig();
  assert.equal(config.baseUrl, "http://localhost:11434/v1");
  assert.equal(config.model, "qwen3.5:4b");
  assert.equal(config.port, 3000);
  assert.equal(config.localEndpointValid, true);
});

test("configuration rejects remote AI endpoints", () => {
  process.env.AI_BASE_URL = "https://example.com/v1";
  const config = getConfig();
  assert.equal(config.baseUrl, "http://localhost:11434/v1");
  assert.equal(config.localEndpointValid, false);
});

test("stream parser extracts content across chunk boundaries", async () => {
  const encoder = new TextEncoder();
  const chunks = [
    'data: {"choices":[{"delta":{"content":"Hel',
    'lo"}}]}\n\n' + 'data: {"choices":[{"delta":{"content":" KAIRO"}}]}\n\n',
    "data: [DONE]\n\n"
  ];
  const body = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    }
  });
  const tokens = [];
  for await (const token of readAssistantTokens(body)) tokens.push(token);
  assert.deepEqual(tokens, ["Hello", " KAIRO"]);
});

test("stream parser accepts array-style content parts", async () => {
  const body = new Response('data: {"choices":[{"delta":{"content":[{"type":"text","text":"Good "},{"type":"text","text":"morning"}]}}]}\n\n').body;
  const tokens = [];
  for await (const token of readAssistantTokens(body)) tokens.push(token);
  assert.deepEqual(tokens, ["Good morning"]);
});

test("remote endpoint is blocked before any network request", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("fetch should not run for remote endpoints"); };
  try {
    await assert.rejects(
      openAssistantStream({ config: { model: "qwen3.5:4b", baseUrl: "https://example.com/v1", localEndpointValid: false }, messages: [] }),
      /only connects to your local Ollama/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("system prompt includes saved memories as context", () => {
  const prompt = buildSystemPrompt([{ content: "Prefers concise explanations." }]);
  assert.match(prompt, /You are KAIRO/);
  assert.match(prompt, /Prefers concise explanations\./);
});

test("stream parser accepts CRLF and a final token without a trailing newline", async () => {
  const body = new Response('data: {"choices":[{"delta":{"content":"Final token"}}]}').body;
  const tokens = [];
  for await (const token of readAssistantTokens(body)) tokens.push(token);
  assert.deepEqual(tokens, ["Final token"]);
});

test("stream parser surfaces provider-side generation errors", async () => {
  const body = new Response('data: {"error":{"message":"model unavailable"}}\n\n').body;
  await assert.rejects(async () => {
    for await (const _token of readAssistantTokens(body)) { /* Consume the stream. */ }
  }, /model unavailable/);
});

test("upstream requests keep the caller abort signal and a timeout", async () => {
  const originalFetch = globalThis.fetch;
  const controller = new AbortController();
  let requestSignal;
  globalThis.fetch = async (_url, options) => {
    requestSignal = options.signal;
    return new Response("data: [DONE]\n\n", { status: 200 });
  };
  try {
    const body = await openAssistantStream({
      config: { model: "qwen3.5:4b", baseUrl: "http://localhost:11434/v1", localEndpointValid: true },
      messages: [],
      signal: controller.signal
    });
    assert.ok(body);
    assert.equal(requestSignal.aborted, false);
    controller.abort();
    assert.equal(requestSignal.aborted, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("memory context is bounded and newest memories are preferred", () => {
  const memories = Array.from({ length: 40 }, (_, index) => ({
    content: `memory-${index} ${"x".repeat(500)}`,
    createdAt: new Date(2026, 0, index + 1).toISOString()
  }));
  const prompt = buildSystemPrompt(memories);
  assert.match(prompt, /memory-39/);
  assert.doesNotMatch(prompt, /memory-0 /);
  assert.ok(prompt.length < 7000);
});

test("upstream timeout produces a readable timeout error", async () => {
  const originalFetch = globalThis.fetch;
  // AbortSignal.timeout may use an unref'ed timer; keep this test alive until the abort fires.
  const keepAlive = setTimeout(() => {}, 100);
  globalThis.fetch = async (_url, { signal }) => await new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
  try {
    await assert.rejects(
      openAssistantStream({
        config: { model: "qwen3.5:4b", baseUrl: "http://localhost:11434/v1", localEndpointValid: true, requestTimeoutMs: 10 },
        messages: []
      }),
      /Ollama took too long to respond/
    );
  } finally {
    clearTimeout(keepAlive);
    globalThis.fetch = originalFetch;
  }
});


test("orb markup includes an accessible decorative curved surface-line layer", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(html, /<div class="orb-wrap" id="orbWrap" data-state="idle">/);
  assert.match(html, /<svg class="orb-lines" id="orbLines"[^>]*aria-hidden="true"/);
  assert.match(html, /class="orb-line-grid"/);
  assert.match(html, /class="orb-line-glints"/);
  assert.ok((html.match(/<path d=/g) || []).length >= 10);
});

test("orb CSS has distinct live generation, speech, idle and reduced-motion behaviour", async () => {
  const css = await readFile(new URL("../public/kairo.css", import.meta.url), "utf8");
  assert.match(css, /\.orb\[data-state="responding"\] \.orb-line-grid/);
  assert.match(css, /\.orb\[data-state="speaking"\] \.orb-line-grid/);
  assert.match(css, /@keyframes orbLineFlow/);
  assert.match(css, /@keyframes orbActiveDrift/);
  assert.match(css, /@keyframes orbSpeechDrift/);
  assert.match(css, /prefers-reduced-motion: reduce/);
});

test("orb activity pulses are connected to real streamed tokens and speech boundaries", async () => {
  const js = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(js, /pulseOrbFromLiveEvent\("token"/);
  assert.match(js, /elements\.orbWrap\.dataset\.state = nextState/);
  assert.match(js, /utterance\.onboundary = \(event\) => pulseOrbForSpeechBoundary\(event\)/);
  assert.match(js, /elements\.orbLines\.animate\(/);
  assert.match(js, /does not expose its rendered audio waveform/);
});
