#!/usr/bin/env node
import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { loadTrip } from "./lib/trip.mjs";
import { geocodePlace, planRail, roadMatrix, stationsNear } from "./lib/free-api.mjs";
import { estimateLeg, estimateMatrix, formatDuration, formatKm, localTime, solveOrder } from "./lib/route.mjs";

const args = process.argv.slice(2);
const file = args.find((arg) => !arg.startsWith("--"));
if (!file) {
  console.error("usage: node plan.mjs <trip.json> [--json] [--no-rail] [--refresh] [--out report.md]");
  process.exit(1);
}

const flags = new Set(args.filter((arg) => arg.startsWith("--")));
const refresh = flags.has("--refresh");
const wantJson = flags.has("--json");
const outIndex = args.indexOf("--out");
const outFile = outIndex >= 0 ? args[outIndex + 1] : null;

main().catch((error) => {
  console.error(`error: ${error.message}`);
  process.exit(1);
});

async function main() {
  const trip = await loadTrip(file);
  const notes = [];

  const nodes = [];
  const byName = new Map();
  const add = (place) => {
    const key = place.name.trim().toLowerCase();
    if (byName.has(key)) return byName.get(key);
    const node = { ...place, index: nodes.length };
    nodes.push(node);
    byName.set(key, node);
    return node;
  };

  const startNode = add(trip.start ?? trip.places[0]);
  for (const place of trip.places) add(place);
  const endNode = trip.end ? add(trip.end) : null;

  for (const node of nodes) {
    if (node.lat != null && node.lon != null) continue;
    const geo = await geocodePlace(node.name, { refresh });
    node.lat = geo.lat;
    node.lon = geo.lon;
    node.label = geo.label;
  }

  let matrix;
  let matrixSource;
  try {
    const raw = await roadMatrix(nodes);
    matrixSource = raw.source;
    matrix = nodes.map((_, i) =>
      nodes.map((__, j) => ({
        km: raw.distances[i][j] / 1000,
        minutes: raw.durations[i][j] / 60,
      }))
    );
  } catch (error) {
    matrixSource = "estimate";
    matrix = estimateMatrix(nodes);
    notes.push(`Road matrix is an estimate: ${error.message}`);
  }

  for (let i = 0; i < nodes.length; i++) {
    for (let j = 0; j < nodes.length; j++) {
      if (Number.isFinite(matrix[i][j].minutes)) continue;
      matrix[i][j] = estimateLeg(nodes[i], nodes[j]);
    }
  }

  const closed = endNode !== null && endNode.index === startNode.index;
  const order = solveOrder(
    matrix.map((row) => row.map((cell) => cell.minutes)),
    { start: startNode.index, end: endNode?.index ?? null, closed }
  );

  let departAt = new Date(trip.depart);
  if (Number.isNaN(departAt.getTime())) throw new Error(`invalid depart "${trip.depart}"`);
  if (departAt.getTime() < Date.now()) {
    departAt = new Date(Date.now() + 60 * 60 * 1000);
    notes.push("Departure was in the past, so trains were searched from now + 1 hour.");
  }

  const railEnabled = trip.rail.enabled && !flags.has("--no-rail");
  let elapsed = 0;
  const legs = [];

  const pairs = [];
  for (let k = 1; k < order.length; k++) pairs.push([order[k - 1], order[k]]);
  if (closed) pairs.push([order[order.length - 1], startNode.index]);

  for (const [fromIndex, toIndex] of pairs) {
    const from = nodes[fromIndex];
    const to = nodes[toIndex];
    if (fromIndex === toIndex) continue;
    const cost = matrix[fromIndex][toIndex];
    const leg = {
      from,
      to,
      km: cost.km,
      roadMinutes: cost.minutes,
      minutes: cost.minutes,
      mode: "road",
      rail: null,
    };

    if (railEnabled && cost.km >= trip.rail.minKm) {
      const rail = await bestRail(
        from,
        to,
        new Date(departAt.getTime() + elapsed * 60000),
        refresh,
        cost.minutes
      );
      if (rail) {
        leg.rail = rail;
        // Driving minutes assume empty roads and no breaks, so a train within 15%
        // of the drive wins the leg.
        if (rail.totalMinutes <= cost.minutes * 1.15) {
          leg.mode = "rail";
          leg.minutes = rail.totalMinutes;
        }
      }
    }

    elapsed += leg.minutes;
    legs.push(leg);
  }

  const totalKm = legs.reduce(
    (total, leg) =>
      total + (leg.mode === "rail" ? leg.rail.fromStation.distanceKm + leg.rail.toStation.distanceKm : leg.km),
    0
  );
  const totalMinutes = legs.reduce((total, leg) => total + leg.minutes, 0);
  const railLegs = legs.filter((leg) => leg.mode === "rail").length;
  const driveKm = legs.reduce((total, leg) => total + leg.km, 0);
  const route = order.map((i) => nodes[i].name);

  if (wantJson) {
    console.log(
      JSON.stringify(
        {
          trip: { name: trip.name, timezone: trip.timezone, depart: departAt.toISOString() },
          nodes: nodes.map(({ name, lat, lon }) => ({ name, lat, lon })),
          order: route,
          closed,
          matrixSource,
          legs: legs.map((leg) => ({
            from: leg.from.name,
            to: leg.to.name,
            mode: leg.mode,
            km: Math.round(leg.km * 10) / 10,
            roadMinutes: Math.round(leg.roadMinutes),
            minutes: Math.round(leg.minutes),
            rail: leg.rail
              ? {
                  totalMinutes: Math.round(leg.rail.totalMinutes),
                  accessMinutes: leg.rail.accessMinutes,
                  fromStation: leg.rail.fromStation.name,
                  toStation: leg.rail.toStation.name,
                  searchedAt: leg.rail.searchedAt,
                  alternatives: leg.rail.alternatives.map((alt) => Math.round(alt.totalMinutes)),
                  visits: leg.rail.railLegs.map((v) => ({
                    route: v.route,
                    headsign: v.headsign,
                    agency: v.agency,
                    from: v.from,
                    to: v.to,
                    depart: v.depart,
                    arrive: v.arrive,
                    minutes: v.minutes,
                  })),
                  junctions: leg.rail.junctions,
                }
              : null,
          })),
          totals: {
            km: Math.round(totalKm),
            roadKmIfDriven: Math.round(driveKm),
            minutes: Math.round(totalMinutes),
            railLegs,
          },
          notes,
        },
        null,
        2
      )
    );
    return;
  }

  const slug = trip.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "trip";
  const reportPath = outFile ?? path.join("reports", `${new Date().toISOString().slice(0, 10)}-${slug}.md`);
  const markdown = renderReport({
    trip,
    nodes,
    order,
    legs,
    closed,
    startNode,
    matrixSource,
    totalKm,
    totalMinutes,
    railLegs,
    departAt,
    notes,
  });

  await mkdir(path.dirname(path.resolve(reportPath)), { recursive: true });
  await writeFile(reportPath, markdown);

  console.log(`${trip.name} — ${order.length} stops, ${formatKm(totalKm)}, ${formatDuration(totalMinutes)}`);
  console.log(`Order: ${route.join(" → ")}${closed ? " → back to " + startNode.name : ""}`);
  console.log(`Rail legs: ${railLegs}/${legs.length} · road matrix: ${matrixSource}`);
  console.log(`Report: ${reportPath}`);
}

