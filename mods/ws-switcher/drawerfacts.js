// The bottom terminal panel's rules (drawer.js does what they say): pure, so node can test them.
//
// The panel is the layout's `drawer` column, between `center` and `status`: a header block (ws-terminal)
// over `drawer-term`, a block that shows one terminal ({ "terminal": "<address>" }) once bound, and
// ws-terminal's empty placeholder before that. Herdr takes a terminal block out of the layout when its
// terminal ends (exit, a kill), so the slot can be missing: withDrawer() puts it back (SLOT_NODE). Its terminals are core terminals started with --keep and
// no herdr.space / herdr.tab label (so no space or tab takes them), labelled
//   ws.drawer=<bucket>        the workspace's id, "scratch" for Scratch, "_all" in All spaces
//   ws.drawer.name=<label>    the name its tab shows
//   ws.drawer.order=<n>       its place among the bucket's tabs
// Shared "workspaces.terminal.ask" is the queue of asks (askQueue()) the tab bar's main copy takes;
// "workspaces.terminal.state" ({ open, expanded, bucket, active, running, failed }) what it last saw.

export const DRAWER = "drawer";          // the panel's column: hidden while the panel is closed
export const SLOT = "drawer-term";       // the block that shows the bound terminal
export const CENTER = "center";          // the work area above it
export const LABEL = "ws.drawer";
export const NAME = "ws.drawer.name";
export const ORDER = "ws.drawer.order";
export const PLACEHOLDER = Object.freeze({ mod: "ws-terminal", props: { placeholder: true } });
const placeholder = () => ({ ...PLACEHOLDER, props: { ...PLACEHOLDER.props } });
// The slot as the layout ships it, put back after the header when Herdr took it out.
export const slotNode = () => ({ id: SLOT, type: "block", content: placeholder(), background: "background" });
export const ALL = "_all", SCRATCH = "scratch";

// An ask lives this long in the queue; a later look takes nothing older.
export const ASK_TTL = 10000;
const ASK_KEEP = 16;

// The bucket of the shown workspace: its id, "scratch" for Scratch, "_all" for All spaces (no workspace).
export function bucketOf(ws, defs) {
  if (!ws) return ALL;
  const def = (defs ?? []).find((d) => d.id === ws);
  return def?.scratch ? SCRATCH : String(ws);
}

export function findNode(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const c of node.children ?? []) { const f = findNode(c, id); if (f) return f; }
  return null;
}

// Whether the layout has the panel at all (an older workspaces.json doesn't: the toggle says so).
export const hasDrawer = (tree) => findNode(tree, DRAWER)?.type === "column";
export const isOpen = (tree) => { const d = findNode(tree, DRAWER); return Boolean(d) && !d.hidden; };
// Expanded: the panel fills the work area: EXPAND_PX tall, with `center`'s `min` set to 0 so Herdr doesn't
// keep a strip of the view above it (CENTER_MIN as the layout ships it). Hiding `center` instead hangs
// Herdr 0.1.21's window, so it's never hidden.
export const EXPAND_PX = 10000;
export const DEFAULT_PX = 260;
export const CENTER_MIN = 120;
export const isExpanded = (tree) => {
  const c = findNode(tree, CENTER);
  return Boolean(c?.hidden) || c?.min === 0 || (findNode(tree, DRAWER)?.size?.px ?? 0) >= EXPAND_PX;
};
// The px to give the panel back on restore: the one it had before (remembered), else DEFAULT_PX.
export const restorePx = (was) => (Number.isFinite(was) && was > 0 && was < EXPAND_PX ? was : DEFAULT_PX);
// The address the slot shows, or null (the placeholder).
export const boundOf = (tree) => { const c = findNode(tree, SLOT)?.content; return typeof c?.terminal === "string" ? c.terminal : null; };

const orderOf = (t) => { const n = Number(t?.labels?.[ORDER]); return Number.isFinite(n) ? n : Infinity; };
const alive = (t) => t && (t.state == null || t.state === "live");

// A bucket's live panel terminals, in their tab order (then by address, so the order is stable).
export function liveIn(terms, bucket) {
  return (terms ?? []).filter((t) => alive(t) && !String(t.address ?? "").includes("/") && t.labels?.[LABEL] === bucket)
    .sort((a, b) => orderOf(a) - orderOf(b) || String(a.address).localeCompare(String(b.address)));
}

// Whether `address` is a live panel terminal of `bucket`.
export const isLiveIn = (terms, bucket, address) => Boolean(address) && liveIn(terms, bucket).some((t) => t.address === address);

