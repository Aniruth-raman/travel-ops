const INF = Number.POSITIVE_INFINITY;

export function haversineKm(a, b) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Fallback when the routing server is unreachable: straight line plus detour, at a
// conservative Indian-road average. Labeled as an estimate everywhere it is used.
export function estimateLeg(a, b) {
  const km = haversineKm(a, b) * 1.3;
  return { km, minutes: (km / 45) * 60 };
}

export function estimateMatrix(points) {
  return points.map((a) => points.map((b) => estimateLeg(a, b)));
}

/**
 * Order every node once, starting at `start`. `end` pins the last node; pass
 * end === start (with `closed`) to build a loop back home.
 * Cost is a square matrix in the same unit as the objective (minutes).
 */
export function solveOrder(cost, { start = 0, end = null, closed = false, exactLimit = 12 } = {}) {
  const n = cost.length;
  if (n <= 1) return [0];
  const fixedEnd = closed ? null : end;
  const order = n <= exactLimit
    ? heldKarp(cost, start, fixedEnd, closed)
    : nearestNeighbour(cost, start, fixedEnd, closed);
  return order;
}

function heldKarp(cost, s, e, closed) {
  const n = cost.length;
  const size = 1 << n;
  const full = size - 1;
  const dp = Array.from({ length: size }, () => new Float64Array(n).fill(INF));
  const parent = Array.from({ length: size }, () => new Int16Array(n).fill(-1));
  dp[1 << s][s] = 0;

  for (let mask = 1; mask < size; mask++) {
    if (!(mask & (1 << s))) continue;
    for (let i = 0; i < n; i++) {
      const base = dp[mask][i];
      if (base === INF) continue;
      if (!closed && e !== null && i === e) continue;
      for (let j = 0; j < n; j++) {
        if (mask & (1 << j)) continue;
        const value = base + cost[i][j];
        const next = mask | (1 << j);
        if (value < dp[next][j]) {
          dp[next][j] = value;
          parent[next][j] = i;
        }
      }
    }
  }

  let last = -1;
  let best = INF;
  if (closed) {
    for (let i = 0; i < n; i++) {
      const value = dp[full][i] + cost[i][s];
      if (value < best) {
        best = value;
        last = i;
      }
    }
  } else if (e !== null) {
    last = e;
    best = dp[full][e];
  } else {
    for (let i = 0; i < n; i++) {
      if (dp[full][i] < best) {
        best = dp[full][i];
        last = i;
      }
    }
  }
  if (!Number.isFinite(best)) throw new Error("no feasible order: the cost matrix has unreachable pairs");

  const order = [];
  let mask = full;
  let cur = last;
  while (cur !== -1) {
    order.push(cur);
    const prev = parent[mask][cur];
    mask ^= 1 << cur;
    cur = prev;
  }
  return order.reverse();
}

function nearestNeighbour(cost, s, e, closed) {
  const n = cost.length;
  const pool = [...Array(n).keys()].filter((i) => i !== s && i !== e);
  const order = [s];
  let cur = s;
  while (pool.length) {
    let bestIdx = 0;
    for (let k = 1; k < pool.length; k++) {
      if (cost[cur][pool[k]] < cost[cur][pool[bestIdx]]) bestIdx = k;
    }
    cur = pool.splice(bestIdx, 1)[0];
    order.push(cur);
  }
  if (e !== null) order.push(e);

  const costOf = (seq) => {
    let total = 0;
    for (let i = 1; i < seq.length; i++) total += cost[seq[i - 1]][seq[i]];
    if (closed) total += cost[seq[seq.length - 1]][s];
    return total;
  };
  return twoOpt(order, costOf, { fixedTail: e !== null && !closed });
}

function twoOpt(order, costOf, { fixedTail = false } = {}) {
  let best = order.slice();
  let bestCost = costOf(best);
  for (let pass = 0; pass < 200; pass++) {
    let improved = false;
    for (let i = 1; i < best.length - 1; i++) {
      for (let j = i + 1; j < best.length; j++) {
        if (fixedTail && j === best.length - 1) continue;
        const candidate = [
          ...best.slice(0, i),
          ...best.slice(i, j + 1).reverse(),
          ...best.slice(j + 1),
        ];
        const cost = costOf(candidate);
        if (cost < bestCost - 1e-9) {
          best = candidate;
          bestCost = cost;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }
  return best;
}

export function formatDuration(minutes) {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h ? `${h}h ${m}m` : `${m}m`;
}

export function formatKm(km) {
  const value = km < 10 ? km.toFixed(1) : Math.round(km).toLocaleString("en-US");
  return `${value} km`;
}

export function localTime(iso, timeZone) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}
