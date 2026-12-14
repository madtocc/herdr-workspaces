// The order of the helpers under one parent while Agents is sorted by Priority. No imports, so
// `node` can test it directly.

// Most urgent first (blocked, done, working, idle: `rank` gives Agents' RANK of a helper's status,
// higher first), then the newest change first (`since`: when its status last changed, in ms; 0 or
// null when unknown). Ties keep the order they came in (the order they were started). A new array.
export function kidOrder(kids, rank, since) {
  return kids
    .map((k, i) => ({ k, i, r: Number(rank(k)) || 0, s: Number(since(k)) || 0 }))
    .sort((a, b) => b.r - a.r || b.s - a.s || a.i - b.i)
    .map((x) => x.k);
}
