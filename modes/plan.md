# Mode: plan

Turn a set of places into a day-by-day itinerary using the optimiser, then add the judgement it cannot.

## Steps

1. **Collect places.** From the user's message. Ask for start/end only if unclear; otherwise start at the first place and leave the route open.
2. **Write the trip file.** `config/<slug>.json` modelled on `config/trip.example.json`. Include `depart` and `timezone` if the user gave dates.
3. **Run it.**
   ```bash
   node plan.mjs config/<slug>.json --json
   ```
4. **Read the result.** Order, legs, rail visits, junctions, totals, notes.
5. **Split into days.** Use the leg durations. Add nights where a leg ends late. Keep the optimiser's order unless the user asks otherwise — if you reorder, say why.
6. **Write the itinerary** in this shape:

   ```
   ## Day 1 — Chennai → Mahabalipuram (57 km, ~55 min)
   Morning: ...
   Train: 12632 Madurai Jn → Mambalam, 23:10–06:03 (when rail is chosen)
   Change: Mambalam, ~13 min
   ```

7. **Add a short "Check before booking"** listing: train numbers to verify, legs planned by road where no feed exists, and any `notes` from the planner.

## Do not

- Re-run with `--refresh` on every edit; it re-hits the free APIs and rate-limits.
- Promise seats, fares or punctuality.
- Add places the user did not ask for.
- Present the day split as machine output. It is your recommendation; label it as such.

## When the plan is wrong

- Wrong town geocoded → pin coordinates in the trip file and re-run.
- A rail leg is absurd (huge detour, 3+ changes) → keep the planner's road choice and mention the train option exists but is slower.
- No rail data for a region → say it plainly; plan that leg by road.
