// When a conversation was held by a session, out of the lines `in` and `out` that holds.js writes into
// ~/.herdr/resume/origins, and where it was put down for good, for chatrows.js: there a line says that it was resumed.
// Takes the text of that file, reads nothing itself. No imports.
//
// holds.js writes `in` when a session holds a conversation, once more when that session's workspace is another one, and
// `out` when it doesn't any more. It looks once a minute when no phone is there, so both can be late, and what ends and
// begins between two looks has the same time.

const NAMES = { "claude-code": "claude", antigravity: "agy" };

// Map conversation -> [{ session, from, to }], oldest first. session: its terminal and when that was made. to: null while
// it's held. A conversation left and taken up again in the same session gives two of them.
export function stretchesOf(text) {
  const out = new Map(), open = new Map();
  for (const l of String(text ?? "").split("\n")) {
    const f = l.split("\t"), [ms, kind, terminal, agent, id, , made] = f, at = Number(ms);
    if (f.length !== 9 || (kind !== "in" && kind !== "out") || !ms || !terminal || !agent || !id || !Number.isFinite(at) || !made || !Number.isFinite(Number(made))) continue;
    const conv = `${NAMES[agent] ?? agent}:${id}`, session = `${terminal} ${made}`, key = `${conv}\n${session}`, had = open.get(key);
    if (kind === "out") { if (had) { had.to = at; open.delete(key); } continue; }
    if (had) continue;
    const one = { session, from: at, to: null };
    open.set(key, one);
    if (out.has(conv)) out.get(conv).push(one); else out.set(conv, [one]);
  }
  return out;
}

// The moments, oldest first, at which nobody held it any more: the ends that no other stretch covers. One that begins in
// the very look that saw the end covers it, because what was written between the two looks can't be told apart. A
// beginning alone says nothing: the first one of a session that was there before the Mac's part is only when it was seen.
export function endsOf(stretches) {
  const all = (Array.isArray(stretches) ? stretches : []).filter((s) => Number.isFinite(s?.from) && (s.to === null || Number.isFinite(s.to)));
  const ends = all.filter((s) => s.to !== null && !all.some((o) => o !== s && o.from <= s.to && (o.to === null || o.to > s.to))).map((s) => s.to);
  return [...new Set(ends)].sort((a, b) => a - b);
}
