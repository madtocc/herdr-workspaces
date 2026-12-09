// The holder: every space of this computer keeps one hidden tab whose only pane is ws-empty-space's
// view, so the space never runs out of tabs. Herdr closes a space when its last tab goes (the tab ×,
// Cmd+W, the pane ×, Cmd+Shift+W, `exit`, a program ending); with the holder there, the space stays and
// shows the holder's empty screen. A space closes only from its own Close (right-click in Spaces).
// No imports, so `node` can test it. The same file in ws-empty-space (its source), ws-tabs (the bar
// copy keeps one per space and hands the screen back), ws-switcher (its runner and counts) and ws-pane.
// dragfacts.js (ws-tabs, ws-pane, ws-agents) has its own one-line isHolder that follows holderTabIds.

export const HOLDER = "ws-empty-space";

// panes: panes() ({ pane, tab, mod, terminal }). The tabs that are holders: every pane in them is the
// holder's (in practice its one pane). Found by this marker, never by `settled` (a finished automation
// run's tab is settled too).
export function holderTabIds(panes) {
  const seen = new Map(); // tab -> all its panes are the holder's so far
  for (const p of panes ?? []) {
    if (!p || typeof p.tab !== "string") continue;
    const mine = p.mod === HOLDER;
    seen.set(p.tab, (seen.get(p.tab) ?? true) && mine);
  }
  return new Set([...seen].filter(([, all]) => all).map(([tab]) => tab));
}

// A space's tabs that aren't its holder: what lists, counts and "the space's last tab" go by.
// holders: holderTabIds(panes) (or the panes themselves).
export function realTabs(space, holders) {
  const h = holders instanceof Set ? holders : holderTabIds(holders);
  return (space?.tabs ?? []).filter((c) => !h.has(c.id));
}

// A tab as Herdr's saved document holds it (the core's "herdr-app" document, which the background
// runner reads: { id, root: a row/column tree of blocks }): whether it's a holder.
export function docTabIsHolder(tab) {
  const blocks = [];
  const walk = (n) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n.children)) n.children.forEach(walk);
    else if (n.content) blocks.push(n.content);
  };
  walk(tab?.root);
  return blocks.length > 0 && blocks.every((c) => c?.mod === HOLDER);
}

// The shown space's screen: { space, holder, alone, show }. holder: its shown tab when that's a holder
// (else null); alone: nothing but holders in the space (its empty screen); show: while it has other
// tabs, the one to show instead (a closed tab can hand Herdr's selection to the holder): the tab before
// it, as Herdr would have picked with no holder there, else the first. Any machine's space.
export function holderScreen(spaces, panes) {
  const space = (spaces ?? []).find((s) => s && s.active) ?? null;
  const shown = space?.tabs?.find((c) => c.active) ?? null;
  const holders = holderTabIds(panes);
  if (!shown || !holders.has(shown.id)) return { space, holder: null, alone: false, show: null };
  const tabs = space.tabs ?? [];
  const rest = tabs.filter((c) => !holders.has(c.id));
  if (!rest.length) return { space, holder: shown, alone: true, show: null };
  const before = tabs.slice(0, tabs.indexOf(shown)).filter((c) => !holders.has(c.id));
  return { space, holder: shown, alone: false, show: (before[before.length - 1] ?? rest[0]).id };
}

// Whether the empty screen, coming up, takes the keyboard. was: focused() from the read before (the
// keyboard's place while the last terminal went): only when it was in that space's work area, a pane of
// that space (its own `space`) or nothing at all, and no full-size screen (Notes, Board, Specs: the
// layout's `screens`) covers the terminals. A terminal with no pane (a layout's terminal block, a
// window's terminal) is elsewhere. focused() knows only Herdr's panes: a mod's own field (a sidebar's
// filter, a dialog) can't be told apart from the pane under it. spaceId: the space showing its empty screen.
export function takesKeyboard({ was, spaceId, screens }) {
  if (screens) return false;
  if (!was) return true;
  if (!was.pane) return !was.terminal;
  return was.space === spaceId;
}

