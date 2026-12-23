/**
 * Creates a deterministic seeded pseudo-random generator (Mulberry32)
 * returning floats in [0, 1). Ideal for reproducible automated tests.
 *
 * @param {number} seed
 * @returns {() => number}
 */
export function createSeededRng(seed) {
  let state = seed >>> 0;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Selects an item from a list of `{ weight, ... }` entries using the provided RNG.
 * @template {{ weight: number }} T
 * @param {readonly T[]} items
 * @param {() => number} rng
 * @returns {T}
 */
export function pickWeighted(items, rng = Math.random) {
  const totalWeight = items.reduce((sum, item) => sum + item.weight, 0);
  const target = rng() * totalWeight;
  let running = 0;

  for (const item of items) {
    running += item.weight;
    if (target < running) {
      return item;
    }
  }

  return items[items.length - 1];
}
