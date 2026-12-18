export const MAX_ATTEMPTS = 10;
export const MAX_ROUNDS = 20;
const PALETTE_SIZE = 36;
const optionsFor = slot => Array.isArray(slot) ? slot : [slot];
const acceptsItem = (slot, item) => Array.isArray(slot) ? slot.includes(item) : slot === item;
const slotCount = cells => cells.filter(Boolean).length;

function layouts(cells, width) {
  const height = cells.length / width;
  const grids = [];
  for (const mirrored of [false, true]) {
    for (let row = 0; row <= 3 - height; row++) {
      for (let column = 0; column <= 3 - width; column++) {
        const grid = Array(9).fill(null);
        cells.forEach((item, index) => {
          const x = index % width;
          const y = Math.floor(index / width);
          grid[(row + y) * 3 + column + (mirrored ? width - x - 1 : x)] = item;
        });
        grids.push(grid);
      }
    }
  }
  return grids;
}

function matchBag(items, slots) {
  const counts = new Map();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  const choices = slots.map(slot => optionsFor(slot).filter(item => counts.has(item)))
    .sort((a, b) => a.length - b.length);
  function assign(index) {
    if (index === choices.length) return true;
    for (const item of choices[index]) {
      const count = counts.get(item);
      if (!count) continue;
      counts.set(item, count - 1);
      if (assign(index + 1)) return true;
      counts.set(item, count);
    }
    return false;
  }
  return assign(0);
}

function recipeMatches(recipe, cells, items = cells.filter(Boolean)) {
  const [, , pattern, width] = recipe;
  if (items.length !== slotCount(pattern)) return false;
  return width
    ? layouts(pattern, width).some(grid => grid.every((slot, index) => acceptsItem(slot, cells[index])))
    : matchBag(items, pattern);
}

export function recipeLookup(recipes) {
  const bySize = Array.from({ length: 10 }, () => []);
  for (const recipe of recipes) bySize[slotCount(recipe[2])].push(recipe);
  return cells => {
    const items = cells.filter(Boolean);
    return bySize[items.length].find(recipe => recipeMatches(recipe, cells, items));
  };
}

export function secretGrid(pattern, width) {
  return width ? layouts(pattern, width)[0] : Array.from({ length: 9 }, (_, index) => pattern[index] ?? null);
}

export function gradeCraft(cells, pattern, width) {
  const score = layout => layout.filter((item, index) => item && cells[index] === item).length;
  const grid = width ? layouts(pattern, width).reduce((best, candidate) =>
    score(candidate) > score(best) ? candidate : best
  ) : pattern;
  const remaining = new Map();
  const marks = cells.map((item, index) => {
    const target = grid[index];
    if (width && item && item === target) return "exact";
    if (target) remaining.set(target, (remaining.get(target) ?? 0) + 1);
    return item ? "absent" : null;
  });
  cells.forEach((item, index) => {
    if (marks[index] !== "absent" || !remaining.get(item)) return;
    remaining.set(item, remaining.get(item) - 1);
    marks[index] = width ? "present" : "exact";
  });
  return marks;
}

export function gradeGuess(cells, { recipe, pattern }) {
  const won = recipeMatches(recipe, cells);
  return { won, marks: won ? cells.map(item => item ? "exact" : null) : gradeCraft(cells, pattern, recipe[3]) };
}

function craftRandom(seed) {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function concretePattern(slots, random, prefer = new Set()) {
  const picked = new Map();
  return slots.map(slot => {
    if (!Array.isArray(slot)) return slot;
    const key = slot.join(",");
    if (!picked.has(key)) {
      const similar = slot.filter(item => prefer.has(item));
      const candidates = similar.length ? similar : slot;
      picked.set(key, candidates[Math.floor(random() * candidates.length)]);
    }
    return picked.get(key);
  });
}

export function createCraftingChallenge(catalog, seed, excluded = new Set()) {
  const random = craftRandom(seed);
  const buckets = [new Map(), new Map(), new Map()];
  const decoys = [];
  for (const recipe of catalog.recipes) {
    const pattern = concretePattern(recipe[2], random);
    const parts = pattern.filter(Boolean);
    const distinct = new Set(parts);
    if (parts.length < 3 || (parts.length === 9 && distinct.size === 1)) continue;
    const tier = parts.length <= 4 && distinct.size <= 2 ? 0 : parts.length >= 7 || distinct.size >= 4 ? 2 : 1;
    const candidate = { recipe, pattern, distinct };
    if (!excluded.has(recipe[0])) {
      if (!buckets[tier].has(recipe[0])) buckets[tier].set(recipe[0], []);
      buckets[tier].get(recipe[0]).push(candidate);
    }
    decoys.push(candidate);
  }
  const pick = items => items[Math.floor(random() * items.length)];
  const group = pick([...pick(buckets.filter(bucket => bucket.size)).values()]);
  const target = pick(group);
  const included = new Set(target.distinct);

  // Add ingredients in complete recipe groups so the player has several viable guesses.
  const similar = decoys.filter(({ recipe }) => recipe[0] !== target.recipe[0]).map(candidate => {
    const pattern = concretePattern(candidate.recipe[2], random, target.distinct);
    const ingredients = [...new Set(pattern.filter(Boolean))];
    const overlap = ingredients.filter(item => target.distinct.has(item)).length;
    return { ingredients, weight: random() + Math.min(1, overlap) * .6 };
  }).sort((a, b) => b.weight - a.weight);
  let groups = 0;
  for (const { ingredients } of similar) {
    const missing = ingredients.filter(item => !included.has(item));
    if (!missing.length || included.size + missing.length > PALETTE_SIZE - 4) continue;
    for (const ingredient of missing) included.add(ingredient);
    if (++groups >= 14) break;
  }
  const shuffle = items => items.map(item => [item, random()]).sort((a, b) => a[1] - b[1]).map(([item]) => item);
  for (const item of shuffle(catalog.inputs)) {
    if (included.size === PALETTE_SIZE) break;
    included.add(item);
  }
  return { recipe: target.recipe, pattern: target.pattern, palette: shuffle([...included]) };
}
