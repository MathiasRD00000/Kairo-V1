export async function createAssistantReply({ config, messages }) {
  if (!config.apiKey) {
    const error = new Error("KAIRO needs an API key. Copy .env.example to .env and add AI_API_KEY.");
    error.status = 503;
    throw error;
  }
  if (!config.model) {
    const error = new Error("KAIRO needs a model name. Add AI_MODEL to your .env file.");
    error.status = 503;
    throw error;
  }

  let response;
  try {
    response = await fetch(config.baseUrl + "/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + config.apiKey
      },
      body: JSON.stringify({ model: config.model, messages, temperature: 0.7 }),
      signal: AbortSignal.timeout(45000)
    });
  } catch (cause) {
    const error = new Error(cause.name === "TimeoutError"
      ? "The AI provider took too long to respond. Try again."
      : "Could not connect to the AI provider. Check your internet connection and AI_BASE_URL.");
    error.status = 502;
    throw error;
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload?.error?.message || "AI provider returned HTTP " + response.status + ".");
    error.status = response.status === 401 ? 401 : 502;
    throw error;
  }

  const content = payload?.choices?.[0]?.message?.content;
  const reply = Array.isArray(content)
    ? content.map((part) => part.text || "").join("")
    : content;

  if (typeof reply !== "string" || !reply.trim()) {
    const error = new Error("The AI provider returned an empty response.");
    error.status = 502;
    throw error;
  }
  return reply.trim();
}