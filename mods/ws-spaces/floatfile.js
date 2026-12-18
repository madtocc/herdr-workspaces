// Opening a file floating over what you're doing, from the mod that asks (ADR "Files opened from
// outside Files float in Files' one-file editor"): Files' editor (ws-files) showing that one file,
// as a window over the layout (from a menu or a screen) or a dialog stacked on the asking one (from
// a dialog). The asking mod opens it itself, so it doesn't need the switcher's sidebar copy.
// Copied as is into every mod that opens a floating file (ws-files' Pop out file too), with floatfacts.js
// beside it; the sync script checks the copies are the same.
import { shared, openOverlay, notify, readTextFile, writeTextFile, home, appHome, settings } from "herdr";
import * as fs from "fs/promises";
import { FLOATING, BROWSER_KEY, windowFor, floatKey, editLine, madeLine, floatSize, browserSize, estimateWindow, tildePath } from "./floatfacts.js";

// The app window's drawable area in px at zoom 1 (Herdr's viewport_size() is window px), or null where
// it can't be read: then the pane headers' right edge stands in (floatfacts estimateWindow).
function appSize() {
  try {
    const v = globalThis.window?.viewport_size?.(), z = Number(settings()?.zoom) > 0 ? Number(settings().zoom) : 1;
    if (v && v.width > 0 && v.height > 0) return { width: v.width / z, height: v.height / z };
  } catch { /* not readable here */ }
  return estimateWindow(shared("workspaces.pane.bounds"));
}

// The Herdr guide's starter (~/.herdr/AGENTS.md when there's none yet): the switcher's guide.md.
export async function guideStarter() {
  return (await readTextFile(`${appHome()}/mods/ws-switcher/guide.md`).catch(() => null)) ?? "# Working in Herdr\n";
}

// Opens `path` floating. kind: "window" (one per file: a file already open in a window brings that
// window forward, in its place, with its unsaved edits and cursor) or "dialog" (stacked on top of the
// asking dialog, which stays as it was). starter: what a file that isn't there yet is made from (a
// string or an async function giving one), create-only; null: a missing file isn't made, a notice
// says so. line: where the cursor goes; left out, under the starter's comment in a file made now
// (madeLine), else the last line of a file that says nothing yet (editLine). Awaits the disk: call it
// from a task that outlives the press (not a popup's row). owner: the asking copy's own id; the editor's
// stamps (shared FLOAT_STAMPS, on each save and on its close) then name it, so the asker can take the
// keyboard back and read again what was saved (floatfacts stampsSeen). mode: what a Markdown or SVG file shows
// ("source" | "preview" | "split"), over what the line would pick (Files' Pop out file keeps the one it showed).
// Returns the overlay's id, or null when nothing opened (the notice said why).
export async function openFloating(path, { kind = "window", starter = null, line, owner = null, mode = null } = {}) {
  if (typeof path !== "string" || !path.startsWith("/")) return null;
  const there = await fs.exists(path).catch(() => true);
  let made = false;
  if (!there) {
    // A toast shows the title on one line, cut: the short words there, the path first in the body.
    if (starter == null) { notify({ title: "That file isn't there", body: `${tildePath(path, home())} · it may have been moved or deleted.`, level: "error" }); return null; }
    try {
      const text = typeof starter === "function" ? await starter() : String(starter);
      await writeTextFile(path, text, null);
      made = true;
    } catch (e) {
      // Made meanwhile (another copy, an agent): it opens as it is.
      if (!(await fs.exists(path).catch(() => false))) {
        notify({ title: "Couldn't make the file", body: `${tildePath(path, home())} · ${String(e?.message ?? e).replace(/^`[^`]*`:\s*/, "")}`, level: "error" });
        return null;
      }
    }
  }
  const at = line !== undefined ? line : (made ? madeLine : editLine)(await readTextFile(path).catch(() => "x"));
  const size = floatSize(kind, appSize());
  const props = { file: path, line: Number.isInteger(at) && at > 0 ? at : null, single: kind === "dialog" ? "dialog" : "window", ...(owner != null ? { owner: String(owner) } : {}),
    ...(["source", "preview", "split"].includes(mode) ? { mode } : {}) };
  if (kind === "dialog") return openOverlay({ mod: "ws-files", kind: "dialog", modal: true, ...size, props });
  // One window per file: the window showing it now (it may have followed a preview link there) is
  // opened again with its own key, which Herdr does in its place, on top.
  const now = Date.now(), reg = shared(FLOATING);
  const key = windowFor(path, reg, now)?.key ?? floatKey(path, reg, now);
  return openOverlay({ mod: "ws-files", kind: "window", key, ...size, props: { ...props, key } });
}

// Files as a whole as a window (floatfacts BROWSER_KEY, browserSize): props as ws-files takes them
// ({ browser: true, space, ws, target }). One window: opened again, Herdr closes the open one and starts
// this one in its place, on top (the closing copy hands its folder, file and draft over). Returns the id.
export function openBrowser(props) {
  return openOverlay({ mod: "ws-files", kind: "window", key: BROWSER_KEY, ...browserSize(appSize()), props: { ...props, browser: true } });
}
