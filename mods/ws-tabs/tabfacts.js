// The tab bar's "tabs" setting (Settings > Agents, Tab bar: "tabs" in ~/.herdr/settings.jsonc, through
// shared "workspaces.settings") and which tabs the bar leaves out, as rules with no imports so node
// can test them. Copied in ws-tabs (the bar) and ws-agents (which lights the rows of the tab shown when
// the bar leaves it out), with which name an Antigravity row or tab shows (its conversation's title);
// change them together.

// "all": the bar shows every tab. "no-agents": it leaves out a tab whose panes include an agent that
// has a row in the Agents list. Missing, or anything else, is "no-agents" (on by default, for people
// updating too).
export const tabsMode = (settings) => (settings?.tabs === "all" ? "all" : "no-agents");

// Whether the Agents list is in sight to reach the agents: the layout's `agents` block (ws-agents) and
// every block above it shown. The sidebar hidden, or the list's block hidden or gone: not.
export function agentsListShown(root) {
  const path = (node) => {
    if (!node || typeof node !== "object") return null;
    if (node.id === "agents") return [node];
    for (const child of node.children ?? []) {
      const p = path(child);
      if (p) return [node, ...p];
    }
    return null;
  };
  const p = path(root);
  // A block that says what it holds holds ws-agents (another mod there isn't the Agents list).
  const mod = p?.[p.length - 1].content?.mod;
  return Boolean(p) && (mod === undefined || mod === "ws-agents") && p.every((n) => !n.hidden);
}

// The ids of the tabs the bar leaves out: none with "all" or with the Agents list out of sight; else
// every tab an agent with a row is in: in agents() and not in `undrawn` (the addresses ws-agents
// has no place for now (past a long list's cut): shared "workspaces.agents.undrawn"). An agent that hasn't reported a
// status isn't in agents() and has no row, so its tab stays: a terminal is never left with no way to reach it. One
// folded away has a place, under its parent's row or its group's heading, so folding brings no tab into the bar.
export function hiddenTabs(agents, { mode, listShown, undrawn = [] }) {
  if (mode === "all" || !listShown) return new Set();
  const gone = new Set(Array.isArray(undrawn) ? undrawn : []);
  return new Set((agents ?? []).filter((a) => a && !gone.has(a.address)).map((a) => a.tab).filter(Boolean));
}

// The Agents rows lit as "where you are": the focused agent's. With none focused while the shown tab
// is one the bar leaves out (a shell beside its agent has the keyboard), that tab's agents, so
// something always says where you are.
export function litAgents(agents, shownTab, hidden) {
  const list = agents ?? [];
  const focused = list.filter((a) => a?.focused);
  if (focused.length || !shownTab || !hidden?.has(shownTab)) return new Set(focused.map((a) => a.address));
  return new Set(list.filter((a) => a?.tab === shownTab).map((a) => a.address));
}

// --- An Antigravity conversation's title on its row and tab ---
// Antigravity sets no terminal title of its own (Herdr names its tab and row "Antigravity"), so
// ws-agents publishes each one's conversation title (shared "workspaces.agents.titles": { address:
// title }, read by its stats.js), and the Agents rows and the tab bar show it.

// A live title that says no more than "this is Antigravity": none, its name or command, with or
// without "CLI" and a version.
export const isGenericAgyTitle = (live) => !String(live ?? "").trim() || /^(?:google\s+)?(?:antigravity|agy)(?:[\s-]+cli)?(?:\s+v?\d[\w.+-]*)?$/i.test(String(live).trim());

// Whether a pane, agent or terminal is Antigravity's, by what it reports (OSC 7501 app), its kind
// in terminals() or its program: a title kept for a terminal now running another agent isn't used.
export const isAgyAgent = (x) => [x?.app, x?.agent, x?.program?.key].some((k) => k === "agy" || k === "antigravity");

// The label once its conversation's title is known (`conv`): a name the person gave the tab wins
// (named, and not after its program), then a live title that says something (`telling`), then the
// conversation's title; else the label as it was.
export function withConversation(label, { named, name, prog, telling, conv }) {
  const c = typeof conv === "string" ? conv.trim() : "";
  if (!c || telling) return label;
  if (named && name !== prog) return label;
  return c;
}
