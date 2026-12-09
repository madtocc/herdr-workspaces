// Drag and drop between tabs, panes, view pills and the Agents list: the rules, with no imports so
// `node` can test them. A copy is in ws-tabs (the tab bar, the drag overlay and the move runner),
// ws-pane (a pane's header) and ws-agents (the Agents list); keep them equal
// (scripts/sync-from-home.sh checks).
//
// A drag starts where the press was (a tab, a view pill, a pane's header, an agent's row) once the
// pointer has gone THRESHOLD px; that mod sets shared DRAG once and opens ws-tabs' drag overlay (a
// frameless window over the whole app), which follows the pointer, draws where the drop would land
// and does it on release. A live terminal's move is queued (shared MOVE) for the tab bar's main copy,
// which outlives the overlay; a view's goes to the switcher (shared "workspaces.view").
//
// Positions here are layout px (window px over settings().zoom), as the overlay draws in.

export const DRAG = "workspaces.drag";
export const MOVE = "workspaces.move";
export const BOUNDS = "workspaces.pane.bounds";
// How far (layout px) the pointer goes before a press is a drag.
export const THRESHOLD = { tab: 4, pill: 4, pane: 4, agent: 6 };
// The work area's padding and the gap between panes (layouts/workspaces.json's `work-body` and `main`).
export const PAD = 8;
export const GAP = 8;

const num = (n) => typeof n === "number" && Number.isFinite(n);

// A mouse event's bounds ({ x, y, width, height }, or origin and size) as a layout-px box
// { x, y, w, h }, or null.
export function toBox(bounds, zoom = 1) {
  if (!bounds) return null;
  const z = zoom > 0 ? zoom : 1;
  const x = bounds.origin?.x ?? bounds.x, y = bounds.origin?.y ?? bounds.y;
  const w = bounds.size?.width ?? bounds.width ?? bounds.w, h = bounds.size?.height ?? bounds.height ?? bounds.h;
  return [x, y, w, h].every(num) ? { x: x / z, y: y / z, w: w / z, h: h / z } : null;
}

// A window position in layout px.
export const toPoint = (p, zoom = 1) => (p && num(p.x) && num(p.y) ? { x: p.x / (zoom > 0 ? zoom : 1), y: p.y / (zoom > 0 ? zoom : 1) } : null);

// Whether the pointer has gone far enough from the press (both window px) to start a drag.
export function farEnough(from, to, zoom, kind) {
  if (!from || !to) return false;
  const z = zoom > 0 ? zoom : 1;
  return Math.hypot(to.x - from.x, to.y - from.y) / z >= (THRESHOLD[kind] ?? 4);
}

// Two boxes differ by more than eps (any side).
export function boxChanged(a, b, eps = 0.5) {
  if (!a || !b) return a !== b;
  return ["x", "y", "w", "h"].some((k) => !(Math.abs((a[k] ?? NaN) - (b[k] ?? NaN)) <= eps));
}

// Shared BOUNDS with this pane's header box, pruned to the live panes: the new object, or null when
// nothing changed by more than half a pixel (then nothing is written). all: shared BOUNDS; live: the
// pane ids panes() lists now; entry: { tab, x, y, w, h }, or null to drop this pane's.
export function nextBounds(all, pane, entry, live) {
  const was = all && typeof all === "object" ? all : {};
  const alive = new Set(live ?? []);
  const next = {};
  let changed = false;
  for (const [id, e] of Object.entries(was)) {
    if (id === pane) continue;
    if (alive.has(id)) next[id] = e; else changed = true;
  }
  if (entry) {
    const old = was[pane];
    next[pane] = { tab: entry.tab, x: entry.x, y: entry.y, w: entry.w, h: entry.h };
    if (!old || old.tab !== entry.tab || boxChanged(old, entry)) changed = true;
  } else if (was[pane]) changed = true;
  return changed ? next : null;
}

