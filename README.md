# travel-ops

Give it a list of places. It finds a near-optimal visiting order, measures every road leg, and — for the long legs — finds the best train and the junction to change at. Free, keyless APIs only.

Built in the spirit of [career-ops](https://github.com/career-ops-hq/career-ops): a local-first tool with AI-agent modes, plain files as the source of truth, and zero SaaS in the loop.

```
$ node plan.mjs config/trip.example.json
Tamil Nadu coast loop — 6 stops, 1,032 km, 17h 42m
Order: Chennai → Mahabalipuram → Puducherry → Thanjavur → Rameswaram → Madurai → back to Chennai
Rail legs: 1/6 · road matrix: routing.openstreetmap.de
Report: reports/2026-12-02-tamil-nadu-coast-loop.md
```

## Prior art, and the gap

Checked before writing this:

| Project | Does | Missing |
|---|---|---|
| [OSM-Interrail-Planner](https://github.com/OSM-Interrail-Planner/osm_interrail_planner) | OSM rail graph + TSP for European interrail | Europe-only, heavy local preprocessing (Overpass dumps, shapefiles), no timetables or train numbers |
| [travelplanner](https://github.com/bgokden/travelplanner) | Door-to-door multimodal A→B, auto GTFS | Optimises one journey, not the order of many places |
| [trvl](https://github.com/MikkoParkkola/trvl) | AI-side flight/train/ground search | Search, not route optimisation; noncommercial licence |
| OSRM `trip`, VROOM | TSP over the road network | No rail, no junctions |
| Transitous / MOTIS | Public-transport routing | Point-to-point, no itinerary order |
| Wanderlog, Roadtrippers, ixigo | Consumer planners | Proprietary; either road-only optimisation or rail-only search |

The pieces exist; the combination — keyless, India-capable, places in → optimised order + train/junction out — does not.

## Quick start

Requires Node 22+ (uses the built-in `fetch`, no dependencies).

```bash
git clone https://github.com/Aniruth-raman/travel-ops.git
cd travel-ops
node init.mjs                       # asks for your places, writes config/trip.json
node plan.mjs config/trip.json
```

`init.mjs` also works without prompts, which is what agents should use:

```bash
node init.mjs --name "Kerala loop" --places "Kochi, Munnar, Thekkady, Alleppey" \
              --start Kochi --end Kochi --depart 2026-12-20T07:00:00+05:30
```

Then:

```bash
node plan.mjs config/trip.json --json   # machine-readable, for agents
node doctor.mjs                          # ping every API
npm test
```

Try the shipped sample if you just want to see the output: `node plan.mjs config/trip.example.json`.

`--no-rail` skips trains. `--refresh` ignores the local cache. `--out path.md` chooses the report file.

## Trip file

```json
{
  "name": "Tamil Nadu coast loop",
  "start": "Chennai",
  "end": "Chennai",
  "places": ["Mahabalipuram", "Puducherry", "Thanjavur", "Madurai", "Rameswaram"],
  "depart": "2026-12-10T07:00:00+05:30",
  "timezone": "Asia/Kolkata",
  "rail": { "minKm": 120 }
}
```

- `start` / `end` are optional. With `end` equal to `start` the route closes the loop; without `start` the first place is the start; without `end` the route stays open.
- A place can be a name or an explicit pin: `{ "name": "Kumbakonam", "lat": 10.96, "lon": 79.38 }`. Use the pin when Nominatim picks the wrong settlement.
- `rail.minKm`: legs shorter than this are never handed to the train search. Default 120.
- `depart` is in any ISO-8601 form with an offset; `timezone` is the IANA zone used to print train times.

## How it works

1. **Geocode** every place with Nominatim, preferring city/town nodes over administrative boundaries. Results are cached in `data/cache/`.
2. **Road matrix** from OSRM (FOSSGIS public server first, the OSRM demo as fallback): car distance and duration for every pair.
3. **Order** with an exact Held–Karp solver up to 12 stops, nearest-neighbour + 2-opt above that. Fixed start, optional fixed end, optional loop.
4. **Trains**, for each leg over `rail.minKm`: find the nearest mainline stations (Transitous stop data, which includes the Indian Railways GTFS feed), query real timetables, and keep the best door-to-door option. A train wins if it is within 15% of the driving time, because OSRM minutes assume empty roads and no breaks. Junctions come from the itinerary's transfer stations.
5. **Report** to `reports/`, with every leg, every train considered, and every junction.

Rail search times advance with the trip's estimated elapsed time, but nights are not modelled. A full-day stop is the agent's (or your) call.

## Limits (read before trusting a booking)

- Road times are car times from OSRM. No live traffic, no tolls, no driving breaks.
- Station access is a distance estimate at ~40 km/h, not a routed drive.
- Trains come from published GTFS feeds. Coverage depends on the feed: Indian Railways, much of Europe, and other regions where Transitous has data. Missing feed = no rail option for that leg.
- No fares, seat availability, platform numbers or live delays. Train numbers and times must be checked with the operator.
- The order optimises driving time; it is not a full multimodal TSP. A different order might be better if you commit to trains.
- The free servers rate-limit. Geocoding is throttled to 1 request/second; results are cached so re-runs are cheap.

## Data sources

- Places: [Nominatim](https://nominatim.org/) / © OpenStreetMap contributors, ODbL.
- Roads: [OSRM](https://project-osrm.org/) on [FOSSGIS](https://routing.openstreetmap.de/) and the OSRM demo server.
- Stops and trains: [Transitous](https://transitous.org/) (MOTIS), which aggregates openly published GTFS feeds. Check Transitous' usage policy before heavy use.

## Layout

```
init.mjs          interactive setup: writes config/trip.json
plan.mjs          planner CLI
doctor.mjs        keyless API health check
lib/route.mjs     haversine, TSP (exact + 2-opt), formatters
lib/free-api.mjs  Nominatim, OSRM, Transitous clients
lib/trip.mjs      trip file loader
lib/cache.mjs     file cache under data/cache/
lib/http.mjs      fetch with timeout, UA, retry, Nominatim throttle
modes/            agent instructions (plan.md, _shared.md)
config/           trip.example.json; put your own trips here
reports/          generated itineraries
tests/            node:test suites
```

`AGENTS.md` is the entry point for AI coding CLIs. `OPENCODE.md` and `CLAUDE.md` are thin wrappers around it.
