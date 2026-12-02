import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const DIR = path.resolve(import.meta.dirname, "..", "data", "cache");

export async function cached(kind, key, load, { refresh = false } = {}) {
  const file = path.join(DIR, kind, createHash("sha1").update(key).digest("hex") + ".json");
  if (!refresh) {
    try {
      return JSON.parse(await readFile(file, "utf8")).value;
    } catch {
      // cache miss
    }
  }
  const value = await load();
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify({ key, at: new Date().toISOString(), value }, null, 2));
  return value;
}
