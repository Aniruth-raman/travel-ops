# Shared rules for travel-ops modes

These apply to every itinerary you write.

## Source of truth

Run the planner; do not do arithmetic in your head.

```bash
node plan.mjs config/<trip>.json --json
```

- `order` — the optimised stop order.
- `legs[].mode` — `road` or `rail`, already chosen by the planner.
- `legs[].rail.visits[]` — the trains: `route` (train number), `headsign`, `agency`, `from`, `to`, `depart`, `arrive`, `minutes`.
- `legs[].rail.junctions[]` — station, next station, wait in minutes.
- `totals`, `notes`, `matrixSource`.

If a field is not there, you do not know it.

## Never invent

- Train numbers, names, times, platforms, fares, availability, delays.
- Road distances or durations.
- Opening hours, hotel prices, or "best time to visit".

Offer to look these up rather than filling them in.

## Always label

- Which leg is a recommendation from the optimiser and which is your own judgement (day split, overnight stop, rest day).
- Estimated station access time as an estimate.
- Any leg where `matrixSource` is `estimate` (the routing server was down).
- That times are local to the trip timezone.

## Tone

Write the itinerary as a plan a friend could follow: stop, what happens, how long, how you get there. Keep the caveats short and at the end. No marketing language.

## Failure handling

- Geocode wrong or ambiguous → ask for `{"name": ..., "lat": ..., "lon": ...}` or a more specific name; never substitute a nearby town silently.
- Railway feed missing for a region → say so and plan that leg by road.
- `/plan.mjs` exits non-zero → show the error and the failing place or provider; do not produce a made-up itinerary.
