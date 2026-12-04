// shapefacts.js: what the board does for Specs (Build 2), as rules `node` can test (main.js reads
// herdr-ws-spec and draws). It imports boardplan.js for how a spec read becomes the plan's spec (specInfoFrom).
//
// - A card's `shape:` line: `first` (shape it into a spec before building) or `skip` (build it as
//   written). No line: the agent decides by the launcher's spec line.
// - A slice card (`spec:` and `slice:`, written by Specs' Create slice cards): its agent is told
//   which spec and slice, the slice's criteria, not to shape it again, and to answer per criterion; and, in place
//   of moving its card by hand, to run herdr-ws-spec spec start and spec done (sliceCardLine).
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
  if (s === "first") return "Its agent shapes it into a spec with you first, asking you the open choices in its terminal, and stops for your approval. The spec's slices then become cards.";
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
// slices }. state: "found"; "off" (Specs is off: say nothing); "gone" (no such spec any more);
// "unknown" (it didn't answer: name the spec, take the criteria from the card).
export function readSpecShow({ code = 1, stdout = "", stderr = "" } = {}) {
  let j = null;
  try { j = JSON.parse(String(stdout ?? "").trim() || "null"); } catch {}
  if (j && j.on === false) return { state: "off" };
  // The found spec as the plan reads it: boardplan.js specInfoFrom, which Specs reads its own answer with too.
  if (code === 0 && j && typeof j.id === "string") return specInfoFrom(j);
  const why = `${j?.error ?? ""} ${j?.why ?? ""} ${stderr ?? ""}`;
  if (code !== 0 && /not[ -]?found|no spec|isn't there|is not there|no such|unknown spec/i.test(why) && !/two specs/i.test(why)) return { state: "gone" };
  return { state: "unknown" };
}

const tilde = (p, home) => (home && p && String(p).startsWith(home + "/") ? `~${String(p).slice(home.length)}` : p);
const one = (s, max = 400) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t; };
const andList = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

const CHECK = "Before you finish, check each of these criteria against what you built and say, per criterion: met, partly, differs or not checked.";

// The paragraphs a slice card's first message gets (criterion 14), from the card's spec: and slice:
// and the spec as read (readSpecShow). [] when Specs is off or the card isn't a slice.
export function sliceLines({ spec, slice, info, home = "" }) {
  const id = String(spec ?? "").trim(), sl = String(slice ?? "").trim();
  if (!id || !info || info.state === "off") return [];
  const which = sl ? `slice ${sl}` : "a slice";
  if (info.state === "gone")
    return [`This card names ${which} of the spec ${id}, which isn't there any more (its branch or folder is gone). Build it from this card as written, and say so when you report.`];
  const found = info.state === "found";
  const title = found && info.title ? ` ${one(info.title, 120)}` : "";
  const file = found && info.file ? ` (its file: ${tilde(info.file, home)})` : "";
  const head = `This card is ${which} of the spec ${id}${title}. Read the spec first: \`herdr-ws-spec spec show ${id}\`${file}. Build only this slice.`;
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

// What a slice card's agent is told about its card at the end of brief(), in place of changing its "status:" line by
// hand: the two commands that keep a slice's card (herdr-ws-spec spec start and spec done). Only with Specs on and
// the spec read; null otherwise, and the card's own status line stays as it was. file: the card's path as shown;
// finish: the finish column as the board writes it ("Review").
export function sliceCardLine({ on, spec, slice, info, file = "", finish = "Review" }) {
  const id = String(spec ?? "").trim(), sl = String(slice ?? "").trim();
  if (!on || !id || !sl || info?.state !== "found") return null;
  return `This task is tracked in ${file}. Its card is kept by two commands: run \`herdr-ws-spec spec start ${id} ${sl}\` in the folder you build in before your first change (it writes the card's branch), have each of the slice's criteria answered with \`herdr-ws-spec spec review\`, then run \`herdr-ws-spec spec done ${id} ${sl}\`: it moves the card to ${finish} once every criterion is answered and none differs. Don't change its "status:" line by hand; if anything is left open, add it under a "## Notes" heading at the end.`;
}

// brief()'s closing line for any card: a slice card's (sliceCardLine), else the card's own status line, as before.
// file: the card's path as shown; start, finish: the columns as the card's status: says them; finishLabel: as shown.
export function cardEndLine({ on, spec, slice, info, file = "", start = "doing", finish = "review", finishLabel = "Review" }) {
  return sliceCardLine({ on, spec, slice, info, file, finish: finishLabel })
    ?? `This task is tracked in ${file}; its status is now "${start}". When you've finished, change its "status:" line to "${finish}" and, if anything is left open, add it under a "## Notes" heading at the end. Leave the other lines between the --- markers as they are.`;
}

// What brief() adds after the card's notes, before its decisions: a slice card's lines, else its
// shape's line. Nothing where Specs is off (on: false).
export function specLines({ on, spec, slice, shape, info, home = "" }) {
  if (!on) return [];
  if (String(spec ?? "").trim()) return sliceLines({ spec, slice, info, home });
  const l = shapeLine(shape);
  return l ? [l] : [];
}

// The card dialog's one line on a slice card: "Slice S3 of Gift subscriptions".
export function sliceRow({ spec, slice, title }) {
  const sl = String(slice ?? "").trim();
  const name = String(title ?? "").trim() || String(spec ?? "").trim();
  return sl ? `Slice ${sl} of ${name}` : `Part of the spec ${name}`;
}
