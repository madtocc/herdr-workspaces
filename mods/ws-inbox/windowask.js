// windowask.js: any mod asking about workspace windows (macOS: a workspace shown in a Herdr window of its own,
// ws-switcher's windows.js). Copied byte for byte into ws-agents, ws-inbox, ws-spaces and ws-status
// (scripts/copies.txt): edit it here and copy it over every copy, never one alone. Imports only "herdr".
//
// Shared state (each window's own copies):
//   workspaces.windows      { at, held: { [workspace id]: { key, pending } } }: the workspaces other windows
//                           show, as the switcher's sidebar copy last published it (renewed at least every 5 s)
//   workspaces.window.ask   [{ id, action: "open" | "raise", ws, go?, at }]: asks for the sidebar copy to open a
//                           workspace's window or bring it forward (go: what that window opens), each id once

import { shared, setShared } from "herdr";

export const HELD_KEY = "workspaces.windows";
export const ASK_KEY = "workspaces.window.ask";
// The published map counts this long after it was written (a sidebar copy that stopped: none held).
export const HELD_FRESH_MS = 15000;
// An ask older than this is never run.
export const ASK_MS = 15000;

// The other window that shows workspace `id` ({ key, pending }), else null.
export function heldElsewhere(id) {
  const h = shared(HELD_KEY);
  if (!id || !h || !(Date.now() - Number(h.at) < HELD_FRESH_MS)) return null;
  return h.held?.[id] ?? null;
}

// Ask the sidebar copy to open workspace `ws`'s window, or bring it forward (go: and open that there).
export function askWindow(action, ws, go = null) {
  const now = Date.now();
  const q = (Array.isArray(shared(ASK_KEY)) ? shared(ASK_KEY) : []).filter((a) => a && now - (a.at ?? 0) < ASK_MS);
  setShared(ASK_KEY, [...q, { id: `${now}-${Math.random().toString(36).slice(2, 7)}`, action, ws, ...(go ? { go } : {}), at: now }].slice(-8));
}

// When workspace `ws` isn't this window's and another window shows it: that window opens `go`, once, as its own
// click would, and comes forward (true); this window's view stays. Else false, and the caller opens it here.
export function sendElsewhere(ws, go) {
  if (!ws || ws === (shared("workspaces.active") ?? null) || !heldElsewhere(ws)) return false;
  askWindow("raise", ws, go);
  return true;
}
