// ws-chrome: Herdr's `workspace-chrome` (0.1.14) for the sidebar footer, with
// "Automations", "Agent presets" and "Vault" rows above Settings. They open the ws-automations,
// ws-presets and ws-vault screens for the shown workspace. (History was a row here; it opens from
// the tab bar's Views menu now, ws-tabs.) Settings opens our copy of Herdr's Settings window (ws-settings,
// with the package's own sections) instead of app.settings. The brand row is this mod too
// (below).
// Automations and Vault are each left out while its add-on is off in Settings > Features
// (shared "workspaces.settings"), and the footer's block (`sidebar-footer`) is then asked
// to be the height the layout file gives it less 28 px a hidden row (footer.js,
// fitFooter()), so none leaves a hole; with every row shown, the file's height. The file
// (layouts/<shared "layout">.json) is read at start, when the layout changes and every 30 s.
// The three screens open as modal dialogs (`modal: true`): a click beside one doesn't close it.
// The footer folds into one strip of icons (names on hover) and back: open, a "Setup"
// header like the Spaces and Agents ones sits over the rows with a chevron at its right end
// that folds it (the header is HEAD px on top of the layout file's height), and folded, a
// chevron at the strip's end unfolds it. Folded or open is kept in localStorage ("footer.folded"), so it holds across
// restarts and workspaces. A block's height can't be animated, so the rows fade out, the
// block is resized (fitFooter(), to FOLDED px), and the strip fades in; unfolding the same
// way round. In the narrow rail, or with a footer the layout file doesn't size in px, the
// footer doesn't fold (the rail's rows are already icons). The command palette folds and
// unfolds it too ("Fold or unfold the sidebar footer", mod.json; `ws-chrome.fold` for keys.json).
// Without the footer prop it draws the brand row (the layout's `brand` block since Settings > App
// icon; Herdr's own workspace-chrome drew it before): as Herdr's, but its logo is the one picked in Settings >
// App icon. ws-switcher's herdr-ws-icon makes it under the app home (data/ws-chrome/app-icon-<n>.png)
// and records it in ~/.herdr/app-icon/state; a change made in Settings sets shared
// "workspaces.appicon" { sidebar, pick, at }, drawn at once. The state file is read at start and
// every 10 s (a change whose window closed before it answered); nothing picked: Herdr's own logo.
// Automations says "paused" (a dot when there are only icons, its end in the tooltip) while the shown workspace's
// automations are paused: pausefacts.js, from the workspace's def.
// Settings' blue dot: Herdr's own ready update, as Herdr draws it, or a newer Workspaces release (shared
// "workspaces.updates" ready, from the switcher's look) while "updates": { "check" } isn't false in
// ~/.herdr/settings.jsonc (shared "workspaces.settings"): updatefacts.js updateDot(), a copy of the switcher's.

import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, run, props, window, shared, setShared, updates, layout, openOverlay, appHome, home, checking, nextCommand } from "herdr";
import * as fs from "fs/promises";
import { ROWS, FOOTER, footerRows, footerPx, footerWant, keepDivider } from "./footer.js";
import { updateDot } from "./updatefacts.js";
import { pausedNow, pausedWords } from "./pausefacts.js";

const FADE = 120; // ms, the rows fading out before a fold and in after it

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

// The brand row's logo: Herdr's own, or the picture Settings > App icon made (only a path of the
// shape herdr-ws-icon writes, under the app home's data folder).
const HERDR_LOGO = "frame/welcome/herdr.png";
const PICKED_LOGO = /^data\/ws-chrome\/app-icon-\d+\.(png|jpe?g)$/;
const pickedLogo = (p) => (typeof p === "string" && PICKED_LOGO.test(p) ? p : null);
async function readPickedLogo() {
  const text = await fs.readFile(`${home()}/.herdr/app-icon/state`, "utf8").catch(() => "");
  return pickedLogo(String(text).match(/^sidebar=(.*)$/m)?.[1]?.trim());
}

// Whether an add-on is on in Settings > Features (nothing known yet counts as on).
const featureOn = (key) => shared("workspaces.settings")?.features?.[key] !== false;

export default class WorkspaceChrome extends View {
  init(_props, cx) {
    if (checking()) return;
    if (!props()?.footer) return this.initBrand(cx);
    localStorage.removeItem("footer"); // an earlier version's guess at the footer's height
    this.fileFooter = null; // the footer's px in the layout file (null: leave the block alone)
    this.folded = localStorage.getItem("footer.folded") === "1";
    this.alpha = 1; // the rows' opacity: 0 while a fold fades them out
    // The palette's "Fold or unfold the sidebar footer" (mod.json) sends `ws-chrome.fold`.
    cx.spawn(async (cx) => {
      for (;;) {
        if ((await nextCommand()) === "fold" && !narrow() && this.fileFooter) this.toggleFold(cx);
      }
    });
    this.readFooter(cx);
    cx.timer.every(2000, (cx) => {
      if ((shared("layout") ?? null) !== this.footerFor || Date.now() - this.footerAt > 30000) this.readFooter(cx);
      if (this.pauseUntil && Date.now() >= this.pauseUntil) { this.pauseUntil = null; cx.notify(); } // it ends by the clock
    });
  }

