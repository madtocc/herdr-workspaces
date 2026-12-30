// shapefacts.js: what the board does for Specs (Build 2), as rules `node` can test (main.js reads
// herdr-ws-spec and draws). It imports boardplan.js for how a spec read becomes the plan's spec (specInfoFrom).
//
// - A card's `shape:` line: `first` (shape it into a spec before building) or `skip` (build it as
//   written). No line: the agent decides by the launcher's spec line.
// - A spec's card (`spec:`; ADR: a spec is one board card, its slices rows of its `## Slices` table): its agent is
//   told which spec, its slices with their criteria, not to shape it again, and to answer per criterion; and, in
//   place of moving the card or its rows by hand, to run herdr-ws-spec spec start and spec done per slice
//   (sliceCardLine). A card with `slice:` too (one made per slice before) names its slice; it isn't the spec's card.
// - The card dialog's Before building row: three chips writing or removing `shape:`, shown only
//   where Specs is on and the package's spec skill is installed; on a slice card, one line naming
//   the slice instead.
// Where Specs is off nothing here adds a word.

// --- shape: ---

// The card's shape as the board keeps it: "first", "skip" or "" (no line).
import { specInfoFrom } from "./boardplan.js";

export function normShape(v) {
  const s = String(v ?? "").trim().toLowerCase();
  return s === "first" || s === "skip" ? s : "";
}

// Before building's chips, in order: [value, label].
export const SHAPE_CHIPS = [["", "Agent decides"], ["first", "Shape a spec first"], ["skip", "Just build it"]];

// The line under the chips, for the lit one.
export function shapeNote(shape) {
  const s = normShape(shape);
  if (s === "first") return "Its agent shapes it into a spec with you first, asking you the open choices in its terminal, and stops for your approval. Once accepted, this card holds the spec's slices as rows.";
  if (s === "skip") return "Its agent builds it as written, with no spec, even if it looks like a new feature.";
  return "Its agent decides: a new feature is shaped into a spec first, a fix or a small change is built as written.";
}

// What the card's first message adds for its shape (criterion 15), or "".
export function shapeLine(shape) {
  const s = normShape(shape);
  if (s === "skip") return "Build it as written; don't shape it into a spec.";
  if (s === "first") return "Shape this into a spec with the spec skill first, then stop for approval.";
  return "";
}

// --- Is the row shown ---

// A SKILL.md is the package's spec skill when its text names herdr-ws-spec (a person's own skill
// called spec isn't).
export const skillOk = (text) => typeof text === "string" && text.includes("herdr-ws-spec");

// The gate from herdr-ws-spec status --json (null when it couldn't run) and, when status names no
// skills, whether a SKILL.md found on disk is ours: { on, skill, row }. row: Before building shows.
export function specGate(status, skillFromFiles = false) {
  const on = Boolean(status && status.on === true);
  const named = status?.skills && typeof status.skills === "object" ? Boolean(status.skills.spec) : null;
  const skill = named ?? Boolean(skillFromFiles);
  return { on, skill, row: on && skill };
}

// --- A slice card ---

// The answer of herdr-ws-spec spec show <id> --json, read: { state, id, title, file, criteria,
// slices }. state: "found"; "off" (Specs is off: say nothing); "gone" (the command says no such spec is there any more;
// deleted_at when it was deleted in Herdr); "unknown" (it didn't answer, or the spec can't be read just now: name the
// spec, take the criteria from the card).
export function readSpecShow({ code = 1, stdout = "" } = {}) {
  let j = null;
  try { j = JSON.parse(String(stdout ?? "").trim() || "null"); } catch {}
  if (j && j.on === false) return { state: "off" };
  // The found spec as the plan reads it: boardplan.js specInfoFrom, which Specs reads its own answer with too.
  if (code === 0 && j && typeof j.id === "string") return specInfoFrom(j);
  // Only its own word for it: any other failure (the command missing, a folder that can't be read) isn't "not there".
  if (j?.error === "gone") return { state: "gone", ...(j.deleted_at ? { deleted_at: String(j.deleted_at) } : {}) };
  return { state: "unknown" };
}

// The answer of herdr-ws-spec spec info <id>... --json, read: { <id asked>: as readSpecShow gives one }, an entry for
// every id asked. No answer at all (or an id the command left out) is "unknown", never "gone".
export function readSpecInfos({ code = 1, stdout = "" } = {}, ids = []) {
  let j = null;
  try { j = JSON.parse(String(stdout ?? "").trim() || "null"); } catch {}
  const by = new Map((code === 0 && Array.isArray(j?.specs) ? j.specs : []).filter((x) => x && typeof x === "object").map((x) => [String(x.asked), x]));
  const off = Boolean(j && j.on === false);
  return Object.fromEntries(ids.map((id) => {
    const x = by.get(String(id));
    return [id, off ? { state: "off" } : readSpecShow({ code: x && !x.error ? 0 : 1, stdout: JSON.stringify(x ?? null) })];
  }));
}