// The order a new terminal of the bucket gets: one past the highest.
export function nextOrder(terms, bucket) {
  const ns = liveIn(terms, bucket).map(orderOf).filter(Number.isFinite);
  return ns.length ? Math.max(...ns) + 1 : 1;
}

// Which terminal opening the panel shows: the one bound when it's still a live one of the bucket, else the
// one the bucket showed last (prefer), else the bucket's first; null: none, so a shell is started.
export function pickTarget(terms, bucket, bound, prefer = null) {
  const live = liveIn(terms, bucket);
  if (bound && live.some((t) => t.address === bound)) return bound;
  if (prefer && live.some((t) => t.address === prefer)) return prefer;
  return live[0]?.address ?? null;
}

// The layout tree with the panel changed: open (shown or hidden), the slot bound to `terminal` (an address)
// or back to the placeholder (terminal: null), and center hidden or not (expanded). Fields not given stay.
// A copy: the tree passed in isn't touched. Null when the tree has no panel.
export function withDrawer(tree, { open, terminal, expanded } = {}) {
  if (!hasDrawer(tree)) return null;
  const next = JSON.parse(JSON.stringify(tree));
  const d = findNode(next, DRAWER), center = findNode(next, CENTER);
  let slot = findNode(next, SLOT);
  if (!slot) { slot = slotNode(); d.children = [...(d.children ?? []), slot]; }
  if (open !== undefined) { if (open) delete d.hidden; else d.hidden = true; }
  if (terminal !== undefined) slot.content = terminal ? { terminal } : placeholder();
  if (expanded !== undefined && center) { if (expanded) center.hidden = true; else delete center.hidden; }
  return next;
}

// One lock for everything that starts or moves panel terminals (the asks the controller does, a run button's
// start): fn(c) runs once the ones before it are done, with no way round it, however long they take.
// view.drawerBusy is true from the first waiting to the last done (a toggle then is dropped, a look waits);
// onIdle runs then. spawn(async (c) => …) runs a task and gives c. Returns what fn returned (or threw).
export function withLock(view, spawn, fn, onIdle = () => {}) {
  view.drawerPending = (view.drawerPending ?? 0) + 1;
  view.drawerBusy = true;
  const done = () => {
    if (--view.drawerPending > 0) return;
    view.drawerBusy = false;
    onIdle();
  };
  const result = (view.drawerLock ?? Promise.resolve()).then(() => new Promise((resolve, reject) => {
    spawn(async (c) => { try { resolve(await fn(c)); } catch (e) { reject(e); } });
  }));
  view.drawerLock = result.then(done, done);
  return result;
}

// The tree with the panel expanded (center's min 0, the panel EXPAND_PX tall) or given back `px` and
// center's `centerMin` (the layout file's own, else CENTER_MIN). A copy; null when the tree has no panel.
export function withExpanded(tree, on, { px = DEFAULT_PX, centerMin = CENTER_MIN } = {}) {
  if (!hasDrawer(tree)) return null;
  const next = JSON.parse(JSON.stringify(tree));
  const d = findNode(next, DRAWER), center = findNode(next, CENTER);
  d.size = { px: on ? EXPAND_PX : px };
  if (center) { center.min = on ? 0 : centerMin; delete center.hidden; }
  return next;
}

// The layout as the package ships it (sync-from-home.sh, check.sh): the panel hidden, the slot the
// placeholder (no terminal address), center shown. Returns the problems with a tree, [] when it's clean.
export function shippedProblems(tree) {
  const out = [];
  if (!hasDrawer(tree)) return [`no "${DRAWER}" column`];
  if (!findNode(tree, SLOT)) return [`no "${SLOT}" block in "${DRAWER}"`];
  const walk = (n) => {
    if (!n || typeof n !== "object") return;
    if (n.content && typeof n.content === "object" && "terminal" in n.content) out.push(`"${n.id}" shows terminal ${JSON.stringify(n.content.terminal)}`);
    (n.children ?? []).forEach(walk);
    (n.floating ?? []).forEach(walk);
  };
  walk(tree);
  if (!findNode(tree, DRAWER).hidden) out.push(`"${DRAWER}" isn't hidden`);
  if (findNode(tree, CENTER)?.hidden) out.push(`"${CENTER}" is hidden`);
  if (findNode(tree, CENTER)?.min === 0) out.push(`"${CENTER}" has min 0 (expanded)`);
  const c = findNode(tree, SLOT).content;
  if (c?.mod !== PLACEHOLDER.mod || c?.props?.placeholder !== true) out.push(`"${SLOT}" isn't the placeholder (${JSON.stringify(PLACEHOLDER)})`);
  return out;
}

