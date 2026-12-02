import test from "node:test";
import assert from "node:assert/strict";
import { formatDuration, formatKm, haversineKm, solveOrder } from "../lib/route.mjs";

const routeCost = (cost, order, closed = false) => {
  let total = 0;
  for (let i = 1; i < order.length; i++) total += cost[order[i - 1]][order[i]];
  if (closed) total += cost[order[order.length - 1]][order[0]];
  return total;
};

const square = [
  [0, 1, 3, 2],
  [1, 0, 2, 3],
  [3, 2, 0, 1],
  [2, 3, 1, 0],
];

test("haversine is right at the equator", () => {
  assert.ok(Math.abs(haversineKm({ lat: 0, lon: 0 }, { lat: 0, lon: 1 }) - 111.19) < 0.5);
});

test("exact solver finds the shortest open path", () => {
  const order = solveOrder(square, { start: 0 });
  assert.deepEqual(order, [0, 1, 2, 3]);
  assert.equal(routeCost(square, order), 4);
});

test("exact solver honours a fixed end", () => {
  const order = solveOrder(square, { start: 0, end: 3 });
  assert.equal(order.at(-1), 3);
  assert.equal(routeCost(square, order), 4);
});

test("exact solver closes the loop back to the start", () => {
  const order = solveOrder(square, { start: 0, closed: true });
  assert.equal(order.length, 4);
  assert.equal(new Set(order).size, 4);
  assert.equal(order[0], 0);
  assert.equal(routeCost(square, order, true), 6);
});

test("exact solver respects direction on an asymmetric matrix", () => {
  const asymmetric = [
    [0, 1, 100],
    [100, 0, 1],
    [1, 100, 0],
  ];
  assert.deepEqual(solveOrder(asymmetric, { start: 0 }), [0, 1, 2]);
  assert.deepEqual(solveOrder(asymmetric, { start: 0, end: 1 }), [0, 2, 1]);
});

test("heuristic stays valid past the exact limit", () => {
  const n = 14;
  const cost = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => Math.abs(i - j)));
  const order = solveOrder(cost, { start: 0 });
  assert.equal(order.length, n);
  assert.equal(order[0], 0);
  assert.equal(new Set(order).size, n);
  assert.ok(routeCost(cost, order) <= routeCost(cost, [...Array(n).keys()]));

  const loop = solveOrder(cost, { start: 0, closed: true });
  assert.equal(loop.length, n);
  assert.equal(new Set(loop).size, n);
  assert.equal(loop[0], 0);
});

const permutations = (items) => {
  if (items.length <= 1) return [items];
  return items.flatMap((item, i) =>
    permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest])
  );
};

test("exact solver matches brute force on random matrices", () => {
  let seed = 42;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  const n = 6;
  for (let trial = 0; trial < 10; trial++) {
    const cost = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (_, j) => (i === j ? 0 : 1 + Math.floor(random() * 100)))
    );
    const tails = permutations([1, 2, 3, 4, 5]);

    for (const end of [null, 3]) {
      for (const closed of end === null ? [false, true] : [false]) {
        const order = solveOrder(cost, { start: 0, end, closed });
        const best = Math.min(
          ...tails
            .filter((tail) => end === null || tail.at(-1) === end)
            .map((tail) => routeCost(cost, [0, ...tail], closed))
        );
        assert.equal(routeCost(cost, order, closed), best);
        if (end !== null) assert.equal(order.at(-1), end);
        if (closed) assert.equal(order[0], 0);
      }
    }
  }
});

test("formatters read like a human wrote them", () => {
  assert.equal(formatDuration(0), "0m");
  assert.equal(formatDuration(59), "59m");
  assert.equal(formatDuration(90), "1h 30m");
  assert.equal(formatKm(0.4), "0.4 km");
  assert.equal(formatKm(1234.6), "1,235 km");
});
