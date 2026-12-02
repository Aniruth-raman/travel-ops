import { readFile } from "node:fs/promises";

const normalizePlace = (place) =>
  typeof place === "string" ? { name: place } : { name: place.name, lat: place.lat, lon: place.lon };

export async function loadTrip(file) {
  const raw = JSON.parse((await readFile(file, "utf8")).replace(/^\uFEFF/, ""));
  const places = (raw.places ?? []).map(normalizePlace);
  if (!places.length) throw new Error(`${file}: "places" must list at least one place`);
  if (places.some((p) => !p.name)) throw new Error(`${file}: every place needs a name`);

  return {
    name: raw.name ?? "Untitled trip",
    start: raw.start ? normalizePlace(raw.start) : null,
    end: raw.end ? normalizePlace(raw.end) : null,
    places,
    depart: raw.depart ?? new Date().toISOString(),
    timezone: raw.timezone ?? "Asia/Kolkata",
    rail: {
      enabled: raw.rail?.enabled ?? true,
      minKm: raw.rail?.minKm ?? 120,
    },
  };
}
