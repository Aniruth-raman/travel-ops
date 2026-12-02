#!/usr/bin/env node
import { geocodePlace, planRail, roadMatrix, stationsNear } from "./lib/free-api.mjs";

const chennai = { lat: 13.0827, lon: 80.2758 };
const bengaluru = { lat: 12.9784, lon: 77.5695 };
const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

const checks = [
  ["Nominatim geocode", () => geocodePlace("Chennai", { refresh: true })],
  ["OSRM road matrix", () => roadMatrix([chennai, bengaluru])],
  ["Transitous stations", () => stationsNear(chennai, { refresh: true })],
  ["Transitous rail plan", () => planRail(chennai, bengaluru, tomorrow, { refresh: true })],
];

let failed = 0;
for (const [name, run] of checks) {
  const started = Date.now();
  try {
    const result = await run();
    const detail = Array.isArray(result)
      ? `${result.length} result(s)`
      : typeof result === "object" && result !== null
        ? Object.keys(result).slice(0, 3).join(", ")
        : String(result);
    console.log(`PASS  ${name}  ${Date.now() - started} ms  (${detail})`);
  } catch (error) {
    failed++;
    console.log(`FAIL  ${name}  ${Date.now() - started} ms  ${error.message}`);
  }
}

console.log(failed ? `\n${failed} check(s) failed. Keyless APIs rate-limit; retry later.` : "\nAll free APIs reachable.");
process.exit(failed ? 1 : 0);
