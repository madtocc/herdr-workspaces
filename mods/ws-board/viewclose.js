// Closing a view shown full size (copied byte for byte into each view's mod: scripts/copies.txt).
// The tab bar's × on the shown view tab (ws-tabs) asks the view to close through shared
// "workspaces.view.close" { id, key, at, taken }. The view's full-size copy takes the ask (takeClose()),
// forgets what it showed (its own reset: an open file, a search, a selection, a pinned folder) and goes back
// to the terminals (leaveView()). One that has to ask first (Files over unsaved edits) takes the ask at once
// and leaves only once it's answered. An ask no copy takes within CLOSE_WAIT ms (no full-size copy running
// that knows it) is done by the bar as a click on the view tab is: the view is hidden as it is.
import { shared, setShared } from "herdr";

export const VIEW_CLOSE = "workspaces.view.close";
export const CLOSE_WAIT = 1500;

// A new ask for the view key ("files", "board"…).
export function askClose(key, now = Date.now()) {
  const ask = { id: `${now}-${Math.random().toString(36).slice(2, 7)}`, key, at: now, taken: 0 };
  setShared(VIEW_CLOSE, ask);
  return ask;
}

// The ask for this view that no copy has taken yet, or null. seen: the id this copy took last.
export function closeAskFor(key, seen = null, now = Date.now()) {
  const a = shared(VIEW_CLOSE);
  if (!a || a.key !== key || a.taken || a.id === seen) return null;
  const age = now - (a.at ?? 0);
  return age >= 0 && age < CLOSE_WAIT ? a : null;
}

// This copy has it: the bar doesn't fall back. Only the ask still there is marked.
export function takeClose(ask, now = Date.now()) {
  const a = shared(VIEW_CLOSE);
  if (a?.id === ask?.id) setShared(VIEW_CLOSE, { ...a, taken: now });
}

// Whether the ask was taken (the bar's fallback looks after CLOSE_WAIT).
export function closeTaken(ask) {
  const a = shared(VIEW_CLOSE);
  return Boolean(a && a.id === ask?.id && a.taken);
}

// Back to the terminals, when this view is still the one shown full size.
export function leaveView(key) {
  if (shared("workspaces.screen")?.screen === key) setShared("workspaces.screen", null);
}
