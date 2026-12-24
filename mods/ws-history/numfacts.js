// What History shows of a conversation's numbers (scan.js `totals`, and `tree` for a row
// with helpers or sub-agents): the cost on its folded line, the table in its opened row,
// Copy numbers' Markdown, and Compare's two runs side by side with Copy Markdown. Pure:
// only pure siblings, so `node` can test it.

import { tokens, modelLabel, presetOf, titleOf, keyOf } from "./histfacts.js";

const NAMES = { claude: "Claude Code", pi: "Pi", codex: "Codex", antigravity: "Antigravity", grok: "Grok", opencode: "OpenCode" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const cut = (t, n) => { const s = String(t ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s; };

// --- Words for one number ---
// A whole number with its thousands grouped by hand ("1,830,400"): the mod runtime's
// toLocaleString doesn't group.
export const group = (n) => (n == null || !Number.isFinite(Number(n)) ? "—" : String(Math.round(Number(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ","));
// Whether a cost is (in part) an estimate: it gets `~`.
export const estimated = (kind) => kind === "estimated" || kind === "mixed";
// "$3.12", "~$18.42", "—" when there's no cost (a model with no rate).
export function usd(cost, kind = null) {
  if (cost == null || !Number.isFinite(Number(cost))) return "—";
  const [whole, cents] = Number(cost).toFixed(2).split(".");
  return `${estimated(kind) ? "~" : ""}$${group(whole)}.${cents}`;
}
// Working time: "34m", "1h 5m", "<1m" for a few seconds.
export function workText(ms) {
  if (ms == null || !Number.isFinite(Number(ms))) return "—";
  if (ms > 0 && ms < 30000) return "<1m";
  const m = Math.round(ms / 60000);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
}
// Tokens, short ("412k", "28.4M", "0"); "—" for none known.
export const tok = (n) => (n == null ? "—" : tokens(n) || "0");

// What a conversation is called in a tree: as scan.js --tree names it (helper name,
// preset, sub-agent type, else its title).
export const nameOf = (s) => s?.helper?.name || presetOf(s ?? {}) || s?.helper?.preset || s?.sub?.type || cut(titleOf(s ?? {}), 60);

// Why a conversation isn't counted, in a line: "Grok keeps no token counts", or scan's own why.
export function whyText(x) {
  if (x.provider === "grok" || x.provider === "opencode") return `${NAMES[x.provider]} keeps no token counts`;
  return String(x.why ?? "it can't be counted").replace(/^no rate for (.+)$/, (_m, m) => `no rate for ${modelLabel(m)}`);
}
// The same, as a word in brackets: "Grok", "no rate for gpt-x".
const whyWord = (x) => (x.provider === "grok" || x.provider === "opencode" ? NAMES[x.provider] : x.why === "its transcript isn't there" ? "transcript gone" : whyText(x));
const uniq = (list) => [...new Set(list)];

// --- What a row counts ---
// `s`: a row; `rows`: every row, or a function that finds one by its key (the tree's parts
// are looked up there for their agent, model and whether a sub-agent). Null when it counts nothing (Grok, OpenCode, a transcript that
// isn't there): its line shows nothing and its table `—`.
// { tree, totals, parts: [{ key, name, provider, model, self, nums, costKind, inParent, off }],
//   count (conversations in it), notCounted: [{ key, name, provider, model, why }] (no tokens
//   counted, or no cost), estimatedParts: [parts estimated], reportedBy: { agent name: n } }
export function numbersOf(s, rows = []) {
  if (!s) return null;
  const find = typeof rows === "function" ? rows : ((m) => (k) => m.get(k))(new Map(rows.map((r) => [keyOf(r), r])));
  const byKey = { get: (k) => find(k) ?? null };
  if (s.tree?.totals) {
    const conv = s.tree.conversations ?? [];
    const seen = new Set(conv.map((c) => c.key));
    const lookup = (k) => byKey.get(k) ?? null;
    const parts = conv.map((c) => ({ key: c.key, name: c.name, provider: c.provider, model: c.model || lookup(c.key)?.model || "", self: c.key === keyOf(s),
      nums: { in: c.in, cacheWrite: c.cacheWrite, cacheRead: c.cacheRead, out: c.out, calls: c.calls, cost: c.cost, workMs: c.workMs }, costKind: c.costKind, standIns: c.standIns ?? null, inParent: Boolean(c.inParent), sub: Boolean(lookup(c.key)?.readonly) }));
    const off = (s.tree.notCounted ?? []).filter((x) => !seen.has(x.key)).map((x) => {
      const r = lookup(x.key);
      return { key: x.key, name: x.name, provider: r?.provider ?? String(x.key).split("/")[0], model: r?.model ?? "", why: x.why, off: true, sub: Boolean(r?.readonly) };
    });
    const notCounted = (s.tree.notCounted ?? []).map((x) => {
      const p = parts.find((q) => q.key === x.key);
      const r = lookup(x.key);
      return { key: x.key, name: x.name, provider: p?.provider ?? r?.provider ?? String(x.key).split("/")[0], model: p?.model ?? r?.model ?? "", why: x.why };
    });
    const counted = parts.filter((p) => p.nums.cost != null && !p.inParent);
    const reportedBy = {};
    for (const p of counted.filter((q) => q.costKind === "reported")) reportedBy[NAMES[p.provider] ?? p.provider] = (reportedBy[NAMES[p.provider] ?? p.provider] ?? 0) + 1;
    return { tree: true, totals: s.tree.totals, parts: [...parts, ...off], count: parts.length + off.length, notCounted,
      estimatedParts: counted.filter((p) => p.costKind === "estimated"), reportedBy, inParent: parts.some((p) => p.inParent) };
  }
  if (!s.totals) return null;
  const parent = s.parent ? byKey.get(s.parent) : null;
  // A Claude sub-agent ran in its parent's process: a cost Claude Code reported there holds its.
  const inParent = Boolean(s.readonly && s.provider === "claude" && parent?.provider === "claude" && parent.totals?.costKind === "reported");
  const t = s.totals;
  const part = { key: keyOf(s), name: nameOf(s), provider: s.provider, model: s.model || "", self: true,
    nums: { in: t.in, cacheWrite: t.cacheWrite, cacheRead: t.cacheRead, out: t.out, calls: t.calls, cost: t.cost, workMs: t.workMs }, costKind: t.costKind, standIns: t.standIns ?? null, inParent };
  const notCounted = t.cost == null ? [{ key: part.key, name: part.name, provider: s.provider, model: s.model || "", why: `no rate for ${s.model || "its model"}` }] : [];
  return { tree: false, totals: t, parts: [part], count: 1, notCounted, estimatedParts: t.costKind === "estimated" ? [part] : [], reportedBy: t.costKind === "reported" ? { [NAMES[s.provider]]: 1 } : {}, inParent };
}

// The cost on a folded row: { text, tree, tip }, or null (nothing on its line).
export function rowCost(n) {
  if (!n) return null;
  if (n.tree) {
    const est = n.estimatedParts.length, nc = n.notCounted.length;
    const why = [est ? `~ because ${plural(est, "part")} ${est === 1 ? "is" : "are"} estimated` : "",
      nc ? `${nc} ${nc === 1 ? "isn't" : "aren't"} counted (${uniq(n.notCounted.map(whyWord)).join(", ")})` : ""].filter(Boolean).join("; ");
    return { text: usd(n.totals.cost, n.totals.costKind), tree: true,
      tip: `The whole tree: ${plural(n.count, "conversation")}.${why ? ` ${why}.` : ""} Open it for each one's share.` };
  }
  return { text: usd(n.totals.cost, n.totals.costKind), tree: false, tip: costTip(n.parts[0]) };
}

// The cost on a folded row directly from a row, without building the opened row's full parts table.
// Gives the same { text, tree, tip } (or null) as rowCost(numbersOf(s, find)).
export function rowCostOf(s, find = () => null) {
  if (!s) return null;
  if (s.tree?.totals) {
    const conv = s.tree.conversations ?? [];
    const rawNc = s.tree.notCounted ?? [];
    let est = 0;
    const seen = rawNc.length ? new Map() : null;
    for (let i = 0; i < conv.length; i++) {
      const c = conv[i];
      if (seen) seen.set(c.key, c.provider);
      if (c.cost != null && !c.inParent && c.costKind === "estimated") est++;
    }
    let off = 0;
    const ncWords = [];
    for (let i = 0; i < rawNc.length; i++) {
      const x = rawNc[i];
      const prov = seen.get(x.key);
      if (prov === undefined) off++;
      const provider = prov ?? find(x.key)?.provider ?? String(x.key).split("/")[0];
      const w = whyWord({ provider, why: x.why });
      if (!ncWords.includes(w)) ncWords.push(w);
    }
    const count = conv.length + off, nc = rawNc.length;
    const why = [est ? `~ because ${plural(est, "part")} ${est === 1 ? "is" : "are"} estimated` : "",
      nc ? `${nc} ${nc === 1 ? "isn't" : "aren't"} counted (${ncWords.join(", ")})` : ""].filter(Boolean).join("; ");
    return { text: usd(s.tree.totals.cost, s.tree.totals.costKind), tree: true,
      tip: `The whole tree: ${plural(count, "conversation")}.${why ? ` ${why}.` : ""} Open it for each one's share.` };
  }
  if (!s.totals) return null;
  const parent = s.readonly && s.provider === "claude" && s.parent ? find(s.parent) : null;
  const inParent = Boolean(parent?.provider === "claude" && parent.totals?.costKind === "reported");
  const t = s.totals;
  return { text: usd(t.cost, t.costKind), tree: false,
    tip: costTip({ provider: s.provider, model: s.model || "", nums: t, costKind: t.costKind, standIns: t.standIns ?? null, inParent }) };
}

// Whose rates a part was estimated at: its model's, or the stand-in's when the model is too new
// for the rate table (totalfacts.js standIn()).
const ratesOf = (p) => {
  const as = Object.entries(p.standIns ?? {}).find(([m]) => String(p.model ?? "").toLowerCase().startsWith(m))?.[1];
  return modelLabel(as ?? p.model) || "its model";
};
// The models priced as another, in words: "opus-5-7 isn't in the rate table yet, so it's priced as opus-5-6".
const standInWords = (standIns) => Object.entries(standIns ?? {}).map(([m, as]) => `${modelLabel(m)} isn't in the rate table yet, so it's priced as ${modelLabel(as)}`).join("; ");

// One conversation's cost, in words: who reported it, or the rates it was estimated at.
export function costTip(p) {
  const model = modelLabel(p.model) || "its model";
  if (p.nums.cost == null) return `No rate for ${model} in History's rate table, so no cost; its tokens are counted`;
  const said = p.costKind === "reported" ? `Cost ${NAMES[p.provider] ?? "its agent"} reported for this conversation` : [`Estimated from its tokens at ${ratesOf(p)}'s rates`, standInWords(p.standIns)].filter(Boolean).join("; ");
  return p.inParent ? `${said}; already in the cost Claude Code reported for the conversation that started it` : said;
}

// The whole tree's cost, in words (the total's tooltip in an opened row).
export function treeCostTip(n) {
  const by = Object.entries(n.reportedBy).map(([who, k]) => `by ${who} for ${plural(k, "part")}`);
  const est = n.estimatedParts;
  const named = est.slice(0, 3).map((p) => `${p.name}, at ${ratesOf(p)}'s rates`).join("; ") + (est.length > 3 ? "; …" : "");
  const parts = [by.length ? `Reported ${by.join(", ")}` : "", est.length ? `${by.length ? "estimated" : "Estimated"} for ${est.length} (${named})` : ""].filter(Boolean).join(", ");
  const nc = n.notCounted.length;
  const off = nc ? `${uniq(n.notCounted.map(whyWord)).join(" and ")} ${nc === 1 ? "isn't" : "aren't"} counted` : "";
  const sub = n.inParent ? "sub-agents' costs are in the cost reported for the conversation that started them" : "";
  return [parts || "No cost", off, sub].filter(Boolean).join("; ");
}

// --- The opened row's table ---
// Its rows, top to bottom: the whole tree first (a tree), then each conversation; a lone
// conversation, one row with no name. Each { who, note, cells: [in, cache write, cache read,
// out, calls, cost, working time] | null, off (why it isn't counted), tip (the cost's), total,
// muted (a cost already in its parent's) }.
export const COLUMNS = ["In", "Cache write", "Cache read", "Out", "Calls", "Cost", "Working time"];
const cellsOf = (x, kind, inParent = false) => [tok(x.in), tok(x.cacheWrite), tok(x.cacheRead), tok(x.out), group(x.calls), inParent && x.cost != null ? `(${usd(x.cost, kind)})` : usd(x.cost, kind), workText(x.workMs)];
export function tableRows(n) {
  if (!n) return [{ who: "", note: "", cells: COLUMNS.map(() => "—"), off: null, tip: null }];
  if (!n.tree) { const p = n.parts[0]; return [{ who: "", note: "", cells: cellsOf(p.nums, p.costKind, p.inParent), off: null, tip: costTip(p), muted: p.inParent }]; }
  const out = [{ who: "Whole tree", note: plural(n.count, "conversation"), cells: cellsOf(n.totals, n.totals.costKind), off: null, tip: treeCostTip(n), total: true }];
  for (const p of n.parts) {
    if (p.off) out.push({ who: p.name, note: modelLabel(p.model), cells: null, off: `not counted: ${whyText(p)}`, tip: null });
    else out.push({ who: p.name, note: p.self ? "this one" : modelLabel(p.model), cells: cellsOf(p.nums, p.costKind, p.inParent), off: null, tip: costTip(p), muted: p.inParent });
  }
  return out;
}
// The line under a tree's table.
export function tableNote(n) {
  if (!n?.tree) return "";
  const nc = n.notCounted.length; // also a helper whose model has no rate: its row shows `—` for the cost
  return `${nc ? `${nc} not counted. ` : ""}Each helper's own numbers show here; open it for the rest of its facts.`;
}
// What a row that counts nothing says under its `—`s.
export const offNote = (s) => (s.provider === "grok" || s.provider === "opencode" ? `${NAMES[s.provider]} keeps no token counts` : "Its transcript isn't there, so nothing is counted");

// --- Copy numbers ---
const md = (text) => String(text ?? "").replace(/\s+/g, " ").replace(/\|/g, "\\|").trim();
// Why the ones that aren't counted aren't, for the Markdown's last line.
function whySentence(list) {
  const kinds = uniq(list.filter((x) => x.provider === "grok" || x.provider === "opencode").map((x) => NAMES[x.provider]));
  const others = uniq(list.filter((x) => x.provider !== "grok" && x.provider !== "opencode").map(whyText));
  return [kinds.length ? `${kinds.join(" and ")} keep${kinds.length === 1 ? "s" : ""} no token counts` : "", ...others].filter(Boolean).join("; ");
}
// The Markdown Copy numbers puts on the clipboard: a totals line, then a table with one row
// per conversation, then what `~`, `—` and `( )` mean (the ones that apply).
export function numbersMarkdown(s, n) {
  const t = n.totals;
  const est = n.tree ? n.estimatedParts.length : estimated(t.costKind) ? 1 : 0;
  const nc = n.notCounted.length;
  const said = [n.tree && est ? `${plural(est, "part")} estimated` : "", nc ? `${nc} not counted` : ""].filter(Boolean).join(", ");
  const head = `**${md(titleOf(s))}**: ${usd(t.cost, t.costKind)}${said ? ` (${said})` : ""}, ${group(t.in)} in, ${group(t.cacheWrite)} cache write, ${group(t.cacheRead)} cache read, ${group(t.out)} out, ${group(t.calls)} calls, ${workText(t.workMs)} working time`;
  const line = (p) => (p.off ? `| ${md(p.name)} | ${md(modelLabel(p.model)) || "—"} | — | — | — | — | — | — | — |`
    : `| ${md(p.name)} | ${md(modelLabel(p.model)) || "—"} | ${group(p.nums.in)} | ${group(p.nums.cacheWrite)} | ${group(p.nums.cacheRead)} | ${group(p.nums.out)} | ${group(p.nums.calls)} | ${p.inParent && p.nums.cost != null ? `(${usd(p.nums.cost, p.costKind)})` : usd(p.nums.cost, p.costKind)} | ${workText(p.nums.workMs)} |`);
  const anyEst = n.parts.some((p) => !p.off && estimated(p.costKind) && p.nums.cost != null);
  const stand = standInWords(Object.assign({}, ...n.parts.filter((p) => !p.off && p.nums.cost != null).map((p) => p.standIns ?? {})));
  const foot = [anyEst ? `~ estimated from tokens at the model's rates${stand ? `; ${stand}` : ""}.` : "", nc ? `— not counted: ${whySentence(n.notCounted)}.` : "",
    n.inParent ? "( ) already in the cost reported for the conversation that started it." : ""].filter(Boolean).join(" ");
  return [head, "", "| Conversation | Model | In | Cache write | Cache read | Out | Calls | Cost | Working time |", "|---|---|--:|--:|--:|--:|--:|--:|--:|",
    ...n.parts.map(line), ...(foot ? ["", foot] : [])].join("\n");
}

// --- Compare ---
// One run for Compare: a row and what it counts (numbersOf()). `agent`: its agent's name.
// { title, short, who, no (how many aren't counted, words), when, nums, kind, parts }
export function runOf(s, n, agent = "") {
  const d = new Date(s.started || s.updated || 0);
  const when = s.started || s.updated ? `${d.getDate()} ${MONTHS[d.getMonth()]}` : "";
  const t = n.totals;
  const nc = n.notCounted.length;
  // Who did it, for the Markdown: "orchestrator and 4 helpers", "reviewer, 1 helper and 2 sub-agents".
  let crew = "";
  if (n.tree) {
    const rest = n.parts.filter((p) => !p.self);
    const subs = rest.filter((p) => p.sub).length, helpers = rest.length - subs;
    const bits = [helpers ? plural(helpers, "helper") : "", subs ? plural(subs, "sub-agent") : ""].filter(Boolean);
    crew = `${nameOf(s)} and ${bits.join(" and ")}`;
  }
  return { title: md(titleOf(s)), short: cut(titleOf(s), 48), name: nameOf(s), who: n.tree ? `tree of ${n.count}` : [agent, modelLabel(s.model)].filter(Boolean).join(", "),
    crew, no: nc ? `${nc} not counted` : "", noWhy: uniq(n.notCounted.map(whyWord)), when,
    nums: { in: t.in, cacheWrite: t.cacheWrite, cacheRead: t.cacheRead, out: t.out, calls: t.calls, cost: t.cost, workMs: t.workMs }, kind: t.costKind };
}
// The second against the first, in per cent; null against a zero or a number that isn't known.
export function pct(a, b) {
  if (a == null || b == null || !Number.isFinite(Number(a)) || !Number.isFinite(Number(b)) || Number(a) === 0) return null;
  return ((Number(b) - Number(a)) / Number(a)) * 100;
}
// "+169%", "−66%", "0%", "—".
export function pctText(p) {
  if (p == null || !Number.isFinite(p)) return "—";
  const r = Math.round(p);
  return `${r > 0 ? "+" : r < 0 ? "−" : ""}${group(Math.abs(r))}%`;
}
// Compare's lines: [{ label, key, a, b, pc, cost }] (a, b as drawn, short).
export const NUMBERS = [["Tokens in", "in"], ["Cache write", "cacheWrite"], ["Cache read", "cacheRead"], ["Out", "out"], ["Calls", "calls"], ["Cost", "cost"], ["Working time", "workMs"]];
function cellOf(r, k, long = false) {
  const v = r.nums[k];
  if (k === "cost") return usd(v, r.kind);
  if (k === "workMs") return workText(v);
  if (k === "calls" || long) return group(v);
  return tok(v);
}
export function compareRows(r1, r2) {
  return NUMBERS.map(([label, k]) => ({ label, key: k, a: cellOf(r1, k), b: cellOf(r2, k), pc: pctText(pct(r1.nums[k], r2.nums[k])), cost: k === "cost" }));
}
// The line under Compare: what `~` and `—` mean, and what each run doesn't count.
export function compareNote(r1, r2) {
  const est = estimated(r1.kind) || estimated(r2.kind);
  const off = [[r1, 1], [r2, 2]].filter(([r]) => r.no).map(([r, i]) => `${r.no.replace(/ not counted$/, "")} of run ${i}'s conversations ${r.no.startsWith("1 ") ? "isn't" : "aren't"} counted (${r.noWhy.join(", ")}).`);
  return [est ? "~ part of the cost is estimated from tokens." : "", "— against a zero.", ...off].filter(Boolean).join(" ");
}
// The Markdown Copy Markdown puts on the clipboard: one row per number, a column per run and a % column.
export function compareMarkdown(r1, r2) {
  const say = (r, i) => `Run ${i}: ${r.crew ? `${r.who} (${r.crew})` : r.who}${r.when ? `, ${r.when}` : ""}${r.no ? `; ${r.no} (${r.noWhy.join(", ")})` : ""}.`;
  const est = estimated(r1.kind) || estimated(r2.kind);
  return [`| | ${r1.title} | ${r2.title} | % |`, "|---|--:|--:|--:|",
    ...NUMBERS.map(([label, k]) => `| ${label} | ${cellOf(r1, k, true)} | ${cellOf(r2, k, true)} | ${pctText(pct(r1.nums[k], r2.nums[k]))} |`),
    "", `${say(r1, 1)} ${say(r2, 2)} ${est ? "~ estimated from tokens; " : ""}% is run 2 against run 1, — against a zero.`].join("\n");
}

// The row the pick stands on, or null when it's gone or counts nothing now (a wiped row, a
// transcript that went away): the pick ends then, and its bar has numbers to draw otherwise.
// `numsOf` is numbersOf for one row.
export const pickedRowOf = (rows, key, numsOf) => {
  const row = key ? rows.find((x) => keyOf(x) === key) : null;
  return row && numsOf(row) ? row : null;
};

// Whether a row can be one of Compare's runs: it counts something. Else, why not, in words.
export function compareWhyNot(s, pickedKey) {
  if (keyOf(s) === pickedKey) return "That's the run you picked.";
  if (s.tree?.totals) return null; // a row with counted helpers is compared as its tree, whatever its own agent keeps
  if (s.provider === "grok" || s.provider === "opencode") return `${NAMES[s.provider]} keeps no token counts, so it can't be compared.`;
  if (!s.totals) return "Its transcript isn't there, so it can't be compared.";
  return null;
}