  // The brand row: the picked logo from the state file now and every 10 s (shared
  // "workspaces.appicon", set by Settings, wins when it is newer than the last read).
  initBrand(cx) {
    this.logo = null; // the state file's logo (null: Herdr's own)
    this.logoAt = 0; // when it was read
    const read = (cx) => cx.spawn(async (cx) => {
      const logo = await readPickedLogo();
      this.logoAt = Date.now();
      if (logo !== this.logo) { this.logo = logo; cx.notify(); }
    });
    read(cx);
    cx.timer.every(10000, read);
  }
  brandLogo() {
    const a = shared("workspaces.appicon");
    if (a && typeof a.at === "number" && a.at > (this.logoAt ?? 0)) return pickedLogo(a.sidebar) ?? HERDR_LOGO;
    return this.logo ?? HERDR_LOGO;
  }

  // The footer's px as the shown layout's file has it (Herdr's layout() has the size
  // with clicks applied, so the file is read). A file being written reads as null for a
  // moment: the block is left as it is until the next read.
  readFooter(cx) {
    const name = shared("layout") ?? null;
    this.footerFor = name;
    this.footerAt = Date.now();
    cx.spawn(async (cx) => {
      const text = name && /^[\w.-]+$/.test(name)
        ? await fs.readFile(`${appHome()}/layouts/${name}.json`, "utf8").catch(() => null) : null;
      const px = footerPx(text);
      if (px !== this.fileFooter) { this.fileFooter = px; cx.notify(); }
    });
  }

  // The footer block at the file's height less the room of `hidden` rows (footer.js). A
  // size set this way is a click (layouts/.state), not a change to the layout file. Until
  // our own resize lands it isn't asked for again.
  fitFooter(hidden, folded, header) {
    const now = find(layout(), FOOTER)?.size?.px;
    const want = footerWant(this.fileFooter, hidden, folded, header);
    if (!now || !want || now === want) return;
    if (this.sizing?.px === want && Date.now() < this.sizing.until) return;
    this.sizing = { px: want, until: Date.now() + 1000 };
    run("layout.resize", { id: FOOTER, px: want });
  }
  // Fade the rows out, fold or unfold (the next render resizes the block), fade back in.
  toggleFold(cx) {
    if (this.folding) return;
    this.folding = true;
    this.alpha = 0;
    cx.notify();
    cx.timer.after(FADE, (cx) => {
      const before = find(layout(), FOOTER)?.size?.px;
      this.folded = !this.folded;
      this.holdDivider(before, this.wantNow());
      localStorage.setItem("footer.folded", this.folded ? "1" : "0");
      cx.notify();
      // A beat for the resize to land, so the new rows don't fade in clipped.
      cx.timer.after(40, (cx) => { this.alpha = 1; this.folding = false; cx.notify(); });
    });
  }
  // The footer's px for what's shown now (what fitFooter() will ask for).
  wantNow() {
    const hidden = ROWS.length - footerRows(featureOn).length;
    return footerWant(this.fileFooter, hidden, this.folded, !this.folded);
  }

