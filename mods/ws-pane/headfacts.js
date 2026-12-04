// What an agent pane's header says: its title (the conversation in it, not the program's name) and
// its numbers on the right (model, effort, how full its context is, compactions), shed step by step
// as the header narrows. Rules only, with no imports, so node can test them; main.js draws them.
// The numbers come from ws-agents (shared "workspaces.agents.stats": { address: { app, name, effort,
// used, size, pct, compactions, detail } }, written only when they change, emptied while Agent
// numbers is off); the header reads nothing of its own.

// Herdr 0.1.18's `clean()` (ws-tabs' cleanTitle, ws-agents' clean): drops a status glyph, keeps a
// leading bracket or quote.
export const cleanTitle = (s) => String(s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

// A live title that says no more than "this is Antigravity" (tabfacts.js isGenericAgyTitle, copied
// so this file stands alone; a unit check holds the two together).
export const genericAgy = (live) => !String(live ?? "").trim() || /^(?:google\s+)?(?:antigravity|agy)(?:[\s-]+cli)?(?:\s+v?\d[\w.+-]*)?$/i.test(String(live).trim());
// Whether a pane is Antigravity's (tabfacts.js isAgyAgent).
export const isAgy = (p) => [p?.app, p?.agent, p?.program?.key].some((k) => k === "agy" || k === "antigravity");

// Whether a pane's live terminal title tells something (the tab bar's and the Agents rows' rule): not
// empty, not its terminal's address, not its program's name or key, not a path, not user@host, and for
// Antigravity not one of its generic titles.
export function tellingTitle(p) {
  const prog = p?.program?.name;
  const live = cleanTitle(p?.title);
  // cleanTitle() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test(String(p?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  if (!live || live === p?.terminal || live === prog || path || live.includes("@")) return null;
  if (live.toLowerCase() === String(p?.program?.key ?? "").toLowerCase()) return null;
  if (isAgy(p) && genericAgy(live)) return null;
  return live;
}

// An agent pane's title and where it came from, in this order: the pane's own name (pane.rename);
// the tab's name, when someone named it, the tab has this one pane and the name isn't the program's
// (two agents in a split tab each keep their own); a telling live title; an Antigravity
// conversation's title (`convs`: ws-agents' "workspaces.agents.titles", only while Antigravity runs
// there); else the program's name. `tab`: spaces()' tab entry ({ named, name, panes }).
export function paneTitle(p, tab, convs) {
  const prog = p?.program?.name || "Terminal";
  const own = typeof p?.name === "string" ? p.name.trim() : "";
  if (own) return { text: own, from: "pane", prog };
  const tabName = tab?.named && typeof tab.name === "string" ? tab.name.trim() : "";
  if (tabName && Number(tab.panes ?? 1) === 1 && tabName !== prog) return { text: tabName, from: "tab", prog };
  const live = tellingTitle(p);
  if (live) return { text: live, from: "live", prog };
  const conv = isAgy(p) && typeof convs?.[p?.terminal] === "string" ? convs[p.terminal].trim() : "";
  if (conv) return { text: conv, from: "conversation", prog };
  return { text: prog, from: "program", prog };
}

// The title's tooltip: "<Program> · <title>" when a title took the program's place, the title alone
// when it's cut (`cut`), else none.
export function titleTip(t, cut, detail = null) {
  if (!t) return null;
  const head = t.from !== "program" && t.text !== t.prog ? `${t.prog} · ${t.text}` : cut ? t.text : null;
  // The numbers' detail (the Agents row's tooltip) under it, so it can be read from the title too:
  // the numbers move left or shed while the header's buttons show, and the title stays.
  if (!detail) return head;
  return `${head ?? t.text}\n\n${detail}`;
}

// 38546 -> "39k", 1000000 -> "1M", 1250000 -> "1.3M" (ws-agents' statfacts.js tokens(); a unit check
// holds the two together).
export function tokens(n) {
  if (n == null || !Number.isFinite(n)) return "";
  if (n >= 1e6) return `${(n / 1e6).toFixed(n % 1e6 === 0 ? 0 : 1)}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(Math.round(n));
}

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const word = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);

// One agent's published numbers, checked (shared state may hold anything), or null when there's
// nothing to show: no model, no context number and no compaction (no blank meter, no placeholder).
export function statOf(raw) {
  if (!raw || typeof raw !== "object") return null;
  const s = {
    name: word(raw.name),
    effort: word(raw.effort),
    used: num(raw.used),
    size: num(raw.size) > 0 ? raw.size : null,
    pct: num(raw.pct) != null ? Math.max(0, Math.round(raw.pct)) : null,
    compactions: num(raw.compactions) > 0 ? Math.round(raw.compactions) : 0,
    detail: word(raw.detail),
  };
  return s.name || s.pct != null || s.used != null || s.compactions ? s : null;
}

// The steps the inline numbers shed, richest first, as parts to draw:
//   0  "<Model> · <effort>", the meter, "<pct>%", "<used>/<size>", the compactions
//   1  the same without "<used>/<size>"
//   2  "<Model>", "<pct>%" (or "<used>" with no window size, as Antigravity's), the compactions
//   3  nothing
// Without a window size (Antigravity) "<used>" stands where "<pct>%" would, and stays through step 2.
export function statParts(s, step) {
  if (!s || step >= 3) return null;
  const parts = {};
  if (s.name) parts.model = step <= 1 && s.effort ? `${s.name} · ${s.effort}` : s.name;
  if (s.pct != null) {
    if (step <= 1) parts.meter = s.pct;
    parts.pct = `${s.pct}%`;
    if (step === 0 && s.used != null && s.size) parts.tokens = `${tokens(s.used)}/${tokens(s.size)}`;
  } else if (s.used != null) parts.used = tokens(s.used);
  if (s.compactions > 0) parts.compactions = String(s.compactions);
  return Object.keys(parts).length ? parts : null;
}

// The numbers' text size and the room each piece takes at it, roughly (px at zoom 1, a little over
// so nothing is cut: 6.4 px a character at 11 px, as the Agents rows' statWidth()).
export const STAT_TEXT = 11;
const CH = 6.4;
export const STAT_GAP = 5; // the Agents rows' statLine() gap
export const METER_W = 26;
const COMPACT_ICON = 10;
export function partsWidth(parts) {
  if (!parts) return 0;
  const pieces = [];
  if (parts.model) pieces.push(parts.model.length * CH);
  if (parts.meter != null) pieces.push(METER_W);
  if (parts.pct) pieces.push(parts.pct.length * CH);
  if (parts.used) pieces.push(parts.used.length * CH);
  if (parts.tokens) pieces.push(parts.tokens.length * CH);
  if (parts.compactions) pieces.push(COMPACT_ICON + 2 + parts.compactions.length * CH);
  return Math.ceil(pieces.reduce((a, b) => a + b, 0) + STAT_GAP * Math.max(0, pieces.length - 1));
}

// The header's fixed pieces, px at zoom 1 (main.js draws them at these sizes): its side padding, the
// gap between children, the icon, a button (14 px icon, 3 px padding), each status mark.
export const HEAD = { pad: 10, gap: 8, icon: 14, button: 20 };
export const STATUS_W = { working: 12, blocked: 66, done: 7 };
// The title's room at 12 px medium, roughly, and the least of it the numbers leave it before
// they shed (a longer title is cut past that).
const TITLE_CH = 7;
export const TITLE_MAX = 260;
export const TITLE_KEEP = 96;
export const titleWidth = (text) => Math.min(TITLE_MAX, Math.ceil(String(text ?? "").length * TITLE_CH));

// The richest step whose numbers fit in a header `width` px wide (layout px, at zoom 1) beside its
// icon (`icon`), the title (`title`, its text), the status mark (`status`) and `buttons` hover
// buttons (0 when they're not shown), the title keeping at least TITLE_KEEP px (or all of a shorter
// one). The folder goes first: it only takes what's left. Unknown width: the richest.
export function statStep(s, { width, title = "", icon = true, status = null, buttons = 0 } = {}) {
  if (!s) return 3;
  if (!(width > 0)) return 0;
  const room = roomForStats(width, { title, icon, status, buttons });
  for (let step = 0; step < 3; step++) {
    const parts = statParts(s, step);
    if (parts && partsWidth(parts) <= room) return step;
  }
  return 3;
}

// What's left for the numbers, the gap before them included.
export function roomForStats(width, { title = "", icon = true, status = null, buttons = 0 } = {}) {
  const children = (icon ? 1 : 0) + 2 + (STATUS_W[status] ? 1 : 0) + buttons; // the gaps after the icon, title and folder, the status and each button
  const fixed = HEAD.pad * 2 + (icon ? HEAD.icon : 0) + Math.min(titleWidth(title), TITLE_KEEP)
    + (STATUS_W[status] ?? 0) + buttons * HEAD.button + HEAD.gap * children;
  return width - fixed;
}

// Whether the title is cut: its room is what the header has after everything else, the numbers'
// step included, up to TITLE_MAX.
export function titleCut(title, { width, icon = true, status = null, buttons = 0, statsW = 0 } = {}) {
  const want = Math.ceil(String(title ?? "").length * TITLE_CH);
  if (!(width > 0)) return want > TITLE_MAX;
  const children = (icon ? 1 : 0) + 1 + (STATUS_W[status] ? 1 : 0) + buttons + (statsW ? 1 : 0); // the gaps between them, the folder's included
  const room = width - HEAD.pad * 2 - (icon ? HEAD.icon : 0) - (STATUS_W[status] ?? 0) - buttons * HEAD.button - statsW - HEAD.gap * children;
  return want > Math.min(TITLE_MAX, room);
}

// The context number's color: plain under 70%, a warning from 70%, the blocked color from 85% (the
// Agents list's fullness()). Answers a theme key.
export const fullnessKey = (pct) => (pct >= 85 ? "blocked" : pct >= 70 ? "ansi3" : "muted");
