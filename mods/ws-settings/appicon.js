// Settings > App icon (ws-settings): Herdr's icon in the sidebar and on the app itself (Finder and
// the Dock on macOS, launchers on Linux). Built to the picked design (option A): the page's
// sentence, then a row of tiles (Herdr's own, six colours made on this machine from the installed
// icon, your image once you've picked one, then Your image…), the lit tile being the icon now.
// A click applies at once (Settings has no Save); Herdr's tile and the Put back the original link
// under the tiles go back to Herdr's own. One line under the tiles says where the pick shows.
//
// Everything goes through ws-switcher's herdr-ws-icon (one JSON object per command), run with
// HOME=home() and the app home in cx.spawn, never in render: `status` and `tiles` when the page is
// shown, then `set <colour>`, `set --file <path>` or `reset`. Herdr's exec starts it directly, so
// it finds the Herdr.app it runs from by its parent process (in the sandbox, the copy the sandbox
// runs). After a change it sets shared "workspaces.appicon", which redraws the sidebar's logo.
// The words and rules are in iconfacts.js.

import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { setShared, home, appHome, window, pickFiles } from "herdr";
import { exec } from "./posix.js";
import { TITLE, COLOURS_HEADING, PUT_BACK, READING, parseAnswer, readStatus, readTiles, intro, windowsNote, tilesOf, whereLine, argsFor, problemText, sharedValue } from "./iconfacts.js";

const iconBin = () => `${appHome()}/mods/ws-switcher/bin/herdr-ws-icon`;
const errText = (e) => String(e?.message ?? e);
const tilde = (p) => (typeof p === "string" && p.startsWith(`${home()}/`) ? `~${p.slice(home().length)}` : p);
const TILE_W = 84;

// herdr-ws-icon with Herdr's own home (the sandbox's in the sandbox), its answer parsed.
async function call(args, timeout = 60000) {
  const all = [...args, "--app-home", appHome()];
  const win = window()?.platform === "windows";
  const r = await (win ? exec(iconBin(), all, { timeout }) : exec("env", [`HOME=${home()}`, iconBin(), ...all], { timeout }))
    .catch((e) => ({ code: 1, stdout: "", stderr: errText(e) }));
  return parseAnswer(r);
}

// The page's state, on the window's view (view.wsx.ic). From packageInit, before anything reads.
export function appIconInit(view) {
  view.wsx.ic = {
    status: null, // readStatus of `status` (null until it answers)
    tiles: null, // readTiles of `tiles`: the colours' pictures, or null (none can be made here)
    error: null, // why the last read or press failed
    busy: null, // the tile id whose press is running
    reading: false,
  };
}

// The page was shown (or the window opened on it): what's picked, then the tiles' pictures (made
// once per installed icon, a quarter of a second the first time).
export function appIconShown(view, cx) {
  const ic = view.wsx?.ic;
  if (!ic || ic.reading) return;
  ic.reading = true;
  cx.spawn(async (cx) => {
    const s = await call(["status"], 15000);
    if (s.value) ic.status = readStatus(s.value);
    if (s.error && !ic.busy) ic.error = problemText(s.error, tilde);
    cx.notify();
    if (ic.status?.tints) {
      const t = await call(["tiles"], 30000);
      ic.tiles = readTiles(t.value);
      if (t.error && !ic.error) ic.error = problemText(t.error, tilde);
    } else ic.tiles = null;
    ic.reading = false;
    cx.notify();
  });
}

// A press on a tile: Your image… asks for a file first. The tile shows a spinner while it runs.
function press(view, tile, cx) {
  const ic = view.wsx.ic;
  if (ic.busy || !ic.status) return;
  cx.spawn(async (cx) => {
    let file = null;
    if (tile.kind === "pick") {
      const picked = await pickFiles({ prompt: "Use" }).catch((e) => { ic.error = errText(e); return null; });
      if (!picked || !picked.length) { cx.notify(); return; }
      file = picked[0];
    }
    const args = argsFor(tile, ic.status, file);
    if (!args) return;
    ic.busy = tile.id;
    ic.error = null;
    cx.notify();
    const a = await call(args);
    if (a.value) ic.status = readStatus(a.value);
    ic.error = a.error ? problemText(a.error, tilde) : null;
    ic.busy = null;
    // The sidebar's logo (ws-chrome) draws the new pick at once.
    setShared("workspaces.appicon", sharedValue(ic.status, Date.now()));
    cx.notify();
  });
}

function tileEl(t, view, tile) {
  const ic = view.wsx.ic;
  const busy = ic.busy === tile.id, idle = !ic.busy && Boolean(ic.status);
  const pic = tile.img
    ? div().relative().size(56).flex_none().child(image(tile.img).size(56))
      .when(busy, (el) => el.child(div().absolute().top(19).left(19).child(svg("mods/workspace-chrome/spinner.svg").size(18).text_color(t.foreground).spin(900))))
    : div().size(56).flex_none().flex().items_center().justify_center().rounded(13).border_1().border_dashed().border_color(t.input)
      .text_color(t.muted).child(busy ? svg("mods/workspace-chrome/spinner.svg").size(18).spin(900) : svg("mods/ws-settings/plus.svg").size(20));
  return v_flex().id(`wsx-ic-${tile.id}`).w(TILE_W).flex_none().items_center().gap(5).pt(8).pb(6).px(4).rounded(10).border_1()
    .border_color(tile.on ? t.accent : "#00000000").when(tile.on, (el) => el.bg(t.selected))
    .text_size(11.5).text_color(tile.on ? t.foreground : t.muted)
    .when(idle && !tile.on, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => press(view, tile, cx)))
    .when(!idle && !busy, (el) => el.opacity(ic.busy ? 0.6 : 1))
    .child(pic)
    .child(div().w_full().text_center().truncate().child(tile.name));
}

export function appIconPage(t, view) {
  const ic = view.wsx?.ic ?? { status: null, tiles: null };
  const s = ic.status, platform = s?.platform ?? window()?.platform ?? "macos";
  const note = windowsNote(platform);
  const where = whereLine(s, tilde);
  const tiles = tilesOf(s, ic.tiles);
  return v_flex().id("wsx-ic-page").w_full()
    .child(div().pb(4).text_size(18).font_semibold().text_color(t.foreground).child(TITLE))
    .child(v_flex().pb(14).text_size(12.5).line_height("18px").text_color(t.dim)
      .child(div().child(intro(platform)))
      .when(Boolean(note), (el) => el.child(div().child(note))))
    .when(Boolean(ic.tiles), (el) => el.child(div().pt(6).pb(8).text_size(12).font_semibold().text_color(t.dim).child(COLOURS_HEADING.toUpperCase())))
    .child(h_flex().w_full().flex_wrap().gap(10).children(tiles.map((tile) => tileEl(t, view, tile))))
    .child(div().mt(14).pt(12).border_t(1).border_color(t.border).text_size(12.5).line_height("18px")
      .text_color(where.warn ? t.working : t.muted).child(s ? where.text : READING))
    .when(Boolean(ic.error), (el) => el.child(div().pt(8).text_size(12.5).line_height("18px").text_color(t.blocked).child(ic.error)))
    .when(Boolean(s) && s.pick !== "herdr", (el) => el.child(h_flex().pt(14)
      .child(div().id("wsx-ic-putback").text_size(12.5).text_color(t.muted).underline()
        .when(!ic.busy, (e) => e.cursor_pointer().hover((st) => st.text_color(t.foreground))
          .on_click((_e, cx) => press(view, tiles[0], cx)))
        .child(PUT_BACK))));
}