// The box the shown tab's panes fill: right of the sidebar (the tab bar's left), under the tab bar,
// over the status bar, inside the work area's padding. bar: the tab bar's box; win: the window's size
// ({ w, h }); status: the status bar's height (0 when hidden).
export function workBody({ bar, win, status = 28, pad = PAD }) {
  const left = (bar?.x ?? 0) + pad, top = (bar ? bar.y + bar.h : 42) + pad;
  const right = (win?.w ?? 0) - pad, bottom = (win?.h ?? 0) - status - pad;
  return { x: left, y: top, w: Math.max(0, right - left), h: Math.max(0, bottom - top) };
}

// Each pane's box from its header's (headers: [{ pane, x, y, w, h }] of one tab, layout px): its left,
// width and top are its header's; its bottom is the top of the nearest header below it whose span
// overlaps its own, less the gap, else the work body's bottom. With no headers known, one pane fills
// the body (fallback: that pane's id).
export function paneRects(headers, body, gap = GAP, fallback = null) {
  const list = (headers ?? []).filter((h) => h && num(h.x) && num(h.y) && num(h.w));
  if (!list.length) return fallback && body ? [{ pane: fallback, x: body.x, y: body.y, w: body.w, h: body.h }] : [];
  const bottom = body ? body.y + body.h : Math.max(...list.map((h) => h.y + (h.h ?? 0)));
  return list.map((p) => {
    let end = bottom;
    for (const q of list) {
      if (q === p || !(q.y > p.y + 1)) continue;
      const overlap = Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x);
      if (overlap > 1) end = Math.min(end, q.y - gap);
    }
    return { pane: p.pane, x: p.x, y: p.y, w: p.w, h: Math.max(0, end - p.y) };
  });
}

const inside = (r, x, y) => r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;

// The pane under the pointer, or null.
export const paneAt = (rects, x, y) => (rects ?? []).find((r) => inside(r, x, y)) ?? null;

// Where a drop on this pane lands, as Herdr's own pane drag decides (pane_drag.rs drop_zone): the
// nearest edge, and with allowCenter (a pane over another of its tab) the middle half swaps.
// "left" | "right" | "top" | "bottom" | "center", or null off the pane.
export function dropZone(rect, x, y, allowCenter) {
  if (!inside(rect, x, y) || !(rect.w > 0) || !(rect.h > 0)) return null;
  const fx = (x - rect.x) / rect.w, fy = (y - rect.y) / rect.h;
  const [d, edge] = [[fx, "left"], [1 - fx, "right"], [fy, "top"], [1 - fy, "bottom"]].sort((a, b) => a[0] - b[0])[0];
  return allowCenter && d >= 0.25 ? "center" : edge;
}

// The box the overlay lights for a zone: that half of the pane, or all of it for a swap.
export function zoneBox(rect, zone) {
  if (!rect || !zone) return null;
  const { x, y, w, h } = rect;
  if (zone === "left") return { x, y, w: w / 2, h };
  if (zone === "right") return { x: x + w / 2, y, w: w / 2, h };
  if (zone === "top") return { x, y, w, h: h / 2 };
  if (zone === "bottom") return { x, y: y + h / 2, w, h: h / 2 };
  return { x, y, w, h };
}

// "right" and "left" split right, "top" and "bottom" split down; left and top then swap the new pane
// with the one it split, so it lands on that side.
export const splitOf = (edge) => (edge === "top" || edge === "bottom" ? "down" : "right");
export const swapsAfter = (edge) => edge === "left" || edge === "top";
// The edge a picker's direction lands on.
export const edgeOf = (direction) => (direction === "down" ? "bottom" : "right");

// Where in a strip of items ([{ id, x, w }] left to right, as drawn) a drop at x goes: slot i is
// before item i, items.length after the last; barX is where the insertion line is drawn (between
// the two items). Null for an empty strip.
export function stripSlot(items, x) {
  const list = (items ?? []).filter((it) => it && num(it.x) && num(it.w));
  if (!list.length) return null;
  let slot = list.length;
  for (let i = 0; i < list.length; i++) if (x < list[i].x + list[i].w / 2) { slot = i; break; }
  const barX = slot === 0 ? list[0].x - 2 : slot === list.length ? list[list.length - 1].x + list[list.length - 1].w + 1
    : (list[slot - 1].x + list[slot - 1].w + list[slot].x) / 2;
  return { slot, barX, before: list[slot]?.id ?? null, after: list[slot - 1]?.id ?? null };
}