// What the keeper does now, from one fresh read: { create: [spaceId], close: [tabId], unsplit: [paneId],
// move: [{ id, index }], settle: [tabId], unsettle: [tabId], show: tabId | null, asked }. create, close,
// unsplit and move change Herdr's document (once for every window); settle and unsettle are per screen
// (each window's own).
// - Only once this computer's layout is "ready" (before that, spaces() and panes() can be half known
//   and a holder made then would double one already saved); another machine's space only once its own
//   layout is.
// - Only a space of this computer gets a holder made (create). One on another machine that runs this
//   package has its own: it's kept the same way here (last, settled, extras closed, handed back).
// - A space with no holder gets one, asked once: `asked` ({ spaceId: ms }) keeps the spaces asked for
//   until their holder shows up, or for `wait` ms (then it's asked again). A space whose tabs aren't all
//   in panes() yet is left for the next read.
// - A second holder in a space: the extras close; the one with the lowest tab id stays (what every
//   window and machine agrees on: `active` is per screen, so two keepers could close one each).
// - A holder pane sharing its tab with other panes (something split beside it): the holder pane closes,
//   the tab is an ordinary one (unsettled: it was settled as the holder), and the space gets a new holder.
// - The holder is kept last (a tab made while it was shown lands after it) and settled when it isn't the
//   shown tab (Herdr unsettles a tab it shows).
// - show: holderScreen()'s, for the shown space.
export function holderPlan({ spaces, panes, machines, asked, now, wait = 10000 }) {
  const out = { create: [], close: [], unsplit: [], move: [], settle: [], unsettle: [], show: null, asked: {} };
  const ms = (machines ?? []).filter(Boolean);
  const here = ms.find((m) => m.name == null);
  if (!here || here.layout !== "ready") { out.asked = { ...(asked ?? {}) }; return out; }
  const ps = (panes ?? []).filter(Boolean);
  const byTab = new Map();
  for (const p of ps) { if (!byTab.has(p.tab)) byTab.set(p.tab, []); byTab.get(p.tab).push(p); }
  for (const s of spaces ?? []) {
    if (!s || typeof s.id !== "string") continue;
    const local = s.machine == null;
    if (!local && ms.find((m) => m.name === s.machine)?.layout !== "ready") continue;
    const tabs = s.tabs ?? [];
    if (!tabs.length || tabs.some((c) => !byTab.has(c.id))) { if (asked?.[s.id]) out.asked[s.id] = asked[s.id]; continue; }
    const holders = [];
    for (const c of tabs) {
      const mine = byTab.get(c.id);
      const hp = mine.filter((p) => p.mod === HOLDER);
      if (!hp.length) continue;
      if (hp.length === mine.length) holders.push(c);
      else { out.unsplit.push(...hp.map((p) => p.pane)); if (c.settled) out.unsettle.push(c.id); }
    }
    if (!holders.length) {
      if (!local) continue;
      const at = asked?.[s.id];
      if (at && now - at < wait && now >= at) out.asked[s.id] = at;
      else { out.create.push(s.id); out.asked[s.id] = now; }
      continue;
    }
    const keep = holders.reduce((a, c) => (c.id < a.id ? c : a));
    for (const c of holders) if (c !== keep) out.close.push(c.id);
    const rest = tabs.filter((c) => !holders.includes(c));
    if (tabs[tabs.length - 1] !== keep && rest.length) out.move.push({ id: keep.id, index: tabs.length });
    if (!keep.active && !keep.settled) out.settle.push(keep.id);
  }
  out.show = holderScreen(spaces, ps).show;
  return out;
}

// The spaces left with nothing but their holder (every tab listed in panes() and a holder): ids.
// The runner closes the ones it made for its runs (automations.js: its Automations spaces).
export function holderOnly(spaces, panes) {
  const holders = holderTabIds(panes);
  const listed = new Set((panes ?? []).filter(Boolean).map((p) => p.tab));
  return (spaces ?? []).filter((s) => s && (s.tabs ?? []).length > 0
    && s.tabs.every((c) => listed.has(c.id) && holders.has(c.id))).map((s) => s.id);
}