// read(workspace, ids), never twice at once for a workspace: what is asked while one runs waits for it and shares the
// next one, which reads all the ids asked meanwhile. So a burst of changed files is two reads, and nobody who asks after
// a change gets an answer from before it.
export function oneReadAtATime(read) {
  const turns = new Map();
  const go = (t, ws, ids) => { const p = Promise.resolve(read(ws, ids)).finally(() => { if (t.running === p) t.running = null; }); t.running = p; return p; };
  return (ws, ids) => {
    if (!turns.has(ws)) turns.set(ws, { running: null, next: null, ids: [] });
    const t = turns.get(ws);
    if (!t.running && !t.next) return go(t, ws, ids);
    t.ids = [...new Set([...t.ids, ...ids])];
    t.next ??= t.running.catch(() => {}).then(() => { const all = t.ids; t.ids = []; t.next = null; return go(t, ws, all); });
    return t.next;
  };
}

const tilde = (p, home) => (home && p && String(p).startsWith(home + "/") ? `~${String(p).slice(home.length)}` : p);
const one = (s, max = 400) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t; };
const andList = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

const CHECK = "Before you finish, check each of these criteria against what you built and say, per criterion: met, partly, differs or not checked.";

// The paragraphs a spec's card's first message gets (criterion 14), from the card's spec: (and slice:, on a card made
// per slice before) and the spec as read (readSpecShow). [] when Specs is off or the card names no spec.
export function sliceLines({ spec, slice, info, home = "", rows = null, columns = null, finish = "" }) {
  const id = String(spec ?? "").trim(), sl = String(slice ?? "").trim();
  if (!id || !info || info.state === "off") return [];
  const which = sl ? `slice ${sl} of the spec` : "the board card of the spec";
  if (info.state === "gone")
    return [`This card names ${which} ${id}, which ${info.deleted_at ? "was deleted" : "isn't there any more (its branch or folder is gone)"}. Don't build it from this card: stop, and say so.`];
  const found = info.state === "found";
  const title = found && info.title ? ` ${one(info.title, 120)}` : "";
  const file = found && info.file ? ` (its file: ${tilde(info.file, home)})` : "";
  // The spec's one card: every slice is a row of its Slices table, built in the spec's order. Only the slices left
  // are listed: a slice whose row (rows: the card's table) is in the finish column or after it is built already.
  if (!sl) {
    const cols = (columns ?? []).map((c) => String(c).toLowerCase());
    const fin = cols.indexOf(String(finish ?? "").toLowerCase());
    const rowAt = (s) => {
      const r = (rows ?? []).find((x) => String(x?.slice ?? "").toLowerCase() === s.id.toLowerCase());
      return r ? Math.max(0, cols.indexOf(String(r.status ?? "").toLowerCase())) : -1;
    };
    const built = (s) => fin >= 0 && rowAt(s) >= fin;
    const slices = found ? info.slices.filter((s) => !built(s)) : [];
    const none = found && info.slices.length > 0 && !slices.length;
    const list = slices.map((s) => `- ${s.id}${s.what ? ` ${one(s.what, 160)}` : ""}${s.criteria?.length ? ` (criteria ${s.criteria.join(", ")})` : ""}${s.after?.length ? `, after ${andList(s.after)}` : ""}`);
    const how = none ? "every one's row is already in its finish column or after it, so there is no slice left to build."
      : `build the slices left in the spec's order, each after the slices it waits for${slices.length < (found ? info.slices.length : 0) ? " (the others' rows are in the finish column or after it)" : ""}.`;
    return [`This card is ${which} ${id}${title}. Read the spec first: \`herdr-ws-spec spec show ${id}\`${file}. Its slices are rows of this card's \`## Slices\` table, not cards of their own; ${how}${list.length ? `\n${list.join("\n")}` : ""}`,
      `Don't shape it again. Before you finish each slice, check each of its criteria against what you built and say, per criterion: met, partly, differs or not checked.`];
  }
  const head = `This card is ${which} ${id}${title}. Read the spec first: \`herdr-ws-spec spec show ${id}\`${file}. Build only this slice.`;
  const nums = found ? (info.slices.find((s) => s.id.toLowerCase() === sl.toLowerCase())?.criteria ?? []) : [];
  const crits = nums.map((n) => info.criteria.find((c) => c.n === n) ?? { n, text: "" });
  if (crits.length === 1) {
    const c = crits[0];
    return [`${head} It must meet criterion ${c.n}${c.text ? `: ${one(c.text).replace(/[.\s]+$/, "")}` : " of the spec"}. Don't shape it again. ${CHECK}`];
  }
  if (crits.length > 1) {
    return [
      `${head} It must meet criteria ${andList(crits.map((c) => String(c.n)))}:\n${crits.map((c) => `- ${c.n}. ${c.text ? one(c.text) : "(see the spec)"}`).join("\n")}`,
      `Don't shape it again. ${CHECK}`,
    ];
  }
  return [`${head} Its criteria are the ones the card lists above. Don't shape it again. ${CHECK}`];
}

