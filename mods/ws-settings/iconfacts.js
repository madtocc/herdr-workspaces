// iconfacts.js: Settings > App icon's rules and words (no imports, so node can test them).
// The page runs ws-switcher's herdr-ws-icon (status, tiles, set, reset); this file reads its
// answers and says what the page shows. Built to the picked design (scratch notes: option A).

export const TITLE = "App icon";
export const COLOURS = [
  { id: "night", name: "Night" }, { id: "blue", name: "Blue" }, { id: "orange", name: "Orange" },
  { id: "green", name: "Green" }, { id: "violet", name: "Violet" }, { id: "red", name: "Red" },
];
// Herdr's own logo, for its tile when the colours can't be made here (no tiles to show).
export const HERDR_LOGO = "frame/welcome/herdr.png";
export const COLOURS_HEADING = "Herdr in a colour, made here from the installed icon";
export const PUT_BACK = "Put back the original";
export const READING = "Reading…";

// Only pictures the command made may be drawn: a relative path under the app home's data folder.
const SIDEBAR_RE = /^data\/ws-chrome\/app-icon-\d+\.(png|jpe?g)$/;
const TILE_RE = /^data\/ws-settings\/app-icon-tiles\/\d+\/[a-z]+\.png$/;
export const sidebarPath = (p) => (typeof p === "string" && SIDEBAR_RE.test(p) ? p : null);
export const tilePath = (p) => (typeof p === "string" && TILE_RE.test(p) ? p : null);

// herdr-ws-icon's answer ({ code, stdout, stderr } from exec): { value } or { error }.
export function parseAnswer(r) {
  const out = String(r?.stdout ?? "").trim();
  let v = null;
  try { v = out ? JSON.parse(out.split("\n").pop()) : null; } catch { v = null; }
  if (v && typeof v === "object") {
    if (v.ok === false) return { value: v.platform ? v : null, error: String(v.problem || "It didn't work.") };
    return { value: v };
  }
  const err = String(r?.stderr ?? "").trim().split("\n").pop();
  return { value: null, error: err || "herdr-ws-icon didn't answer." };
}

// The status as the page keeps it (unknown fields dropped, paths checked).
export function readStatus(v) {
  if (!v || typeof v !== "object") return null;
  const picks = ["herdr", "own", ...COLOURS.map((c) => c.id)];
  return {
    platform: ["macos", "linux", "windows"].includes(v.platform) ? v.platform : "other",
    pick: picks.includes(v.pick) ? v.pick : "herdr",
    label: typeof v.label === "string" ? v.label : "",
    sidebar: sidebarPath(v.sidebar),
    outside: ["ok", "readonly", "none", "unsupported"].includes(v.outside) ? v.outside : "none",
    where: typeof v.where === "string" ? v.where : "",
    tints: v.tints === true,
  };
}

// `tiles`' answer: { herdr, night, … } of checked paths, or null (no colours here).
export function readTiles(v) {
  const t = v?.tiles;
  if (!t || typeof t !== "object") return null;
  const out = {};
  for (const id of ["herdr", ...COLOURS.map((c) => c.id)]) {
    const p = tilePath(t[id]);
    if (!p) return null;
    out[id] = p;
  }
  return out;
}

// The page's sentence under its title, by platform.
export function intro(platform) {
  if (platform === "windows") return "Pick how Herdr looks in the sidebar. A click changes it.";
  if (platform === "linux") return "Pick how Herdr looks in the sidebar and in launchers. A click changes it.";
  return "Pick how Herdr looks in the sidebar, Finder and the Dock. A click changes it.";
}
export const windowsNote = (platform) => (platform === "windows" ? "On Windows only the sidebar changes." : "");

// The tiles, in order: Herdr, the colours (when they can be made here), your image (when it's
// the pick), then Your image… (Another… once an image of yours is on).
// Each: { id, name, img, on, kind: "herdr" | "colour" | "own" | "pick" }.
export function tilesOf(status, tiles) {
  const s = status ?? { pick: "herdr", label: "", sidebar: null };
  const list = [{ id: "herdr", name: "Herdr", img: tiles?.herdr ?? HERDR_LOGO, on: s.pick === "herdr", kind: "herdr" }];
  if (tiles) for (const c of COLOURS) list.push({ id: c.id, name: c.name, img: tiles[c.id], on: s.pick === c.id, kind: "colour" });
  // A colour picked earlier on a Herdr that can't make them now still shows, from its sidebar copy.
  if (!tiles && s.pick !== "herdr" && s.pick !== "own" && s.sidebar) {
    const c = COLOURS.find((x) => x.id === s.pick);
    if (c) list.push({ id: c.id, name: c.name, img: s.sidebar, on: true, kind: "colour" });
  }
  if (s.pick === "own" && s.sidebar) list.push({ id: "own", name: s.label || "Your image", img: s.sidebar, on: true, kind: "own" });
  list.push({ id: "pick", name: s.pick === "own" ? "Another…" : "Your image…", img: null, on: false, kind: "pick" });
  return list;
}

// The one line under the tiles: where the pick shows. { text, warn }.
// tilde: a function that shortens a path to ~/… for the page.
export function whereLine(status, tilde = (p) => p) {
  const s = status;
  if (!s) return { text: "", warn: false };
  if (s.platform === "windows" || s.outside === "unsupported") return { text: "Shows in the sidebar. The taskbar keeps Herdr's own: it's inside Herdr's program file.", warn: false };
  const outsideWords = s.platform === "linux" ? "launchers" : "Finder and the Dock";
  if (s.outside === "readonly") return { text: `Shows in the sidebar only: ${tilde(s.where)} can't be changed by you, so ${outsideWords} keep Herdr's own.`, warn: true };
  if (s.outside === "none") {
    const why = s.platform === "linux" ? "there's no Herdr launcher (herdr-app.desktop) to change" : s.platform === "macos" ? "this Herdr doesn't run from an app (Herdr.app)" : "this system's app icon can't be changed from here";
    return { text: `Shows in the sidebar only: ${why}.`, warn: s.pick !== "herdr" };
  }
  if (s.platform === "linux") return { text: "Shows in the sidebar now, and in launchers and the dock the next time Herdr starts.", warn: false };
  return { text: "Shows in the sidebar and Finder now, and in the Dock the next time Herdr starts.", warn: false };
}

// What a press on a tile runs: the command's arguments, or null (nothing to do).
// `file` is the picture chosen for Your image….
export function argsFor(tile, status, file) {
  if (!tile) return null;
  if (tile.kind === "herdr") return status?.pick === "herdr" ? null : ["reset"];
  if (tile.kind === "colour") return status?.pick === tile.id ? null : ["set", tile.id];
  if (tile.kind === "pick") return typeof file === "string" && file ? ["set", "--file", file] : null;
  return null; // your image's own tile: already on
}

// The words of a failed action, said from home (~/…).
export function problemText(error, tilde = (p) => p) {
  const e = String(error ?? "").trim();
  if (!e) return "";
  return e.replace(/(\/[^\s:,]+)/g, (p) => tilde(p));
}

// The shared "workspaces.appicon" value the page and the switcher set after a change, which
// the sidebar's logo (ws-chrome) draws at once: { sidebar, pick, at }.
export const sharedValue = (status, now) => ({ sidebar: status?.sidebar ?? null, pick: status?.pick ?? "herdr", at: now });

// The sidebar's logo from the state file's text (ws-chrome reads ~/.herdr/app-icon/state), or null.
export function sidebarFromState(text) {
  const m = String(text ?? "").match(/^sidebar=(.*)$/m);
  return m ? sidebarPath(m[1].trim()) : null;
}