// The item under x (a tab pill's box spans the bar's height), or null.
export const itemAt = (items, x) => (items ?? []).find((it) => num(it.x) && x >= it.x && x < it.x + it.w) ?? null;

// tab.move's index (from 1, where the tab ends up) for a tab at `from` (0-based, in its space's
// tabs) dropped in slot `slot` (before the tab at that 0-based place), or null when it wouldn't move.
export function reorderTabIndex(from, slot) {
  if (!(from >= 0) || !(slot >= 0) || slot === from || slot === from + 1) return null;
  return (slot > from ? slot - 1 : slot) + 1;
}

// A pill list with `key` moved before `before` (null: to the end), or null when nothing changes.
// The list may hold pills not drawn (an add-on off); they keep their places relative to the rest.
export function movePill(list, key, before) {
  const was = Array.isArray(list) ? list : [];
  if (!was.includes(key) || key === before) return null;
  const rest = was.filter((k) => k !== key);
  const at = before == null ? rest.length : rest.indexOf(before);
  if (at < 0) return null;
  const next = [...rest.slice(0, at), key, ...rest.slice(at)];
  return next.every((k, i) => k === was[i]) ? null : next;
}

// A pane's name as its header shows it: its own name, an agent's or shell's program, its title.
export const paneName = (p) => (p ? p.name || ((p.program?.agent || p.program?.shell) && p.program.name) || p.title || p.program?.name || "shell" : "");

// The ghost's words for a drop beside a pane.
export function edgeWords(edge, name) {
  if (edge === "left") return `Split left of ${name}`;
  if (edge === "top") return `Split above ${name}`;
  if (edge === "bottom") return `Split below ${name}`;
  return `Split right of ${name}`;
}

// The machine a terminal address lives on ("vps/t7": vps), null for this computer.
export const machineOf = (address) => (typeof address === "string" && address.includes("/") ? address.split("/")[0] : null);

// world: { panes: panes() ({ pane, tab, terminal, mod, name, title, program }), spaces: spaces()
// ({ id, machine, active, tabs: [{ id, name, named, panes }] }), ledger: shared "workspaces.beside.panes" }.
const tabOf = (world, tab) => {
  for (const s of world?.spaces ?? []) { const c = (s.tabs ?? []).find((x) => x.id === tab); if (c) return { space: s, tab: c }; }
  return null;
};
const paneOf = (world, pane) => (world?.panes ?? []).find((p) => p.pane === pane) ?? null;
const panesIn = (world, tab) => (world?.panes ?? []).filter((p) => p.tab === tab);

// The space's holder (ws-empty-space's hidden tab, holderfacts.js's rule: all its panes are that mod's).
const isHolder = (world, tab) => { const ps = panesIn(world, tab); return ps.length > 0 && ps.every((p) => p.mod === "ws-empty-space"); };

// The pane is its space's last (its holder left out): closing it (or moving it out) would empty the space.
export function lastOfSpace(world, pane) {
  const p = paneOf(world, pane);
  const at = p && tabOf(world, p.tab);
  return Boolean(at) && (at.space.tabs ?? []).filter((c) => !isHolder(world, c.id)).length === 1 && panesIn(world, p.tab).length === 1;
}

// What a drag is, from its payload and the world now: { terminal, pane, tab, space, machine, view, panes }.
export function sourceOf(drag, world) {
  const ledger = world?.ledger ?? {};
  let pane = drag?.paneId ?? null, terminal = drag?.terminal ?? null;
  if (drag?.kind === "tab") {
    const here = panesIn(world, drag.tabId);
    if (here.length === 1) { pane = here[0].pane; terminal = here[0].terminal ?? null; }
    else { pane = null; terminal = null; }
  }
  if (!pane && terminal) pane = (world?.panes ?? []).find((p) => p.terminal === terminal)?.pane ?? null;
  const p = paneOf(world, pane);
  if (p && !terminal) terminal = p.terminal ?? null;
  const tab = p?.tab ?? drag?.tabId ?? null;
  const at = tab ? tabOf(world, tab) : null;
  const machine = terminal ? machineOf(terminal) : at?.space?.machine ?? null;
  return { terminal, pane, tab, space: at?.space?.id ?? null, machine, view: pane ? ledger[pane]?.screen ?? null : null, mod: p?.mod ?? null, panes: tab ? panesIn(world, tab).length : 0 };
}

