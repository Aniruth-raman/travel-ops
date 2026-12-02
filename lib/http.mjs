const UA = "travel-ops/0.1 (local itinerary planner)";

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function getJSON(url, { timeout = 30000, retries = 1 } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "user-agent": UA, accept: "application/json" },
        signal: AbortSignal.timeout(timeout),
      });
      const body = await res.text();
      if (!res.ok) {
        throw new Error(`${url.split("?")[0]} -> HTTP ${res.status} ${body.slice(0, 160).replace(/\s+/g, " ")}`);
      }
      return JSON.parse(body);
    } catch (error) {
      lastError = error;
      if (attempt < retries) await sleep(2000);
    }
  }
  throw lastError;
}

// Nominatim's usage policy is one request per second; this runs only on cache misses.
let lastNominatim = 0;
export async function nominatimThrottle() {
  const wait = 1100 - (Date.now() - lastNominatim);
  if (wait > 0) await sleep(wait);
  lastNominatim = Date.now();
}
