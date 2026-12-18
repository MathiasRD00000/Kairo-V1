import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDirectory = path.resolve(__dirname, "../data");
const dataFile = path.join(dataDirectory, "kairo-data.json");

function emptyData() {
  return { conversations: {}, memories: {} };
}

export function getData() {
  fs.mkdirSync(dataDirectory, { recursive: true });
  if (!fs.existsSync(dataFile)) {
    fs.writeFileSync(dataFile, JSON.stringify(emptyData(), null, 2), "utf8");
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(dataFile, "utf8"));
    return { conversations: parsed.conversations || {}, memories: parsed.memories || {} };
  } catch {
    throw new Error("KAIRO's local data file is unreadable. Back it up before replacing it.");
  }
}

export function saveData(data) {
  fs.mkdirSync(dataDirectory, { recursive: true });
  const temporaryFile = dataFile + ".tmp";
  fs.writeFileSync(temporaryFile, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(temporaryFile, dataFile);
}