// What a drop would do: { ok, words, refused, neutral, act } where act says what to do on release:
//   { do: "tab.move", id, index } | { do: "pane.swap", pane, target } | { do: "pill.move", key, before }
//   | { do: "pill.into", key, tab } | { do: "pill.at", key, pane, edge }
//   | { do: "view.at", key, pane, edge, closePane } | { do: "view.full", key, closePane }
//   | { do: "move", terminal, place: "beside", pane, edge, name } | { do: "move", terminal, place: "tab", index, space }
// refused: the reason words, in the blocked color; neutral: a drop that changes nothing (no act).
// target: { kind: "zone", pane, zone } | { kind: "slot", slot, before, after } | { kind: "into", tab }
//   | { kind: "pillslot", before, after } | null. tabs: the shown space's tab ids, in order, with labels
// (tabs: [{ id, label }]) for the words; pills: { [key]: name }.
export function verdict(drag, target, world, { tabs = [], pills = {}, canBeside = true } = {}) {
  const none = { ok: false, words: "", refused: null, neutral: true, act: null };
  if (!drag || !target) return none;
  const refuse = (words) => ({ ok: false, words, refused: words, neutral: false, act: null });
  const quiet = (words) => ({ ok: false, words, refused: null, neutral: true, act: null });
  const ok = (words, act) => ({ ok: true, words, refused: null, neutral: false, act });
  const src = sourceOf(drag, world);
  const labelOf = (id) => tabs.find((c) => c.id === id)?.label ?? "it";
  const active = (world?.spaces ?? []).find((s) => s.active) ?? null;

  if (drag.kind === "pill") {
    if (target.kind === "pillslot") {
      if (target.before === drag.key || target.after === drag.key) return quiet("Already here");
      return ok(target.before ? `Move before ${pills[target.before] ?? target.before}` : `Move after ${pills[target.after] ?? target.after}`,
        { do: "pill.move", key: drag.key, before: target.before ?? null });
    }
    if (!canBeside) return refuse("Different machine");
    if (target.kind === "into") return ok(`Beside ${labelOf(target.tab)}`, { do: "pill.into", key: drag.key, tab: target.tab });
    if (target.kind === "zone") {
      const t = paneOf(world, target.pane);
      return ok(edgeWords(target.zone === "center" ? "right" : target.zone, paneName(t)), { do: "pill.at", key: drag.key, pane: target.pane, edge: target.zone === "center" ? "right" : target.zone });
    }
    return none;
  }

  if (drag.kind === "tab") {
    if (target.kind === "slot") {
      const order = tabs.map((c) => c.id);
      const index = reorderTabIndex(order.indexOf(drag.tabId), target.slot);
      if (index == null) return quiet("Already here");
      return ok(target.before ? `Move before ${labelOf(target.before)}` : `Move after ${labelOf(target.after)}`, { do: "tab.move", id: drag.tabId, index });
    }
    if (target.kind !== "zone") return none;
    const t = paneOf(world, target.pane);
    if (!t) return none;
    if (t.tab === drag.tabId) return refuse("Already its own tab");
    if (src.panes > 1) return refuse("Single-pane tabs only");
    const into = tabOf(world, t.tab);
    if ((src.machine ?? null) !== (into?.space?.machine ?? null)) return refuse("Different machine");
    const edge = target.zone === "center" ? "right" : target.zone;
    if (src.view) return ok(edgeWords(edge, paneName(t)), { do: "view.at", key: src.view, pane: t.pane, edge, closePane: src.pane });
    if (!src.terminal) return refuse("Can't move this pane");
    const tab = tabOf(world, drag.tabId)?.tab;
    return ok(`${edgeWords(edge, paneName(t))} (live)`, { do: "move", terminal: src.terminal, place: "beside", pane: t.pane, edge, name: tab?.named ? tab.name : null });
  }

  if (drag.kind === "pane" || drag.kind === "agent") {
    if (target.kind === "zone") {
      const t = paneOf(world, target.pane);
      if (!t) return none;
      if (t.pane === src.pane) return quiet("Already here");
      const into = tabOf(world, t.tab);
      if ((src.machine ?? null) !== (into?.space?.machine ?? null)) return refuse("Different machine");
      if (target.zone === "center" && src.tab === t.tab && src.pane) return ok(`Swap with ${paneName(t)}`, { do: "pane.swap", pane: src.pane, target: t.pane });
      const edge = target.zone === "center" ? "right" : target.zone;
      if (src.pane && src.tab !== t.tab && lastOfSpace(world, src.pane)) return refuse("Last pane of its space");
      if (src.view) return ok(edgeWords(edge, paneName(t)), { do: "view.at", key: src.view, pane: t.pane, edge, closePane: src.pane });
      if (!src.terminal) return refuse("Can't move this pane");
      return ok(edgeWords(edge, paneName(t)), { do: "move", terminal: src.terminal, place: "beside", pane: t.pane, edge, name: null });
    }
    if (target.kind === "slot") {
      // A view's pane full size closes the pane: never a space's last.
      if (src.view) return src.pane && lastOfSpace(world, src.pane) ? refuse("Last pane of its space")
        : ok("Open full size", { do: "view.full", key: src.view, closePane: src.pane });
      if (!src.terminal) return refuse("Can't move this pane");
      const here = src.space === (active?.id ?? null);
      // A tab's only pane is its own tab already, in its own space; from another space it moves here.
      if (src.pane && src.panes <= 1 && here) return refuse("Already its own tab");
      if ((src.machine ?? null) !== (active?.machine ?? null)) return refuse("Different machine");
      if (src.pane && !here && lastOfSpace(world, src.pane)) return refuse("Last pane of its space");
      const words = !src.pane ? "Open as a tab" : here ? "Detach to new tab" : "Move to new tab";
      return ok(words, { do: "move", terminal: src.terminal, place: "tab", index: target.slot + 1, space: active?.id ?? null });
    }
    return none;
  }
  return none;
}

