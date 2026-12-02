#!/usr/bin/env node
import path from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";

const args = process.argv.slice(2);
const flag = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const usage = `usage: node init.mjs [--name "Trip"] --places "A, B, C" [--start A] [--end ""]
                    [--depart 2026-12-10T07:00:00+05:30] [--timezone Asia/Kolkata]
                    [--out config/trip.json] [--force]

With no --places, it asks interactively. --end "" creates an open route.
Re-run with --force to replace an existing trip file.`;

if (args.includes("--help") || args.includes("-h")) {
  console.log(usage);
  process.exit(0);
}

const nodeMajor = Number(process.versions.node.split(".")[0]);
if (nodeMajor < 22) {
  console.error(`travel-ops needs Node 22 or newer; this is ${process.versions.node}`);
  process.exit(1);
}

const out = flag("--out") ?? path.join("config", "trip.json");
const force = args.includes("--force");

if (!force && (await exists(out))) {
  console.error(`${out} already exists. Re-run with --force to replace it.`);
  process.exit(1);
}

const systemZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
const answers = args.includes("--places")
  ? {
      name: flag("--name"),
      places: flag("--places"),
      start: flag("--start"),
      end: flag("--end"),
      depart: flag("--depart"),
      timezone: flag("--timezone"),
    }
  : await askAll();

const places = (answers.places ?? "").split(",").map((place) => place.trim()).filter(Boolean);
if (places.length < 2) {
  console.error("Give at least two places, separated by commas.");
  process.exit(1);
}

const trip = {
  name: answers.name || "My trip",
  ...(answers.start ? { start: answers.start } : {}),
  ...(answers.end ? { end: answers.end } : {}),
  places,
  depart: answers.depart || defaultDepart(),
  timezone: answers.timezone || systemZone,
  rail: { minKm: 120 },
};

if (Number.isNaN(new Date(trip.depart).getTime())) {
  console.error(`"${trip.depart}" is not a valid date. Use ISO 8601, e.g. 2026-12-10T07:00:00+05:30`);
  process.exit(1);
}
try {
  new Intl.DateTimeFormat("en", { timeZone: trip.timezone });
} catch {
  console.error(`"${trip.timezone}" is not a valid IANA timezone, e.g. Asia/Kolkata`);
  process.exit(1);
}

await mkdir(path.dirname(path.resolve(out)), { recursive: true });
await writeFile(out, JSON.stringify(trip, null, 2) + "\n");

console.log(`Wrote ${out}\n`);
console.log(trip.places.map((place) => `  ${place}`).join("\n") + "\n");
console.log("Next:");
console.log(`  node plan.mjs ${out}`);
console.log("  node doctor.mjs     # only if a free API looks down or rate-limited");
console.log("  npm test");
console.log(`\nEdit ${out} to add dates or pin coordinates; see config/trip.example.json.`);

async function askAll() {
  if (!process.stdin.isTTY) {
    console.error(usage);
    process.exit(1);
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const ask = async (label, fallback) => {
    const answer = (await rl.question(`${label}${fallback ? ` [${fallback}]` : ""}: `)).trim();
    return answer || fallback;
  };

  console.log("travel-ops setup — Ctrl+C to stop.\n");
  const name = await ask("Trip name", "My trip");

  let list = "";
  while (!list.trim()) {
    list = (await rl.question("Places, comma separated: ")).trim();
    if (!list.trim()) console.log("  (at least two places)");
  }
  const first = list.split(",").map((place) => place.trim()).filter(Boolean)[0];

  const start = await ask("Start", first);
  const end = await ask("End (blank leaves the route open)", "");
  const depart = await ask("Depart", defaultDepart());
  const timezone = await ask("Timezone", systemZone);
  rl.close();

  return { name, places: list, start, end, depart, timezone };
}

function defaultDepart() {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  date.setHours(8, 0, 0, 0);
  const pad = (value) => String(value).padStart(2, "0");
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const hours = pad(Math.floor(Math.abs(offset) / 60));
  const minutes = pad(Math.abs(offset) % 60);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T08:00:00${sign}${hours}:${minutes}`;
}

async function exists(file) {
  try {
    await readFile(file);
    return true;
  } catch {
    return false;
  }
}