// What a spec card's agent is told about its card at the end of brief(), in place of changing its "status:" line by
// hand: the two commands that keep the slice's row and the card (herdr-ws-spec spec start and spec done), per slice;
// for a whole spec card, slices are built in the build message's style, and together each repo's are reviewed
// at once (spec review --batch) before one spec done.
// Only with Specs on and the spec read; null otherwise, and the card's own status line stays as it was. file: the
// card's path as shown; finish: the finish column as the board writes it ("Review"). A card made per slice before
// (slice:) names its slice: the commands keep that slice's row on the spec's one card, not this file.
export function sliceCardLine({ on, spec, slice, info, file = "", finish = "Review" }) {
  const id = String(spec ?? "").trim(), sl = String(slice ?? "").trim();
  if (!on || !id || info?.state !== "found") return null;
  const which = sl || "<slice>";
  const where = sl ? `${sl}'s row on the spec's one board card (\`spec start\` makes it when there's none)` : `the slice's row in this card's \`## Slices\` table`;
  return `This task is tracked in ${file}. ${sl ? "The slice" : "Each slice"} is kept by two commands: run \`herdr-ws-spec spec start ${id} ${which}\` in the folder you build in before ${sl ? "your" : "a slice's"} first change (it writes ${where} and the card's branch), have each of the slice's criteria answered with \`herdr-ws-spec spec review\`, then run \`herdr-ws-spec spec done ${id} ${which}\`: it moves the row to ${finish} once every criterion is answered and none differs, and the card once every row is there.${sl ? "" : ` Slices are built in the build style the build message's How names (\`Build style: …\`): one slice at a time, each reviewed before the ones that wait for it, or together, each repo's slices in order on one branch and reviewed once before \`spec done\`: \`herdr-ws-spec spec review ${id} --batch <file>\` answers all of a repo's criteria, and one \`herdr-ws-spec spec done ${id} <slice>...\` ends its slices. A slice that waits for one still being built in another repo starts with \`herdr-ws-spec spec start ${id} <slice> --chain\`, once the contract the two share is settled. The \`spec done\` that finishes the spec also waits for an answer to each of its failure cases: \`herdr-ws-spec spec review ${id} F<n>\`.`} Don't change the card's "status:" line or its rows by hand; if anything is left open, add it under a "## Notes" heading at the end.`;
}

// brief()'s closing line for any card: a spec's card's (sliceCardLine), else the card's own status line, as before.
// file: the card's path as shown; start, finish: the columns as the card's status: says them; finishLabel: as shown.
export function cardEndLine({ on, spec, slice, info, file = "", start = "doing", finish = "review", finishLabel = "Review" }) {
  return sliceCardLine({ on, spec, slice, info, file, finish: finishLabel })
    ?? `This task is tracked in ${file}; its status is now "${start}". When you've finished, change its "status:" line to "${finish}" and, if anything is left open, add it under a "## Notes" heading at the end. Leave the other lines between the --- markers as they are.`;
}

// What brief() adds after the card's notes, before its decisions: a spec's card's lines, else its
// shape's line. Nothing where Specs is off (on: false).
export function specLines({ on, spec, slice, shape, info, home = "", rows = null, columns = null, finish = "" }) {
  if (!on) return [];
  if (String(spec ?? "").trim()) return sliceLines({ spec, slice, info, home, rows, columns, finish });
  const l = shapeLine(shape);
  return l ? [l] : [];
}

// The card dialog's one line on a spec's card: "The card of the spec Gift subscriptions"; on a card made per slice
// before, "Slice S3 of Gift subscriptions"; once the spec was deleted, that.
export function sliceRow({ spec, slice, title, deleted }) {
  if (String(deleted ?? "").trim()) return `Its spec ${String(deleted).trim()} was deleted, so it can't be built.`;
  const sl = String(slice ?? "").trim();
  const name = String(title ?? "").trim() || String(spec ?? "").trim();
  return sl ? `Slice ${sl} of ${name}` : `The card of the spec ${name}`;
}
