// buildfacts.js: Build slices… on a parent card, as rules with no imports, so
// `node` can test them (main.js reads the cards and draws the button and the start dialog).
//
// - buildPlan() is the one rule both the card's button ("Build 2 slices…") and the dialog's lists read,
//   so the count on the button is the number of rows the dialog shows under "Builds, in this order".
// - A card is left to build when it is in a column before the board's finish column, no agent is
//   running on it and its repo is one of the workspace's folders. Every other one is left out with its
//   reason in words ("Done already", "In Review already", "claude is running on it", …).
// - A slice that waits for one that can't be built here (left out for its repo, for having no card, or
//   its card under another parent) is left out too, and so is a chain of them. Two cards naming the same
//   slice: the second is left out, naming the first. A card file with odd lines never makes it throw.
// - The order: a slice after the slices it depends on, else the spec's order; a cycle or a slice named
//   that isn't there never hangs it.
// - buildMessage() is the builder's first message, buildSays() the one sentence the dialog shows for
//   it until Show and edit.
// - parseBuildPick() and withBuildPick() read and write who was picked, `"build"` in
//   ~/.herdr/settings.jsonc.
//
// `kind` names what is built: "slices" (a spec's slices under their parent card) is the only one now.
// The board's selection (loose cards under a group card, a few slices of one parent) adds its own
// kinds here, with the same plan, reasons and order.

export const BUILD_KINDS = ["slices"];
// How many helpers the builder may run at once (the spec settles it: a number, not a setting).
export const MAX_HELPERS = 3;