  // Keep the line between Spaces and Agents where it is across a fold (keepDivider(), from
  // Spaces' height as ws-spaces shares it). The footer is resized in the same tick as Agents'
  // weight, so no frame shows the lists split the old way at the new height.
  holdDivider(before, after) {
    if (!before || !after || before === after) return;
    const sp = find(layout(), "spaces")?.size?.weight, ag = find(layout(), "agents")?.size?.weight;
    const weight = keepDivider(shared("sidebar.spaces.px"), before - after, sp, ag);
    if (!weight) return;
    this.sizing = { px: after, until: Date.now() + 1000 };
    run("layout.resize", { id: FOOTER, px: after });
    run("layout.resize", { id: "agents", weight });
  }
  button(id, label, action) {
    const t = theme();
    return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action).child(label);
  }
  render() {
    const t = theme();
    const collapsed = narrow();
    if (props()?.footer) {
      const shown = footerRows(featureOn);
      const workspace = () => shared("workspaces.active") ?? null;
      const now = Date.now(), pause = (shared("workspaces.defs") ?? []).find((d) => d.id === workspace())?.paused ?? null, paused = pausedNow(pause, now);
      this.pauseUntil = paused ? pause.until : null;
      const words = paused ? pausedWords(pause, now) : null;
      const items = [
        shown.includes("automations") && { id: "automations", icon: "mods/ws-automations/automations.svg", label: "Automations",
          ...(paused ? { mark: "paused", tip: `Automations: ${words[0].toLowerCase()}${words.slice(1)}` } : {}),
          action: () => openOverlay({ mod: "ws-automations", kind: "dialog", modal: true, width: 940, height: 680, props: { workspace: workspace() } }) },
        { id: "presets", icon: "presets", label: "Agent presets",
          action: () => openOverlay({ mod: "ws-presets", kind: "dialog", modal: true, width: 900, height: 640, props: { workspace: workspace() } }) },
        shown.includes("vault") && { id: "vault", icon: "vault", label: "Secrets",
          action: () => openOverlay({ mod: "ws-vault", kind: "dialog", modal: true, width: 940, height: 680, props: { workspace: workspace() } }) },
        { id: "settings", icon: "settings", label: "Settings", dot: Boolean(updates().app.ready) || updateDot(shared("workspaces.updates"), shared("workspaces.settings")), action: () => run("mod.open", { name: "ws-settings" }) },
        { id: "machine", icon: "plus", label: "Add machine", dim: true, action: () => run("mod.open", { name: "machine-add" }) },
      ].filter(Boolean);
      const canFold = !collapsed && Boolean(this.fileFooter);
      const folded = canFold && this.folded;
      this.fitFooter(ROWS.length - shown.length, folded, canFold && !folded);
      const icon = (path) => svg(path.includes("/") ? path : `mods/ws-chrome/${path}.svg`).size(14);
      const ready = div().size(6).rounded_full().bg(t.accent);
      const held = () => div().size(6).rounded_full().bg(t.working).absolute().top(5).right(6);
      const chevron = (id, path, label) => div().id(id).size(22).flex_none().flex().items_center().justify_center().rounded(6)
        .text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer().tooltip(label)
        .on_click((_e, cx) => this.toggleFold(cx)).child(svg(`mods/ws-chrome/${path}.svg`).size(12));
      const row = (it) => h_flex().id(it.id).h(28).px(8).gap(9).items_center().rounded(8)
        .when(collapsed, el => el.relative().w(32).px(0).justify_center().tooltip(it.tip ?? it.label))
        .when(!collapsed && Boolean(it.tip), el => el.tooltip(it.tip))
        .text_color(it.dim ? t.dim : t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
        .on_click(it.action).child(icon(it.icon))
        .when(!collapsed, el => el.child(it.label))
        .when(Boolean(it.mark), el => collapsed ? el.child(held()) : el.child(div().flex_1()).child(div().flex_none().text_size(11).text_color(t.working).child(it.mark)))
        .when(Boolean(it.dot), el => el.child(collapsed ? ready.absolute().top(5).right(6) : ready));
      const tile = (it) => div().id(it.id).relative().w(30).h(28).flex_none().flex().items_center().justify_center().rounded(7)
        .text_color(it.dim ? t.dim : t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
        .tooltip(it.tip ?? it.label).on_click(it.action).child(icon(it.icon))
        .when(Boolean(it.mark), el => el.child(held()))
        .when(Boolean(it.dot), el => el.child(ready.absolute().top(5).right(6)));
      const body = folded
        ? h_flex().h(28).gap(2).items_center().children(items.map(tile)).child(div().flex_1()).child(chevron("unfold", "chevron-up", "Show names"))
        : v_flex()
          .when(canFold, el => el.child(h_flex().h(26).pl(8).pr(3).items_center().text_size(11.5).font_medium().text_color(t.dim)
            .child(div().flex_1().child("Setup")).child(chevron("fold", "chevron-down", "Fold to icons"))))
          .children(items.map(row));
      return v_flex().relative().size_full().bg(t.chrome).border_t(1).border_color(t.border).px(8).pt(4).pb(8).text_size(13)
        .when(collapsed, el => el.px(0).items_center())
        .child(body.opacity(this.alpha).transition("opacity", { duration: FADE, easing: "ease-out" }));
    }
    return h_flex().size_full().bg(t.chrome).pl(collapsed ? 6 : 14).pr(10).gap(4).items_center().text_size(13.5)
      .when(window()?.platform === "macos" && !window()?.fullscreen && !collapsed, el => el.pl(76))
      .when(!collapsed, el => el.child(h_flex().flex_1().gap(8).items_center().child(image(this.brandLogo()).size(20).rounded(5)).child(div().font_semibold().text_color(t.foreground).child("Herdr"))))
      .when(!collapsed, el => el.child(this.button("search", svg("mods/ws-chrome/search.svg").size(15), () => run("mod.open", { name: "picker" }))))
      // On the macOS rail the traffic lights fill the row; the agents list's » unfolds it.
      .when(!(collapsed && window()?.platform === "macos"), el => el.child(this.button("sidebar-toggle", svg("mods/ws-chrome/sidebar.svg").size(15), toggleSidebar)));
  }
}