// The tree the panel hands layout.set: layout() (the file with the person's clicks: layout.set drops the
// clicks it isn't given, so they're written into the file, as Herdr means it) with what the file says
// itself kept for what must not be pinned there: the root's `theme` (layout() has Herdr's default, which
// written into the file would beat the person's own theme setting) and the size of each FILE_FITTED node (a
// mod fits it from the file's own px: ws-chrome's footer, which would grow by its header on every bind,
// and ws-switcher's block, by the assistant's row).
export const FILE_FITTED = ["sidebar-footer", "workspace-switcher"];
export function fileOwned(tree, file) {
  if (!tree || !file) return tree;
  if ("theme" in file) tree.theme = file.theme; else delete tree.theme;
  for (const id of FILE_FITTED) {
    const n = findNode(tree, id), f = findNode(file, id);
    if (n && f) { if (f.size) n.size = f.size; else delete n.size; }
  }
  return tree;
}

// The shipped form of a live tree (shippedProblems() of it is []).
export function shipped(tree) {
  const next = withDrawer(tree, { open: false, terminal: null, expanded: false });
  const center = next && findNode(next, CENTER);
  if (center?.min === 0) center.min = CENTER_MIN; // an expanded panel's (layout-from-home.mjs puts the package's own back)
  return next;
}

// The labels a new panel terminal gets.
export function labelsFor(bucket, name, order) {
  return { [LABEL]: bucket, [NAME]: String(name ?? "").replace(/[\r\n]/g, " ").trim() || "shell", [ORDER]: String(order) };
}

// What a new shell's tab is called: its folder's name ("~" at home).
export function nameFor(folder, home) {
  const f = String(folder ?? "").replace(/\/+$/, "");
  if (!f || f === String(home ?? "").replace(/\/+$/, "")) return "~";
  return f.split("/").pop() || f;
}

// The argv of `hc run` for a new panel terminal: kept (--keep: back after a crash or a restart), no parent,
// labelled, in `folder`; argv empty: the machine's own shell.
export function runArgs({ folder, labels, argv = [] }) {
  const out = ["run", "--json", "--bg", "--keep", "--no-parent", "--no-notify"];
  if (folder) out.push("--cwd", folder);
  for (const [k, v] of Object.entries(labels ?? {})) out.push("--label", `${k}=${v}`);
  if (argv.length) out.push("--", ...argv);
  return out;
}

// The address `hc run --json` printed, or null.
export function addressFrom(stdout) {
  let out = null;
  try { out = JSON.parse(String(stdout ?? "").trim().split("\n").pop()); } catch { return null; }
  const a = out?.address ?? out?.terminal?.address ?? out?.terminal ?? null;
  return typeof a === "string" && a ? a : null;
}

// Pushes an ask on the queue (as views.js pushAsk does): dropped once ASK_TTL old, the last ASK_KEEP kept.
export function askQueue(queue, ask, now, id) {
  const list = (Array.isArray(queue) ? queue : []).filter((a) => a && typeof a === "object" && now - (a.at ?? 0) < ASK_TTL);
  return [...list, { ...ask, id, at: now }].slice(-ASK_KEEP);
}

// The asks in `queue` not in `seen` (ids from the last look) and fresh; seen null: the first look, which
// takes nothing from before. Returns { take, seen }.
export function takeNew(queue, seen, now) {
  const q = Array.isArray(queue) ? queue : [];
  const was = new Set(seen ?? q.map((a) => a?.id));
  return { take: q.filter((a) => a && !was.has(a.id) && now - (a.at ?? 0) < ASK_TTL), seen: q.map((a) => a?.id) };
}

// What a look at the panel does (the main copy, after a render saw something change): the bound terminal
// is gone (exited, killed, or dead since a restart) while the panel is open, so it shows another live one
// of the bucket, else the panel hides (nothing is started while nobody asked). Returns
// { rebind: address } | { hide: true } | null (nothing to do).
// was: the bucket's tab order at the look before, so a tab that ended gives way to the one after it (else
// the one before), as closing it does.
export function keepPlan({ tree, terms, bucket, prefer = null, was = [] }) {
  if (!hasDrawer(tree) || !isOpen(tree)) return null;
  const bound = boundOf(tree);
  if (bound && isLiveIn(terms, bucket, bound)) return null;
  const live = liveIn(terms, bucket).map((t) => t.address);
  const near = bound ? adjacentOf(was, bound, live) : null;
  const next = near ?? pickTarget(terms, bucket, null, prefer);
  return next ? { rebind: next } : { hide: true };
}