// Try the nearest station pair first, then nearby alternatives. A suburban halt
// often sits closer than the mainline terminal that actually has the train.
async function bestRail(from, to, when, refresh, roadMinutes) {
  const [fromStations, toStations] = await Promise.all([
    stationsNear(from, { refresh }),
    stationsNear(to, { refresh }),
  ]);
  const combos = [];
  for (const a of fromStations) {
    for (const b of toStations) {
      if (a.stopId === b.stopId || a.name === b.name) continue;
      combos.push({ a, b, accessKm: a.distanceKm + b.distanceKm });
    }
  }
  combos.sort((x, y) => x.accessKm - y.accessKm);

  let best = null;
  for (const combo of combos.slice(0, 4)) {
    const options = await planRail(combo.a, combo.b, when.toISOString(), { refresh });
    if (!options.length) continue;

    const option = options[0];
    const accessMinutes = Math.round((((combo.accessKm) / 40) * 60) * 1.3);
    const totalMinutes = option.totalMinutes + accessMinutes;
    if (!best || totalMinutes < best.totalMinutes) {
      best = {
        ...option,
        fromStation: combo.a,
        toStation: combo.b,
        accessMinutes,
        totalMinutes,
        searchedAt: when.toISOString(),
        alternatives: options.slice(1, 3),
      };
    }
    if (totalMinutes <= roadMinutes) break;
  }
  return best;
}