const low = (s) => String(s ?? "").trim().toLowerCase();
// A column's name as the board writes it ("todo" → "Todo", "in-progress" → "In progress").
export const colLabel = (c) => { const s = String(c ?? ""); return s.charAt(0).toUpperCase() + s.slice(1).replace(/[-_]+/g, " "); };
const baseName = (p) => String(p ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();
export const andList = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
// Why a left-out slice is never built in this build: what waits for it is left out too.
const NEVER = new Set(["repo", "nocard", "elsewhere", "waits"]);
const byCardId = (a, b) => String(a?.id ?? "").localeCompare(String(b?.id ?? ""), undefined, { numeric: true, sensitivity: "base" });
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// "S1 2 10": a slice id's number for sorting, the id itself otherwise.
const byOrder = (a, b) => (a.order - b.order) || String(a.slice).localeCompare(String(b.slice), undefined, { numeric: true, sensitivity: "base" });

// --- What a slice card says itself (Specs off, or the spec couldn't be read) ---

// The numbers under "Criteria:" in a slice card's text (herdr-ws-spec spec cards writes "1. …" lines).
export function cardCriteria(body) {
  const lines = String(body ?? "").split(/\r?\n/);
  const at = lines.findIndex((l) => /^\s*criteria:\s*$/i.test(l));
  if (at < 0) return [];
  const out = [];
  for (const l of lines.slice(at + 1)) {
    const m = /^\s*(\d+)\.\s/.exec(l);
    if (m) out.push(Number(m[1]));
    else if (l.trim()) break;
  }
  return out;
}

// The slices a slice card's "Depends on: S1 (ACM-21), S2 (no card yet)." line names.
export function cardAfter(body) {
  const m = /^\s*depends on:\s*(.+?)\s*$/im.exec(String(body ?? ""));
  if (!m) return [];
  return m[1].replace(/\.$/, "").split(/,\s*/).map((x) => x.replace(/\s*\(.*\)\s*$/, "").trim()).filter(Boolean);
}

// --- The plan ---

// What a parent card's cards are built as: "slices" when they are a spec's (they carry spec:), else
// null (no Build button yet: loose cards under a group card are the board's selection's, later).
export function buildKindOf(parent, cards) {
  const pid = low(parent?.id);
  if (!pid) return null;
  return (cards ?? []).some((c) => c && low(c.parent) === pid && low(c.id) !== pid && String(c.spec ?? "").trim()) ? "slices" : null;
}

// The spec a parent's build is for: the one most of the cards under it name (ties: the lowest card id's),
// "" when none names one. The card's button, the dialog and the spec read all use it.
export function mainSpecOf(parent, cards) {
  const pid = low(parent?.id);
  if (!pid) return "";
  const named = (cards ?? []).filter((c) => c && low(c.parent) === pid && low(c.id) !== pid && String(c.spec ?? "").trim()).sort(byCardId);
  const count = new Map();
  for (const c of named) { const k = low(c.spec); count.set(k, (count.get(k) ?? 0) + 1); }
  let best = null;
  for (const c of named) if (!best || count.get(low(c.spec)) > count.get(low(best.spec))) best = c;
  return best ? String(best.spec).trim() : "";
}

// Everything one build needs, read: { kind, parent, spec, specFile, specTitle, fromSpec, build, out,
// count, label }. build: [{ key, slice, title, card, file, repo, after, criteria }] in the order to build;
// out: [{ key, slice, title, card, file, reason, why, code }] (`reason` for the dialog, `why` for the
// message). key: one per row (the card's id, or the slice's when it has no card), for what the dialog
// remembers about a row. count: build.length, the button's number.
//
// cards: every card on the board ({ id, file, title, status, folder, parent, spec, slice, body }).
// columns, finish: the board's. agentOf(card): the name of the agent running on it, or null.
// repoOf(card): { name, ok } (its folder's name; ok: one of the workspace's folders), or null when it
// has no folder. info: the spec as read (shapefacts.js readSpecShow; state "found" to use it).
// workspace: its name, for the reasons.
export function buildPlan({ kind = "slices", parent, cards: given = [], columns = [], finish = null, agentOf = () => null, repoOf = () => null, info = null, workspace = "" } = {}) {
  if (!BUILD_KINDS.includes(kind) || !parent) return emptyPlan(kind, parent);
  const cards = (given ?? []).filter((c) => c && typeof c === "object");
  const pid = low(parent.id);
  const under = cards.filter((c) => low(c.parent) === pid && low(c.id) !== pid);
  // One spec per build: the one most of the cards under the parent name. A card of another spec is
  // another spec's slice (its S1 isn't this one's S1): left out, to be built from Specs or its own Start.
  const specId = mainSpecOf(parent, cards) || String(parent.spec ?? "").trim();
  const kids = under.filter((k) => !String(k.spec ?? "").trim() || low(k.spec) === low(specId));
  const others = under.filter((k) => !kids.includes(k));
  const fromSpec = info?.state === "found" && (!specId || low(info.id) === low(specId));
  const cols = columns.map(low);
  const last = cols[cols.length - 1];
  const fin = cols.includes(low(finish)) ? cols.indexOf(low(finish)) : cols.length - 1;
  const colOf = (c) => (cols.includes(low(c.status)) ? low(c.status) : cols[0]);

  // One entry per slice: the spec's slices in its order (with their card when it has one), then any
  // card under the parent the spec doesn't name.
  const entries = [];
  const used = new Set();
  if (fromSpec) {
    (info.slices ?? []).forEach((s, i) => {
      // The card the spec names first, else the lowest id naming the slice (a second one is left out below).
      const named = kids.filter((k) => low(k.slice) === low(s.id)).sort(byCardId);
      const card = (s.card ? kids.find((k) => low(k.id) === low(s.card)) : null) ?? named[0] ?? null;
      if (card) used.add(card);
      const elsewhere = !card && s.card ? cards.find((c) => low(c.id) === low(s.card)) ?? null : null;
      entries.push({ slice: String(s.id), title: card ? card.title : s.what || s.id, card, elsewhere, repo: s.repo ?? null, after: (s.after ?? []).map(String), criteria: (s.criteria ?? []).map(Number), order: i });
    });
  }
  const sliceNum = (k) => Number(/(\d+)\s*$/.exec(String(k.slice ?? ""))?.[1] ?? NaN);
  const rest = kids.filter((k) => !used.has(k)).sort((a, b) => (sliceNum(a) - sliceNum(b)) || byCardId(a, b));
  for (const k of rest) {
    const own = String(k.slice ?? "").trim() || String(k.id ?? "").trim() || "?";
    entries.push({ slice: own, title: String(k.title ?? ""), card: k, elsewhere: null, repo: null, after: cardAfter(k.body), criteria: cardCriteria(k.body), order: 1000 + entries.length });
  }
  for (const k of [...others].sort(byCardId)) {
    const own = String(k.slice ?? "").trim() || String(k.id ?? "").trim() || "?";
    entries.push({ slice: own, title: String(k.title ?? ""), card: k, elsewhere: null, repo: null, after: [], criteria: cardCriteria(k.body), order: 2000 + entries.length, other: String(k.spec).trim() });
  }

  const build = [], out = [];
  const first = new Map(); // slice → the card that has it
  for (const e of entries) {
    const card = e.card;
    // A row's key: its card's file (two files can carry one id), else the slice's.
    const base = { key: card ? `file:${card.file ?? low(card.id)}` : `slice:${low(e.slice)}`, slice: e.slice, title: e.title, card: card ? String(card.id ?? "") : null, file: card?.file ?? null, after: e.after, criteria: e.criteria, order: e.order };
    if (e.other) {
      out.push({ ...base, code: "otherspec", reason: `A slice of ${e.other}: build it from Specs or with its own Start`, why: `it's a slice of ${e.other}, another spec` });
      continue;
    }
    if (card) {
      const had = first.get(low(e.slice));
      if (had) {
        // A copy of a card file keeps its id: then the reason names the file.
        const same = low(had.id) === low(card.id);
        const name = baseName(card.file) || String(card.id ?? "");
        out.push({ ...base, code: "same",
          reason: same ? `${name} has ${had.id}'s id and slice` : `${had.id} is ${e.slice} already: this card names the same slice`,
          why: same ? `${name} has ${had.id}'s id and slice` : `${had.id} is ${e.slice} already; this card names the same slice` });
        continue;
      }
      first.set(low(e.slice), card);
    }
    if (!card) {
      const code = e.elsewhere ? "elsewhere" : "nocard";
      out.push({ ...base, code, reason: code === "nocard" ? "No card: Create slice cards in Specs makes it" : `Its card, ${e.elsewhere.id}, isn't under ${parent.id}`, why: code === "nocard" ? "it has no card yet" : `its card, ${e.elsewhere.id}, isn't under ${parent.id}` });
      continue;
    }
    const col = colOf(card), at = cols.indexOf(col);
    const repo = repoOf(card);
    const repoName = repo?.name ?? (e.repo || null);
    const entry = { ...base, repo: repoName, column: col };
    if (cols.length && at >= fin) {
      if (col === last) { out.push({ ...entry, code: "done", reason: "Done already", why: "done already" }); continue; }
      out.push({ ...entry, code: "finished", reason: `In ${colLabel(col)} already`, why: `in ${colLabel(col)} already` });
      continue;
    }
    const agent = agentOf(card);
    if (agent) { out.push({ ...entry, code: "agent", agent, reason: `${agent} is running on it`, why: `${agent} is running on it` }); continue; }
    if (!repo) { out.push({ ...entry, code: "repo", reason: "Its card has no folder: set it to the slice's repo", why: "its card has no folder, so its repo isn't known" }); continue; }
    if (!repo.ok) { out.push({ ...entry, code: "repo", reason: `Its repo, ${repo.name}, isn't one of ${workspace}'s folders`, why: `its repo, ${repo.name}, isn't one of ${workspace}'s folders` }); continue; }
    build.push(entry);
  }
  // A slice waiting for one that can't be built here never starts: left out too, and the slices waiting
  // for it after it (a chain), each naming the first slice it waits for that isn't built here.
  // Read from the cards alone (no spec), a slice named in a "Depends on" that no card here carries has
  // no card under the parent either: never built here. With the spec read, such a name isn't in the spec.
  const never = new Map(out.filter((o) => NEVER.has(o.code)).map((o) => [low(o.slice), "here"]));
  if (!fromSpec) {
    const carried = new Set(entries.filter((e) => !e.other).map((e) => low(e.slice)));
    for (const e of entries) for (const a of e.after) if (!carried.has(low(a))) never.set(low(a), "nocard");
  }
  for (let moved = true; moved;) {
    moved = false;
    for (let i = 0; i < build.length; i++) {
      const w = build[i].after.find((a) => never.has(low(a)));
      if (!w) continue;
      const [b] = build.splice(i--, 1);
      const words = never.get(low(w)) === "nocard" ? `${w}, which has no card under ${parent.id}` : `${w}, which isn't built here`;
      out.push({ ...b, code: "waits", waits: w, reason: `Waits for ${words}`, why: `it waits for ${words}` });
      never.set(low(b.slice), "here");
      moved = true;
    }
  }
  const ordered = buildOrder(build);
  const n = ordered.length;
  return {
    kind, parent: { id: String(parent.id), file: parent.file ?? null, title: parent.title ?? "" },
    spec: specId || (fromSpec ? info.id : ""), specFile: fromSpec ? info.file || null : null,
    specTitle: (fromSpec && info.title) || parent.title || specId,
    fromSpec,
    build: ordered, out: out.sort(byOrder), count: n,
    label: buildLabel(kind, n),
  };
}

function emptyPlan(kind, parent) {
  return { kind, parent: parent ? { id: String(parent.id), file: parent.file ?? null, title: parent.title ?? "" } : null, spec: "", specFile: null, specTitle: parent?.title ?? "", fromSpec: false, build: [], out: [], count: 0, label: "" };
}

// The slices to build in order: each after the ones it depends on (among those built here), else in
// the spec's order. A cycle is broken where it is met (the rest keep the spec's order), and a
// dependency that isn't in this build doesn't hold anything back.
export function buildOrder(list) {
  const items = [...(list ?? [])].sort(byOrder);
  const ids = new Set(items.map((x) => low(x.slice)));
  // Placed: the entries themselves (two entries may carry one slice id), and the slice ids placed so far.
  const placed = new Set(), done = new Set(), out = [];
  while (out.length < items.length) {
    const left = items.filter((x) => !placed.has(x));
    const next = left.find((x) => (x.after ?? []).every((a) => !ids.has(low(a)) || done.has(low(a)) || low(a) === low(x.slice)));
    // Only a cycle leaves nothing ready: take the first left, in the spec's order.
    const pick = next ?? left[0];
    placed.add(pick);
    done.add(low(pick.slice));
    out.push(pick);
  }
  return out;
}

// The button's words: "Build 2 slices…", "Build 1 slice…"; "" when nothing is left to build.
export function buildLabel(kind, n) {
  if (!(n > 0)) return "";
  return `Build ${plural(n, "slice", "slices")}…`;
}

// A row's second line in "Builds, in this order": "ACM-22 · web · after S1, done · criteria 3, 4".
// What a slice waits for that isn't built here says where it stands.
export function buildRowLine(row, plan) {
  const inBuild = new Set(plan.build.map((x) => low(x.slice)));
  const after = row.after.map((a) => {
    if (inBuild.has(low(a))) return a;
    const o = plan.out.find((x) => low(x.slice) === low(a));
    if (!o) return `${a}, not in the spec`;
    const word = o.code === "done" ? "done" : o.code === "finished" ? low(o.reason).replace(/ already$/, "") : o.code === "agent" ? "being built" : "not built here";
    return `${a}, ${word}`;
  });
  return [row.card, row.repo, after.length ? `after ${after.join("; ")}` : "", row.criteria.length ? `${row.criteria.length === 1 ? "criterion" : "criteria"} ${row.criteria.join(", ")}` : ""].filter(Boolean).join(" · ");
}

// What the label at the right of "Builds, in this order" says about how they run: one after the other
// in one repo, side by side in different ones, or in steps ("S1 first; then S2 and S3 in web").
export function orderNote(plan) {
  const rows = plan.build;
  if (rows.length < 2) return "";
  // Steps: each slice one step after the latest of the slices it waits for here.
  const step = new Map();
  for (const r of rows) step.set(low(r.slice), Math.max(0, ...r.after.map((a) => (step.has(low(a)) ? step.get(low(a)) + 1 : 0))));
  const steps = [];
  for (const r of rows) (steps[step.get(low(r.slice))] ??= []).push(r);
  const repos = (xs) => [...new Set(xs.map((x) => x.repo).filter(Boolean))];
  const part = (xs) => {
    const ids = andList(xs.map((x) => x.slice)), rs = repos(xs);
    if (xs.length === 1) return ids;
    if (rs.length === 1) return `${ids} in ${rs[0]}`;
    return `${ids} side by side`;
  };
  if (steps.length === 1) {
    const rs = repos(rows);
    if (rs.length === 1) return `${andList(rows.map((x) => x.slice))} are ${rows.length === 2 ? "both" : "all"} in ${rs[0]}, so one after the other`;
    return "side by side where their repos differ";
  }
  return steps.filter(Boolean).map((xs, i) => (i === 0 ? `${part(xs)} first` : `then ${part(xs)}`)).join("; ");
}

// --- The first message ---

const tildeOf = (p, home) => (home && p && String(p).startsWith(home + "/") ? `~${String(p).slice(home.length)}` : p ?? "");
// A slice card's file as the message names it: tasks/ACM-22.md, the card's own folder being beside the
// parent's (always, on one board).
const shortFile = (file) => { const parts = String(file ?? "").split(/[\\/]/); return parts.length >= 2 ? parts.slice(-2).join("/") : String(file ?? ""); };

// The builder's first message for a plan (criterion 3), in the order of the design's SPEC_MSG: the
// card, the spec, the build list (each slice's card file, repo, what it waits for, its criteria), the
// left-outs, then how to work. specsOn false (or the spec not read): no spec file, no `spec review`.
// finish: the finish column's name as the board writes it ("Review"); workspace: its name; home: to
// write paths from ~.
export function buildMessage(plan, { finish = "Review", workspace = "", home = "", specsOn = true } = {}) {
  if (!plan?.parent) return "";
  const withSpec = specsOn && plan.fromSpec;
  const p = plan.parent;
  const lines = [];
  lines.push(`Build the slices of spec ${plan.spec || plan.specTitle} together, as the agent of its card ${p.id}.`, "");
  lines.push(`Card: ${tildeOf(p.file, home)}`);
  if (withSpec && plan.specFile) lines.push(`Spec: ${tildeOf(plan.specFile, home)}`);
  lines.push("", "Build, in this order:");
  for (const r of plan.build) {
    const bits = [`${r.card} (${shortFile(r.file)})`, `repo ${r.repo}`];
    if (r.after.length) bits.push(`after ${andList(r.after)}`);
    if (r.criteria.length) bits.push(`${r.criteria.length === 1 ? "criterion" : "criteria"} ${andList(r.criteria.map(String))}`);
    lines.push(`- ${r.slice} ${stripSlice(r.title, r.slice)}: ${bits.join(", ")}`);
  }
  if (!plan.build.length) lines.push("- (nothing: every slice is built, being built or left out)");
  if (plan.out.length) {
    lines.push("", "Left out:");
    for (const o of plan.out) lines.push(`- ${o.slice}${o.card ? ` (${o.card})` : ""}: ${o.why}`);
  }
  const review = withSpec
    ? `Have a reviewer check each slice and record an answer for each of its criteria with herdr-ws-spec spec review. Move its card to ${finish} only after that.`
    : `Have a reviewer check each slice against the criteria its card lists. Move its card to ${finish} only after that.`;
  lines.push("", "How:",
    `- One worktree and one branch per repo for the whole spec; if the spec has a worktree already, use it. Each slice is one commit. Write branch: on every slice card.`,
    `- Start a slice only once the slices it waits for are built and reviewed. Slices in different repos that don't wait for each other run side by side.`,
    `- ${review}`,
    `- No more than ${["zero", "one", "two", "three", "four", "five"][MAX_HELPERS] ?? MAX_HELPERS} helpers at once.`,
    `- If a slice can't be finished, don't start the slices that wait for it, carry on with the others, and say which and why in ${p.id}'s notes.`,
    `- Commit locally and stop with the cards in ${finish}. For pushing and pull requests, follow ${workspace ? `${workspace}'s` : "the workspace's"} own instructions.`);
  return lines.join("\n");
}

// A row's title in the dialog's lists, as the message names it: "S2 Buyer checkout and email".
export const rowTitle = (row) => `${row.slice} ${stripSlice(row.title, row.slice)}`.trim();

// A slice card's title without its slice id in front ("S2 Buyer checkout" → "Buyer checkout"), so the
// message's "- S2 Buyer checkout" doesn't say S2 twice; the spec's own title in front goes too.
function stripSlice(title, slice) {
  let t = String(title ?? "").trim();
  const cut = t.lastIndexOf(" · ");
  if (cut >= 0 && new RegExp(`^${String(slice).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(t.slice(cut + 3))) t = t.slice(cut + 3);
  const m = new RegExp(`^${String(slice).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b[\\s:·-]*`, "i").exec(t);
  return m ? t.slice(m[0].length) || t : t;
}

// The one sentence the dialog shows for the message until Show and edit: [{ text, bold }] pieces,
// the way of working the list doesn't show in bold. who: the picked preset's or agent's name, null
// while nobody is picked ("the builder").
export function buildSays(plan, { who = null, finish = "Review", specsOn = true, workspace = "" } = {}) {
  const n = plan?.build?.length ?? 0, left = plan?.out?.length ?? 0;
  const withSpec = specsOn && plan?.fromSpec;
  const parts = [withSpec ? "the spec and its card" : "its card", n === 1 ? "the slice with its criteria" : `the ${n} slices in this order with their criteria`];
  if (left) parts.push(`the ${left} left out and why`);
  return [
    { text: `Tells ${who || "the builder"} ${parts.join(", ")}, and how to work: ` },
    { text: "one branch per repo, a commit per slice", bold: true },
    { text: `, a reviewer on each slice, at most ${MAX_HELPERS} helpers, stop in ${finish}; pushing follows ${workspace ? `${workspace}'s` : "the workspace's"} instructions.` },
  ];
}

// --- Start pressed: the list again ---

// What changed between the plan the dialog showed and one read at Start: { same, outChanged, gone, added,
// notice }. same: the same slices to build, in the same order (Start goes on); outChanged: with `same`,
// the left-outs or their reasons differ (the dialog writes the message again unless it was edited).
// gone: [{ key, slice, card, word }] for each listed one left out now (word: what the amber row says);
// added: the slices that can be built now. notice: [{ text, bold }] pieces for the box above the footer.
// Rows are told apart by key (two cards can name one slice).
export function startCheck(shown, fresh, { edited = false } = {}) {
  const keys = (p) => (p?.build ?? []).map((x) => x.key ?? low(x.slice));
  const outSig = (p) => (p?.out ?? []).map((x) => `${x.key ?? low(x.slice)}=${x.why}`).sort().join("|");
  if (keys(shown).join(",") === keys(fresh).join(",")) return { same: true, outChanged: outSig(shown) !== outSig(fresh), gone: [], added: [], notice: [] };
  const now = new Set(keys(fresh)), was = new Set(keys(shown));
  const gone = (shown?.build ?? []).filter((x) => !now.has(x.key ?? low(x.slice))).map((x) => {
    const k = x.key ?? low(x.slice);
    const o = (fresh?.out ?? []).find((y) => (y.key ?? low(y.slice)) === k);
    const word = !o ? `${x.card ?? x.slice}'s card is gone since this opened`
      : o.code === "agent" ? `${o.agent} was started on it since this opened`
      : o.code === "done" || o.code === "finished" ? `Moved to ${colLabel(o.column)} since this opened`
      : `${o.reason} (since this opened)`;
    return { key: k, slice: x.slice, card: x.card, word, code: o?.code ?? "gone" };
  });
  const added = (fresh?.build ?? []).filter((x) => !was.has(x.key ?? low(x.slice))).map((x) => x.slice);
  const left = (fresh?.build ?? []).map((x) => x.slice);
  const sentences = [];
  if (gone.length) {
    const lost = gone.filter((g) => g.code === "gone"), kept = gone.filter((g) => g.code !== "gone");
    // A card whose file is gone is in neither list: it isn't "left out", it's gone.
    if (lost.length) sentences.push([{ text: `${andList(lost.map((g) => `${g.slice}'s card`))} ${lost.length === 1 ? "is" : "are"} gone`, bold: true }, { text: ", so nothing has started." }]);
    if (kept.length) {
      const k1 = kept.length === 1;
      sentences.push([{ text: `${andList(kept.map((g) => g.slice))} ${kept.every((g) => g.code === "agent") ? (k1 ? "has an agent now" : "have agents now") : "can't be built now"}`, bold: true },
        { text: `, so ${k1 ? "it's" : "they're"} left out${lost.length ? "" : " and nothing has started"}.` }]);
    }
  }
  if (added.length) {
    sentences.push([{ text: `${andList(added)} can be built now`, bold: true }, { text: `, so ${added.length === 1 ? "it's" : "they're"} added${gone.length ? "" : " and nothing has started"}.` }]);
  }
  // The same slices in another order (the spec read at Start and not at open, a "Depends on" changed).
  if (!gone.length && !added.length) sentences.push([{ text: "The order changed", bold: true }, { text: ", so nothing has started." }]);
  sentences.push([{ text: left.length ? `Press Start again to build ${left.length === 1 ? `${left[0]} alone` : andList(left)}.` : "Nothing is left to build." }]);
  if (edited && gone.length) sentences.push([{ text: `Your edits are kept, so the message still names ${andList(gone.map((g) => g.slice))}: Write it again, or take ${gone.length === 1 ? "it" : "them"} out yourself.` }]);
  const notice = sentences.flatMap((xs, i) => (i ? [{ text: " " }, ...xs] : xs));
  return { same: false, outChanged: true, gone, added, notice };
}

// --- Who builds: "build" in ~/.herdr/settings.jsonc ---
//
// { "build": { "preset": "orchestrator" } } or { "build": { "agent": "codex" } }: who was picked the
// last time a build was started, a preset by its name or an installed agent by its key. The start
// dialog writes it; the Specs gear (later) shows it. The pick's id is the dialog's ("preset:<name>",
// "agent:<key>", startfacts.js).

// A name the pick can keep: any text without control characters or a line break, at most 120 characters
// (it's written with JSON.stringify; a preset is named after its file, "code review.md" too).
const OK_NAME = /^(?=.*\S)[^\u0000-\u001f\u007f]{1,120}$/;
// Whether a pick ("preset:<name>" or "agent:<key>") can be kept at all.
export const buildPickOk = (pick) => { const m = /^(preset|agent):(.+)$/s.exec(String(pick ?? "")); return Boolean(m && OK_NAME.test(m[2])); };

// The file's pick as the dialog's id, or null (unset, not a name this takes). error: not JSONC.
export function parseBuildPick(text) {
  if (text == null || !String(text).trim()) return { pick: null };
  let raw;
  try { raw = JSON.parse(jsoncToJson(String(text).replace(/^﻿/, ""))); } catch (e) { return { pick: null, error: String(e?.message ?? e) }; }
  const b = raw && typeof raw === "object" && raw.build && typeof raw.build === "object" && !Array.isArray(raw.build) ? raw.build : null;
  if (!b) return { pick: null };
  if (typeof b.preset === "string" && OK_NAME.test(b.preset)) return { pick: `preset:${b.preset}` };
  if (typeof b.agent === "string" && OK_NAME.test(b.agent)) return { pick: `agent:${b.agent}` };
  return { pick: null };
}

// The dialog's first pick: the remembered one while it's still offered, else the orchestrator preset,
// else nobody (null: the dialog says "Pick who builds").
export function firstBuildPick(choices, remembered) {
  const list = choices ?? [];
  if (remembered && list.some((c) => c.id === remembered)) return remembered;
  return list.find((c) => c.kind === "preset" && c.name === "orchestrator")?.id ?? null;
}

const BUILD_NOTE = [
  "  // Build slices… on the board: who builds a parent card's slices together, a preset (\"preset\": its",
  "  // name) or an installed agent (\"agent\": its key). The board writes it when a build starts.",
];

// The file's text with "build" set to the pick ("preset:<name>" or "agent:<key>"), its comments and
// every other key kept: an existing block's "preset" and "agent" are set (the one not picked to null),
// a file without one gets it at its top, no file gets a file of its own. Null when it can't be changed
// safely: not JSONC, not an object, "build" or one of its two values isn't a plain value, or the edit
// wouldn't read back as asked with everything else as it was.
export function withBuildPick(text, pick) {
  const m = /^(preset|agent):(.+)$/s.exec(String(pick ?? ""));
  if (!m || !OK_NAME.test(m[2])) return null;
  const want = { preset: m[1] === "preset" ? m[2] : null, agent: m[1] === "agent" ? m[2] : null };
  const out = editBuild(text, want);
  if (out == null) return null;
  const was = text == null || !String(text).trim() ? {} : parsed(text), now = parsed(out);
  if (!was || typeof was !== "object" || Array.isArray(was) || !now || typeof now !== "object" || Array.isArray(now)) return null;
  if (parseBuildPick(out).pick !== pick) return null;
  const { build: wasB, ...restWas } = was, { build: nowB, ...restNow } = now;
  if (JSON.stringify(restWas) !== JSON.stringify(restNow)) return null;
  const others = (o) => Object.fromEntries(Object.entries(o && typeof o === "object" ? o : {}).filter(([k]) => k !== "preset" && k !== "agent"));
  if (JSON.stringify(others(wasB)) !== JSON.stringify(others(nowB))) return null;
  return out;
}

function editBuild(text, want) {
  const keys = ["preset", "agent"];
  const lines = (indent) => keys.map((k) => `${indent}"${k}": ${JSON.stringify(want[k])}`);
  const note = BUILD_NOTE.join("\n");
  if (text == null || !String(text).trim()) return `{\n${note}\n  "build": {\n${lines("    ").join(",\n")}\n  }\n}\n`;
  const s = String(text);
  if (parsed(s) === undefined) return null;
  const b = blankComments(s);
  const root = b.search(/\S/);
  if (root < 0 || b[root] !== "{") return null;
  const block = topBlock(b, "build");
  if (block === "other") return null;
  if (!block) {
    const empty = /^\s*\}/.test(b.slice(root + 1));
    return `${s.slice(0, root + 1)}\n${note}\n  "build": {\n${lines("    ").join(",\n")}\n  }${empty ? "\n" : ",\n"}${s.slice(root + 1)}`;
  }
  let out = s;
  const [open, close] = block;
  const found = [], missing = [];
  for (const k of keys) {
    const has = directKey(b, open, close, k);
    if (!has) { missing.push(k); continue; }
    if (has[2] === "{" || has[2] === "[") return null;
    found.push({ at: open + 1 + has.index, key: has[1], len: has[0].length, value: want[k] });
  }
  for (const f of found.sort((x, y) => y.at - x.at)) out = out.slice(0, f.at) + f.key + JSON.stringify(f.value) + out.slice(f.at + f.len);
  if (missing.length) {
    const empty = /^\s*\}/.test(b.slice(open + 1));
    const add = missing.map((k) => `    "${k}": ${JSON.stringify(want[k])}`).join(",\n");
    out = `${out.slice(0, open + 1)}\n${add}${empty ? "\n  " : ","}${out.slice(open + 1)}`;
  }
  return out;
}

// JSONC helpers, copied from ws-changes' prdrafter.js (itself from settingsfacts.js): comments and
// trailing commas dropped; comments blanked in place; a top-level block found; a block's direct key.
function jsoncToJson(text) {
  let out = "", i = 0, str = false;
  const s = String(text);
  while (i < s.length) {
    const c = s[i], n = s[i + 1];
    if (str) { out += c; if (c === "\\") { out += n ?? ""; i += 2; continue; } if (c === '"') str = false; i++; continue; }
    if (c === '"') { str = true; out += c; i++; continue; }
    if (c === "/" && n === "/") { while (i < s.length && s[i] !== "\n") i++; continue; }
    if (c === "/" && n === "*") { const e = s.indexOf("*/", i + 2); i = e < 0 ? s.length : e + 2; continue; }
    out += c; i++;
  }
  return out.replace(/,(\s*[}\]])/g, "$1");
}
function blankComments(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === "/" && (text[i + 1] === "/" || text[i + 1] === "*")) {
      const line = text[i + 1] === "/";
      const at = line ? text.indexOf("\n", i) : text.indexOf("*/", i + 2);
      const stop = at < 0 ? text.length : line ? at : at + 2;
      out += text.slice(i, stop).replace(/[^\n]/g, " ");
      i = stop - 1;
    } else out += c;
  }
  return out;
}
function topBlock(b, name) {
  const quoted = JSON.stringify(name);
  let depth = 0;
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (c === '"') {
      let j = i + 1;
      while (j < b.length && b[j] !== '"') j += b[j] === "\\" ? 2 : 1;
      if (depth === 1 && b.slice(i, j + 1) === quoted) {
        const m = /^\s*:\s*/.exec(b.slice(j + 1));
        if (m) {
          const open = j + 1 + m[0].length;
          if (b[open] !== "{") return "other";
          let d = 0;
          for (let k = open; k < b.length; k++) {
            if (b[k] === '"') { k++; while (k < b.length && b[k] !== '"') k += b[k] === "\\" ? 2 : 1; }
            else if (b[k] === "{" || b[k] === "[") d++;
            else if ((b[k] === "}" || b[k] === "]") && --d === 0) return [open, k];
          }
          return "other";
        }
      }
      i = j;
    } else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") depth--;
  }
  return null;
}
function depthAt(b, at) {
  let d = 0;
  for (let i = 0; i < at; i++) {
    if (b[i] === '"') { i++; while (i < at && b[i] !== '"') i += b[i] === "\\" ? 2 : 1; }
    else if (b[i] === "{" || b[i] === "[") d++;
    else if (b[i] === "}" || b[i] === "]") d--;
  }
  return d;
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function directKey(b, open, close, key) {
  const re = new RegExp(`("${esc(key)}"\\s*:\\s*)(true|false|null|-?[0-9][0-9.eE+-]*|"(?:[^"\\\\]|\\\\.)*"|\\{|\\[)`, "g");
  const inner = b.slice(open + 1, close);
  for (let m; (m = re.exec(inner));) if (depthAt(inner, m.index) === 0) return m;
  return null;
}
const parsed = (text) => { try { return JSON.parse(jsoncToJson(String(text).replace(/^﻿/, ""))); } catch { return undefined; } };

// The repo a card's folder names, for buildPlan's repoOf: { name, ok }, null with no folder. place:
// the folder as a full path; folders: the workspace's folders, full paths (and where each really is).
export function repoOfPlace(place, folders) {
  if (!place) return null;
  const p = String(place).replace(/[\\/]+$/, "");
  return { name: baseName(p), ok: (folders ?? []).some((f) => String(f ?? "").replace(/[\\/]+$/, "") === p) };
}
