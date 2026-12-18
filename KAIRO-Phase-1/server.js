import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { getConfig } from "./src/config.js";
import { getData, saveData } from "./src/store.js";
import { createAssistantReply } from "./src/ai.js";
import { buildSystemPrompt } from "./src/prompt.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const config = getConfig();

app.disable("x-powered-by");
app.use(express.json({ limit: "32kb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    assistant: "KAIRO",
    modelConfigured: Boolean(config.apiKey && config.model)
  });
});

app.get("/api/conversations", (_req, res) => {
  const conversations = Object.values(getData().conversations)
    .map(({ id, title, updatedAt, messages }) => ({
      id, title, updatedAt, messageCount: messages.length
    }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  res.json({ conversations });
});

app.get("/api/conversations/:id", (req, res) => {
  const conversation = getData().conversations[req.params.id];
  if (!conversation) return res.status(404).json({ error: "Conversation not found." });
  res.json({ conversation });
});

app.post("/api/chat", async (req, res) => {
  const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
  if (!message) return res.status(400).json({ error: "Write a message first." });
  if (message.length > 8000) return res.status(400).json({ error: "Message is too long (8,000 characters maximum)." });

  const data = getData();
  const conversationId = req.body.conversationId || randomUUID();
  const conversation = data.conversations[conversationId] || {
    id: conversationId,
    title: message.slice(0, 48),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    messages: []
  };

  conversation.messages.push({ role: "user", content: message, createdAt: new Date().toISOString() });
  const memories = Object.values(data.memories);
  const history = conversation.messages.slice(-20).map(({ role, content }) => ({ role, content }));

  try {
    const reply = await createAssistantReply({
      config,
      messages: [
        { role: "system", content: buildSystemPrompt(memories) },
        ...history
      ]
    });
    conversation.messages.push({ role: "assistant", content: reply, createdAt: new Date().toISOString() });
    conversation.updatedAt = new Date().toISOString();
    data.conversations[conversationId] = conversation;
    saveData(data);
    res.json({ conversationId, reply, conversation });
  } catch (error) {
    conversation.messages.pop();
    res.status(error.status || 502).json({ error: error.message || "KAIRO could not reach the AI provider." });
  }
});

app.get("/api/memory", (_req, res) => {
  res.json({ memories: Object.values(getData().memories) });
});

app.post("/api/memory", (req, res) => {
  const content = typeof req.body?.content === "string" ? req.body.content.trim() : "";
  if (!content) return res.status(400).json({ error: "Memory content cannot be empty." });
  if (content.length > 1000) return res.status(400).json({ error: "Memory must be 1,000 characters or fewer." });

  const data = getData();
  const memory = { id: randomUUID(), content, createdAt: new Date().toISOString() };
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

app.use((error, _req, res, _next) => {
  console.error("[KAIRO]", error);
  res.status(500).json({ error: "Something went wrong inside KAIRO." });
});

app.listen(config.port, "127.0.0.1", () => {
  console.log("");
  console.log("  KAIRO is online.");
  console.log("  Open http://localhost:" + config.port);
  console.log(config.apiKey && config.model
    ? "  AI model configured: " + config.model
    : "  AI not configured yet. Add AI_API_KEY and AI_MODEL to your .env file.");
  console.log("");
});