function renderReport(ctx) {
  const { trip, nodes, order, legs, closed, startNode, matrixSource, totalKm, totalMinutes, railLegs, departAt, notes } = ctx;
  const tz = trip.timezone;
  const lines = [
    `# ${trip.name}`,
    "",
    `Generated ${new Date().toISOString().slice(0, 10)} · ${order.length} stops · ${formatKm(totalKm)} travelled · ${formatDuration(totalMinutes)} on the move · ${railLegs} rail leg(s) · road matrix: ${matrixSource}`,
    "",
    `**Order:** ${order.map((i) => nodes[i].name).join(" → ")}${closed ? ` → back to ${startNode.name}` : ""}`,
    "",
    `**Trip starts:** ${localTime(departAt.toISOString(), tz)} (${tz}); rail searches begin at this time.`,
    "",
    "## Legs",
    "",
    "| # | From | To | Mode | Distance | Time |",
    "|---|---|---|---|---|---|",
  ];

  legs.forEach((leg, index) => {
    const distance =
      leg.mode === "rail"
        ? `${formatKm(leg.rail.fromStation.distanceKm + leg.rail.toStation.distanceKm)} access`
        : formatKm(leg.km);
    lines.push(
      `| ${index + 1} | ${leg.from.name} | ${leg.to.name} | ${leg.mode === "rail" ? "train" : "road"} | ${distance} | ${formatDuration(leg.minutes)} |`
    );
  });

  if (legs.some((leg) => leg.rail)) {
    lines.push("", "## Trains", "");
    legs.forEach((leg, index) => {
      if (!leg.rail) return;
      const rail = leg.rail;
      const chosen = leg.mode === "rail";
      lines.push(`### ${index + 1}. ${leg.from.name} → ${leg.to.name} — ${chosen ? "by train" : "by road (train is slower)"}`, "");
      lines.push(
        `Access: ${leg.from.name} → **${rail.fromStation.name}** ${formatKm(rail.fromStation.distanceKm)} · ` +
          `**${rail.toStation.name}** → ${leg.to.name} ${formatKm(rail.toStation.distanceKm)} · access time est. ${formatDuration(rail.accessMinutes)}`
      );
      for (const train of rail.railLegs) {
        const label = [train.route, train.headsign ? `→ ${train.headsign}` : ""].filter(Boolean).join(" ");
        lines.push(
          `- **${label || train.mode}** ${train.from} → ${train.to} · ` +
            `${localTime(train.depart, tz)} → ${localTime(train.arrive, tz)} (${formatDuration(train.minutes)})` +
            `${train.agency ? ` · ${train.agency}` : ""}`
        );
      }
      for (const junction of rail.junctions) {
        const next = junction.nextStation && junction.nextStation !== junction.station ? ` → ${junction.nextStation}` : "";
        lines.push(`- Change at **${junction.station}**${next} · wait ~${junction.waitMinutes} min`);
      }
      lines.push(
        `- Door to door ~${formatDuration(rail.totalMinutes)} (${formatDuration(rail.railMinutes)} on board, ${rail.transfers} change(s))` +
          ` vs ${formatDuration(leg.roadMinutes)} by road`
      );
      for (const alt of rail.alternatives) {
        const first = alt.railLegs[0];
        const tag = first?.route ? `${first.route} ` : "";
        lines.push(`- Alternative: ${tag}${formatDuration(alt.totalMinutes)} on board, ${alt.transfers} change(s)`);
      }
      lines.push("");
    });
  }

  lines.push("## Data", "");
  lines.push(
    `- Places: Nominatim / OpenStreetMap. Road times: ${matrixSource === "estimate" ? "haversine estimate" : `${matrixSource} (OSRM, car profile)`}.`
  );
  lines.push("- Trains and junctions: Transitous (MOTIS, published GTFS timetables, incl. Indian Railways where the feed exists).");
  lines.push("- Access to/from stations is a distance-based estimate at ~40 km/h; it is not a routed drive.");
  lines.push("- No fares, seat availability or live delays. Verify the train against the operator before booking.");
  for (const note of notes) lines.push(`- ${note}`);
  lines.push("");
  return lines.join("\n");
}
