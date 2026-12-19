function makeHttpError(message, status = 502) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function extractText(value) {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map((part) => part?.text || "").join("");
  return "";
}

function readProviderError(payload) {
  if (!payload?.error) return "";
  if (typeof payload.error === "string") return payload.error;
  return payload.error.message || payload.error.type || "Ollama reported a generation error.";
}

export async function openAssistantStream({ config, messages, signal }) {
  if (!config.model) throw makeHttpError("KAIRO has no model configured. Set AI_MODEL in .env.", 503);
  if (!config.localEndpointValid) {
    throw makeHttpError("KAIRO only connects to your local Ollama instance. Check AI_BASE_URL.", 400);
  }

  const timeoutSignal = AbortSignal.timeout(config.requestTimeoutMs || 120000);
  const requestSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
  let response;

  try {
    response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: config.model, messages, temperature: 0.7, stream: true }),
      signal: requestSignal
    });
  } catch (cause) {
    if (cause?.name === "AbortError" && signal?.aborted) throw cause;
    throw makeHttpError(cause?.name === "TimeoutError"
      ? "Ollama took too long to respond. Try again."
      : `Could not connect to Ollama at ${config.baseUrl}. Start Ollama and check that the model is available.`);
  }

  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const detail = readProviderError(payload);
    throw makeHttpError(detail
      ? `Ollama returned HTTP ${response.status}: ${detail}`
      : `Ollama returned HTTP ${response.status}. Check the model name and Ollama logs.`);
  }

  if (!response.body) throw makeHttpError("Ollama returned an empty response stream.");
  return response.body;
}

export async function* readAssistantTokens(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let completed = false;

  const parseLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return null;
    const raw = trimmed.slice(5).trim();
    if (!raw || raw === "[DONE]") return null;

    let payload;
    try { payload = JSON.parse(raw); }
    catch { return null; }

    const providerError = readProviderError(payload);
    if (providerError) throw makeHttpError(providerError);
    return extractText(payload?.choices?.[0]?.delta?.content ?? payload?.choices?.[0]?.message?.content);
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || "";
      for (const line of lines) {
        const token = parseLine(line);
        if (token) yield token;
      }
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
      const token = parseLine(buffer);
      if (token) yield token;
    }
    completed = true;
  } catch (error) {
    if (error?.name === "TimeoutError") {
      throw makeHttpError("Ollama took too long to respond. Try again.");
    }
    throw error;
  } finally {
    if (!completed) {
      try { await reader.cancel(); } catch { /* The upstream may already be aborted. */ }
    }
    reader.releaseLock();
  }
}