// The queue of terminal moves (shared MOVE): a short list, newest last, each done once by the tab
// bar's main copy (drainMoves), never later than MOVE_TTL. Like views.js pushAsk.
export const MOVE_KEEP = 32;
export const MOVE_TTL = 15000;
export function pushMove(queue, move, now, id) {
  const list = (Array.isArray(queue) ? queue : []).filter((m) => m && typeof m === "object" && now - (m.at ?? 0) < MOVE_TTL);
  return [...list, { ...move, id, at: now }].slice(-MOVE_KEEP);
}
export function drainMoves(queue, seen, now, ttl = MOVE_TTL) {
  const list = Array.isArray(queue) ? queue.filter((m) => m && typeof m === "object" && typeof m.id === "string") : [];
  const was = new Set(seen ?? []);
  return { run: list.filter((m) => !was.has(m.id) && now - (m.at ?? 0) < ttl && typeof m.terminal === "string"), seen: list.map((m) => m.id) };
}

// The ghost pill's place: below right of the pointer, kept inside the window. size: its estimated
// { w, h }; win: { w, h }.
export function ghostAt(x, y, size, win) {
  const gx = Math.min(x + 14, Math.max(4, (win?.w ?? Infinity) - (size?.w ?? 0) - 4));
  const gy = Math.min(y + 14, Math.max(4, (win?.h ?? Infinity) - (size?.h ?? 0) - 4));
  return { x: Math.max(4, gx), y: Math.max(4, gy) };
}
// The ghost's width, estimated (a mod can't measure text before drawing it): 12.5 px type at about
// 6.9 px a character for the name, 11.5 px at about 6.2 for the words, an icon, gaps and padding.
export const ghostWidth = (name, words) => Math.ceil(10 + 14 + 7 + String(name ?? "").length * 6.9 + (words ? 6 + (String(words).length + 2) * 6.2 : 0) + 12);
