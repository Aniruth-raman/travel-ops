import { cached } from "./cache.mjs";
import { getJSON, nominatimThrottle } from "./http.mjs";
import { haversineKm } from "./route.mjs";

const RAIL_MODES = new Set(["REGIONAL_RAIL", "LONG_DISTANCE", "HIGHSPEED_RAIL", "RAIL"]);
const isRail = (mode) => RAIL_MODES.has(mode);

const LOCAL_PLACE_TYPES = new Set(["city", "town", "village", "hamlet", "suburb", "neighbourhood"]);

export async function geocodePlace(name, { refresh = false } = {}) {
  const query = String(name).trim();
  return cached(
    "geocode",
    `v2:${query}`,
    async () => {
      await nominatimThrottle();
      const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=jsonv2&limit=5&accept-language=en`;
      const hits = await getJSON(url);
      if (!hits?.length) {
        throw new Error(
          `Nominatim found no place named "${query}". Give explicit coordinates: {"name":"${query}","lat":...,"lon":...}`
        );
      }
      // "Puducherry" also names a state whose centroid is Karaikal; prefer the city node.
      const hit =
        hits.find((h) => LOCAL_PLACE_TYPES.has(h.addresstype) && h.category !== "boundary") ??
        hits.find((h) => h.category === "place") ??
        hits[0];
      return { name: query, lat: +hit.lat, lon: +hit.lon, label: hit.display_name };
    },
    { refresh }
  );
}

const MATRIX_SERVERS = [
  "https://routing.openstreetmap.de/routed-car",
  "https://router.project-osrm.org",
];

// Keyless car matrix (100-point cap). The demo server has served corrupted tables,
// so the community FOSSGIS server is tried first and the demo only as fallback.
export async function roadMatrix(points) {
  if (points.length > 100) throw new Error("the free OSRM servers accept at most 100 points");
  const coords = points.map((p) => `${p.lon},${p.lat}`).join(";");
  let lastError;
  for (const server of MATRIX_SERVERS) {
    try {
      const raw = await getJSON(`${server}/table/v1/driving/${coords}?annotations=duration,distance`, {
        timeout: 45000,
      });
      if (raw.code !== "Ok") throw new Error(`${raw.code} ${raw.message ?? ""}`.trim());
      return { source: new URL(server).host, durations: raw.durations, distances: raw.distances };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

// Nearest mainline stations come from the Transitous stop tile API, which is backed
// by the Indian Railways GTFS feed (plus other countries where feeds exist).
export async function stationsNear(place, { radiusKm = 70, refresh = false } = {}) {
  const key = `v2,${place.lat.toFixed(3)},${place.lon.toFixed(3)},${radiusKm}`;
  return cached(
    "stops",
    key,
    async () => {
      const dLat = radiusKm / 111;
      const dLon = radiusKm / (111 * Math.cos((place.lat * Math.PI) / 180));
      const url = `https://api.transitous.org/api/v1/map/stops?min=${place.lat - dLat},${place.lon - dLon}&max=${place.lat + dLat},${place.lon + dLon}`;
      const stops = await getJSON(url);
      return stops
        .filter((s) => (s.modes ?? []).some(isRail))
        .map((s) => ({
          name: s.name,
          lat: s.lat,
          lon: s.lon,
          stopId: s.stopId,
          distanceKm: haversineKm(place, s),
        }))
        .sort((a, b) => a.distanceKm - b.distanceKm)
        .slice(0, 5);
    },
    { refresh }
  );
}

export async function planRail(from, to, whenISO, { refresh = false } = {}) {
  const key = `${from.lat.toFixed(3)},${from.lon.toFixed(3)}>${to.lat.toFixed(3)},${to.lon.toFixed(3)}@${whenISO.slice(0, 13)}`;
  return cached(
    "rail",
    key,
    async () => {
      const url =
        `https://api.transitous.org/api/v1/plan?fromPlace=${from.lat},${from.lon}` +
        `&toPlace=${to.lat},${to.lon}&time=${encodeURIComponent(whenISO)}&numItineraries=5`;
      const raw = await getJSON(url, { timeout: 45000 });
      const list = Array.isArray(raw) ? raw : (raw.itineraries ?? []);
      return list
        .map(normalizeItinerary)
        .filter((it) => it.railMinutes > 0 && it.totalMinutes - it.railMinutes <= 90)
        .sort((a, b) => a.totalMinutes - b.totalMinutes);
    },
    { refresh }
  );
}

function normalizeItinerary(itinerary) {
  const legs = (itinerary.legs ?? []).map((leg) => ({
    mode: leg.mode,
    from: leg.from?.name,
    to: leg.to?.name,
    depart: leg.startTime,
    arrive: leg.endTime,
    minutes: Math.round((leg.duration ?? 0) / 60),
    route: leg.routeShortName || null,
    headsign: leg.headsign || null,
    agency: leg.agencyName || null,
    rail: isRail(leg.mode),
  }));
  const railLegs = legs.filter((leg) => leg.rail);
  const railMinutes = railLegs.reduce((total, leg) => total + leg.minutes, 0);
  const junctions = [];
  for (let i = 0; i < railLegs.length - 1; i++) {
    const a = railLegs[i];
    const b = railLegs[i + 1];
    junctions.push({
      station: a.to,
      nextStation: b.from,
      waitMinutes: Math.max(0, Math.round((new Date(b.depart) - new Date(a.arrive)) / 60000)),
    });
  }
  return {
    totalMinutes: Math.round((itinerary.duration ?? 0) / 60),
    transfers: itinerary.transfers ?? Math.max(0, railLegs.length - 1),
    railMinutes,
    legs,
    railLegs,
    junctions,
    startTime: itinerary.startTime,
    endTime: itinerary.endTime,
  };
}
