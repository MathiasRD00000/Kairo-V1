import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { getConfig } from "./src/config.js";
import { getData, saveData } from "./src/store.js";
import { openAssistantStream, readAssistantTokens } from "./src/ai.js";
import { buildSystemPrompt } from "./src/prompt.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const config = getConfig();

app.disable("x-powered-by");
app.use(express.json({ limit: "64kb" }));
app.use(express.static(path.join(__dirname, "public"), { extensions: ["html"] }));

const now = () => new Date().toISOString();
const cleanText = (value, max = 2000) => typeof value === "string" ? value.trim().slice(0, max) : "";

async function getOllamaStatus() {
  const apiRoot = config.baseUrl.replace(/\/v1\/?$/, "");
  const timeout = AbortSignal.timeout(2500);
  try {
    const response = await fetch(`${apiRoot}/api/tags`, { signal: timeout });
    if (!response.ok) return { connected: false, modelAvailable: false };
    const payload = await response.json();
    const models = Array.isArray(payload.models) ? payload.models : [];
    const modelAvailable = models.some((item) => item.name === config.model || item.model === config.model);
    return { connected: true, modelAvailable, availableModels: models.map((item) => item.name || item.model).filter(Boolean) };
  } catch {
    return { connected: false, modelAvailable: false };
  }
}

app.get("/api/health", async (_req, res) => {
  const ollama = config.localEndpointValid ? await getOllamaStatus() : { connected: false, modelAvailable: false };
  res.json({
    status: "ok",
    assistant: "KAIRO",
    server: true,
    model: config.model,
    baseUrl: config.baseUrl,
    localOnly: config.localEndpointValid,
    ollama
  });
});

app.get("/api/conversations", (_req, res) => {
  const conversations = Object.values(getData().conversations)
    .map(({ id, title, updatedAt, messages = [] }) => ({ id, title, updatedAt, messageCount: messages.length }))
    .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  res.json({ conversations });
});

app.get("/api/conversations/:id", (req, res) => {
  const conversation = getData().conversations[req.params.id];
  if (!conversation) return res.status(404).json({ error: "Conversation not found." });
  res.json({ conversation });
});

app.delete("/api/conversations/:id", (req, res) => {
  const data = getData();
  if (!data.conversations[req.params.id]) return res.status(404).json({ error: "Conversation not found." });
  delete data.conversations[req.params.id];
  saveData(data);
  res.status(204).end();
});

app.post("/api/chat/stream", async (req, res) => {
  const message = cleanText(req.body?.message, 8000);
  if (!message) return res.status(400).json({ error: "Write a message first." });

  const data = getData();
  const requestedId = cleanText(req.body?.conversationId, 80);
  const conversationId = requestedId || randomUUID();
  const conversation = data.conversations[conversationId] || {
    id: conversationId,
    title: message.replace(/\s+/g, " ").slice(0, 52),
    createdAt: now(),
    updatedAt: now(),
    messages: []
  };
  const history = conversation.messages.slice(-24).map(({ role, content }) => ({ role, content }));
  const memories = Object.values(data.memories);
  const abortController = new AbortController();
  let clientDisconnected = false;
  let reply = "";

  res.status(200);
  res.set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no"
  });
  res.flushHeaders?.();

  res.on("close", () => {
    if (!res.writableEnded) {
      clientDisconnected = true;
      abortController.abort();
    }
  });

  const sendEvent = (event, payload) => {
    if (!clientDisconnected && !res.writableEnded) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    }
  };

  try {
    const upstream = await openAssistantStream({
      config,
      messages: [
        { role: "system", content: buildSystemPrompt(memories) },
        ...history,
        { role: "user", content: message }
      ],
      signal: abortController.signal
    });
    sendEvent("start", { conversationId });

    for await (const token of readAssistantTokens(upstream)) {
      if (clientDisconnected) break;
      reply += token;
      sendEvent("token", { token });
    }

    if (reply.trim()) {
      conversation.messages.push({ role: "user", content: message, createdAt: now() });
      conversation.messages.push({ role: "assistant", content: reply.trim(), createdAt: now() });
      conversation.updatedAt = now();
      data.conversations[conversationId] = conversation;
      saveData(data);
    }

    if (!clientDisconnected) {
      if (!reply.trim()) sendEvent("error", { error: "Ollama returned an empty response. Check that the selected model supports chat." });
      else sendEvent("done", { conversationId, interrupted: false });
      res.end();
    }
  } catch (error) {
    if (reply.trim()) {
      conversation.messages.push({ role: "user", content: message, createdAt: now() });
      conversation.messages.push({ role: "assistant", content: reply.trim(), createdAt: now(), interrupted: true });
      conversation.updatedAt = now();
      data.conversations[conversationId] = conversation;
      saveData(data);
    }
    if (!clientDisconnected) {
      sendEvent("error", { error: error.message || "KAIRO could not reach Ollama." });
      res.end();
    }
  }
});

