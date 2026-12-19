const DEFAULT_BASE_URL = "http://localhost:11434/v1";
const DEFAULT_MODEL = "qwen3.5:4b";

export function getConfig() {
  const portValue = Number.parseInt(process.env.PORT || "3000", 10);
  const requestedBaseUrl = (process.env.AI_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");
  let baseUrl = DEFAULT_BASE_URL;
  let localEndpointValid = false;

  try {
    const parsed = new URL(requestedBaseUrl);
    localEndpointValid = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname)
      && (parsed.protocol === "http:" || parsed.protocol === "https:");
    if (localEndpointValid) baseUrl = requestedBaseUrl;
  } catch {
    // Keep the safe local default when the configured URL is malformed.
  }

  return {
    port: Number.isFinite(portValue) && portValue > 0 && portValue <= 65535 ? portValue : 3000,
    baseUrl,
    model: process.env.AI_MODEL?.trim() || DEFAULT_MODEL,
    localEndpointValid: localEndpointValid || requestedBaseUrl === DEFAULT_BASE_URL
  };
}
