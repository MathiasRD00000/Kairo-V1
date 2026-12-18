export function getConfig() {
  const port = Number.parseInt(process.env.PORT || "3000", 10);
  return {
    port: Number.isFinite(port) ? port : 3000,
    apiKey: process.env.AI_API_KEY || "",
    baseUrl: (process.env.AI_BASE_URL || "https://api.openai.com/v1").replace(/\\/+$/, ""),
    model: process.env.AI_MODEL || ""
  };
}