// Compatibility endpoint for simple clients that do not use streaming.
app.post("/api/chat", async (req, res) => {
  const message = cleanText(req.body?.message, 8000);
  if (!message) return res.status(400).json({ error: "Write a message first." });
  const data = getData();
  const conversationId = cleanText(req.body?.conversationId, 80) || randomUUID();
  const conversation = data.conversations[conversationId] || {
    id: conversationId, title: message.slice(0, 52), createdAt: now(), updatedAt: now(), messages: []
  };
  const memories = Object.values(data.memories);
  const controller = new AbortController();
  try {
    const upstream = await openAssistantStream({
      config,
      messages: [
        { role: "system", content: buildSystemPrompt(memories) },
        ...conversation.messages.slice(-24).map(({ role, content }) => ({ role, content })),
        { role: "user", content: message }
      ],
      signal: controller.signal
    });
    let reply = "";
    for await (const token of readAssistantTokens(upstream)) reply += token;
    if (!reply.trim()) return res.status(502).json({ error: "Ollama returned an empty response." });
    conversation.messages.push({ role: "user", content: message, createdAt: now() });
    conversation.messages.push({ role: "assistant", content: reply.trim(), createdAt: now() });
    conversation.updatedAt = now();
    data.conversations[conversationId] = conversation;
    saveData(data);
    res.json({ conversationId, reply: reply.trim(), conversation });
  } catch (error) {
    res.status(error.status || 502).json({ error: error.message || "KAIRO could not reach Ollama." });
  }
});

app.get("/api/memory", (_req, res) => res.json({ memories: Object.values(getData().memories).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) }));
app.post("/api/memory", (req, res) => {
  const content = cleanText(req.body?.content, 1000);
  if (!content) return res.status(400).json({ error: "Memory content cannot be empty." });
  const data = getData();
  const memory = { id: randomUUID(), content, createdAt: now() };
  data.memories[memory.id] = memory;
  saveData(data);
  res.status(201).json({ memory });
});
app.delete("/api/memory/:id", (req, res) => {
  const data = getData();
  if (!data.memories[req.params.id]) return res.status(404).json({ error: "Memory not found." });
  delete data.memories[req.params.id];
  saveData(data);
  res.status(204).end();
});

app.get("/api/notes", (_req, res) => res.json({ notes: Object.values(getData().notes).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) }));
app.post("/api/notes", (req, res) => {
  const title = cleanText(req.body?.title, 100) || "Untitled note";
  const content = cleanText(req.body?.content, 10000);
  if (!content) return res.status(400).json({ error: "Write something before saving the note." });
  const data = getData();
  const note = { id: randomUUID(), title, content, createdAt: now(), updatedAt: now() };
  data.notes[note.id] = note;
  saveData(data);
  res.status(201).json({ note });
});
app.put("/api/notes/:id", (req, res) => {
  const data = getData();
  const note = data.notes[req.params.id];
  if (!note) return res.status(404).json({ error: "Note not found." });
  const content = cleanText(req.body?.content, 10000);
  if (!content) return res.status(400).json({ error: "A note cannot be empty." });
  note.title = cleanText(req.body?.title, 100) || "Untitled note";
  note.content = content;
  note.updatedAt = now();
  saveData(data);
  res.json({ note });
});
app.delete("/api/notes/:id", (req, res) => {
  const data = getData();
  if (!data.notes[req.params.id]) return res.status(404).json({ error: "Note not found." });
  delete data.notes[req.params.id];
  saveData(data);
  res.status(204).end();
});

app.get("/api/tasks", (_req, res) => res.json({ tasks: Object.values(getData().tasks).sort((a, b) => Number(a.completed) - Number(b.completed) || b.createdAt.localeCompare(a.createdAt)) }));
app.post("/api/tasks", (req, res) => {
  const title = cleanText(req.body?.title, 180);
  if (!title) return res.status(400).json({ error: "Add a task title first." });
  const data = getData();
  const task = { id: randomUUID(), title, completed: false, createdAt: now(), updatedAt: now() };
  data.tasks[task.id] = task;
  saveData(data);
  res.status(201).json({ task });
});
app.patch("/api/tasks/:id", (req, res) => {
  const data = getData();
  const task = data.tasks[req.params.id];
  if (!task) return res.status(404).json({ error: "Task not found." });
  if (typeof req.body?.completed === "boolean") task.completed = req.body.completed;
  if (typeof req.body?.title === "string") task.title = cleanText(req.body.title, 180) || task.title;
  task.updatedAt = now();
  saveData(data);
  res.json({ task });
});
app.delete("/api/tasks/:id", (req, res) => {
  const data = getData();
  if (!data.tasks[req.params.id]) return res.status(404).json({ error: "Task not found." });
  delete data.tasks[req.params.id];
  saveData(data);
  res.status(204).end();
});

app.use((error, _req, res, _next) => {
  console.error("[KAIRO]", error);
  res.status(error.status || 500).json({ error: error.status ? error.message : "Something went wrong inside KAIRO." });
});

const server = app.listen(config.port, "127.0.0.1", () => {
  console.log("\n  KAIRO is online.");
  console.log(`  Open http://localhost:${config.port}`);
  console.log(`  Local Ollama: ${config.baseUrl} (${config.model})\n`);
});

function shutdown() {
  server.close(() => process.exit(0));
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

export { app, server };
