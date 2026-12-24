// The assistant's row, under the workspace's name in the sidebar of every window, as rules with no imports, so node can test
// them: what the row says, the height its block is asked to have, and what the assistant's page goes back to. main.js draws
// the row and asks Herdr. Without an assistant there's no row, and nothing here is ever asked for.
//
//   shared "workspaces.assistant.row"   whether this window has the row (ws-agents then leaves the assistant out of Agents)
//   shared "workspaces.assistant.back"  what its page was opened over: { ws, screen, open }

export const BLOCK = "workspace-switcher"; // the switcher's block in the layout
export const ROW = 32;                     // what the row adds to it, px
export const ROW_KEY = "workspaces.assistant.row", BACK_KEY = "workspaces.assistant.back";
export const NONE = { title: "You have no assistant yet", body: "Make one from an always-on agent's menu, under Agents: Make it your assistant…" };
export const DAMAGED = { title: "Your assistant's file is damaged", body: "It's left as it is. To go on, make an always-on agent your assistant: the damaged file is set aside." };

// The switcher block's px in a layout file's text, or null: no such file or block, or one not sized in px (then it's left alone).
export function blockPx(text) {
  let tree = null;
  try { tree = JSON.parse(String(text ?? "")); } catch { return null; }
  const find = (n) => {
    if (!n || typeof n !== "object") return null;
    if (n.id === BLOCK) return n;
    for (const c of Array.isArray(n.children) ? n.children : []) { const got = find(c); if (got) return got; }
    return null;
  };
  const px = find(tree)?.size?.px;
  return typeof px === "number" && px > 0 ? px : null;
}
// The px to ask for, or null for nothing. filePx: the layout file's; now: the block's; on: there's a row; ours: this window's
// block was made taller for the row, so it's put back once there's none. A height the person gave it is otherwise theirs.
export function blockWant({ filePx, now, on, ours }) {
  if (!filePx || !now || (!on && !ours)) return null;
  const want = on ? filePx + ROW : filePx;
  return want === now ? null : want;
}

// Whether that agent is the assistant, from shared state's copy of who it is.
export const opens = (assistant, ws, agent) => Boolean(assistant?.agent && assistant.ws === ws && assistant.agent === agent);
// The agent a command of the switcher's opens is the assistant: its page opens in the window it's pressed in.
export function opensIt(assistant, name) {
  const m = /^ws-switcher\.show\/agent\/([^/]+)\/([^/]+)/.exec(String(name ?? ""));
  return Boolean(m) && opens(assistant, m[1], m[2]);
}

// What the row says, or null for none: { name, mark, alarm, tip }. mark: how many tasks need the person, or "!" while
// something it reads can't be read (alarm), since what needs them may then be missing.
export function rowOf(assistant) {
  if (!assistant?.agent) return null;
  const n = Number(assistant.counts?.needs) || 0, name = assistant.name || "Assistant", gaps = (assistant.unread ?? []).length;
  const need = n ? `${n} ${n === 1 ? "task needs" : "tasks need"} you` : "";
  const cant = assistant.damaged ? "its tasks file is damaged" : gaps ? `${gaps === 1 ? "a source" : `${gaps} sources`} can't be read` : "";
  return { name, mark: cant ? "!" : n > 99 ? "99+" : n ? String(n) : "", alarm: Boolean(cant), tip: `${name}: ${[need, cant].filter(Boolean).join(", ") || "nothing needs you"}` };
}

// What the page was opened over, kept for going back: the view shown full size (screen; null: the tabs), and which always-on
// agent's page it was, when it was one (open).
export const backOf = (ws, screen, open) => {
  const { asking, ...scr } = screen && (screen.ws ?? null) === ws ? screen : {};
  return { ws, screen: scr.screen ? scr : null, open: scr.screen === "agent" ? open ?? null : null };
};
// Where going back goes: { screen, open }. Another workspace shown since: just closed.
export const backTo = (back, ws, now) => (back && (back.ws ?? null) === ws && back.screen ? { screen: { ...back.screen, at: now }, open: back.open ? { ...back.open, at: now } : null } : { screen: null, open: null });