// The tab to show when `address` goes: the next one in `order` that's still live, else the one before.
export function adjacentOf(order, address, live) {
  const ok = new Set(live ?? []);
  const i = (order ?? []).indexOf(address);
  if (i < 0) return null;
  for (let j = i + 1; j < order.length; j++) if (ok.has(order[j]) && order[j] !== address) return order[j];
  for (let j = i - 1; j >= 0; j--) if (ok.has(order[j]) && order[j] !== address) return order[j];
  return null;
}

// The header's tabs: the bucket's live terminals in order, each { address, name, active }.
export function tabsOf(terms, bucket, bound) {
  return liveIn(terms, bucket).map((t) => ({ address: t.address, name: t.labels?.[NAME] || t.foreground?.name || "shell", active: t.address === bound }));
}

// Switching workspaces: what the new bucket's panel does, from what it was left as (mem: { open, active }).
// Open with live terminals → show its last tab (else its first); else hide, starting nothing.
export function switchPlan({ mem, terms, bucket }) {
  if (!mem?.open) return { hide: true };
  const target = pickTarget(terms, bucket, null, mem.active ?? null);
  return target ? { show: target } : { hide: true };
}

// Where a new shell starts when nobody picked a folder, best first (the caller takes the first that's
// there): the folder Files or Changes shows full size (`viewed`), else the last focused terminal or agent
// pane's on this computer (`lastCwd`), else the workspace's one folder, else its root, else home.
export function folderChoices({ viewed = null, lastCwd = null, def = null, home }) {
  const out = [viewed, lastCwd, def?.folders?.length === 1 ? def.folders[0] : null, def?.root || null, home];
  return [...new Set(out.filter((f) => typeof f === "string" && f))];
}

// The folder Files or Changes follows full size (their follow.js rule, kept short): the space it was opened
// in (screen.space), else the shown one; its shown tab's focused terminal, else the one it followed last
// there (follow: shared "workspaces.follow"), else the tab's first. Null when neither is shown, or the space
// is on another machine.
export function viewedFolder({ screen, spaces, panes, follow = {} }) {
  if (!screen || (screen.screen !== "files" && screen.screen !== "changes")) return null;
  const space = (screen.space ? (spaces ?? []).find((s) => s.id === screen.space) : null) ?? (spaces ?? []).find((s) => s.active);
  if (!space || space.machine) return null;
  const tab = space.tabs?.find((t) => t.active)?.id;
  const mine = (panes ?? []).filter((p) => p.tab === tab && p.terminal);
  const pane = mine.find((p) => p.focused) ?? mine.find((p) => p.pane === follow?.[tab]) ?? mine[0];
  return pane?.cwd || space.folder || null;
}

// The + menu's rows: the workspace's folders, its root (when it isn't one of them), Choose….
export function plusRows(def, home) {
  const rows = [];
  const seen = new Set();
  const name = (p) => nameFor(p, home);
  for (const f of def?.folders ?? []) if (f && !seen.has(f)) { seen.add(f); rows.push({ id: `f:${f}`, label: name(f), path: f }); }
  if (def?.root && !seen.has(def.root)) rows.push({ id: "root", label: `${name(def.root)}`, path: def.root, root: true });
  rows.push({ id: "choose", label: "Choose…", choose: true });
  return rows;
}

// The labels that take a panel terminal out of the panel into a tab (Move to tab): the space and a new tab
// id, the panel's own cleared (an empty value removes a label).
export function moveLabels(space, tab) {
  return [`herdr.space=${space}`, `herdr.tab=${tab}`, `${LABEL}=`, `${NAME}=`, `${ORDER}=`];
}

// The state other mods read (shared "workspaces.terminal.state"); equal() says whether to write it again.
export function stateOf({ tree, bucket, terms }) {
  return { open: isOpen(tree), expanded: isExpanded(tree), bucket, active: boundOf(tree), count: liveIn(terms, bucket).length };
}

// Per-bucket memory (localStorage): whether its panel was open and which tab it showed.
export function remember(mem, bucket, { open, active }) {
  const m = mem && typeof mem === "object" ? mem : {};
  const was = m[bucket] ?? {};
  if (was.open === open && was.active === active) return m;
  return { ...m, [bucket]: { open, active: active ?? was.active ?? null } };
}
export const sameState = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
