// Draws the page Alerts (Settings, Phone, Alerts) and does what its presses ask. Words and rules: alertview.js.
// phone.js hands in what the page Phone has: { kit, button, wayBack, call, openIt, look }.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { notify, openOverlay, shared } from "herdr";
import { exec } from "./posix.js";
import { group, page, card, row, cell, box, textLink } from "./look.js";
import { featureOn } from "./settingsfacts.js";
import { COPY } from "./resumefacts.js";
import { ABOUT_OFF, APP_NAME, HEAD, ROW, SEALED, STEPS_HEAD } from "./alertview.js";

const FIREBASE = "https://console.firebase.google.com";

// What the page waits for: the switch's asked state, the buttons whose answer is out, the steps passed since "Set up
// again", when the name was copied.
export const askedOf = (view) => view.wsx.al ??= { on: null, busy: {}, walk: null, copiedAt: 0, opening: false };

// `herdr-ws-phone alerts …`. A button is held until its answer; what the answer says is put into what was last read, so
// the page doesn't show the old state until the next look.
function send(view, cx, h, key, args, then, failed = "Couldn't change it") {
  const al = askedOf(view), ph = view.wsx.ph;
  if (al.busy[key]) return;
  al.busy[key] = true;
  cx.notify();
  cx.spawn(async (cx) => {
    const r = await h.call(["alerts", ...args], 60000);
    delete al.busy[key];
    const a = ph.read?.state?.alerts;
    // A test Google didn't take says why in the page; anything else that failed, in a toast.
    if (r.ok || (args[0] === "test" && r.why && r.why !== "failed" && r.why !== "not-running")) { if (a) then(a, r); }
    else notify({ title: failed, body: r.said ?? (r.why === "not-running" ? "Herdr's part for phones isn't running." : ""), level: "error" });
    h.look(view, cx, true);
    cx.notify();
  });
}

function flip(view, cx, h, on) {
  const al = askedOf(view);
  if (al.busy.switch) return;
  al.on = on;
  send(view, cx, h, "switch", [on ? "on" : "off"], (a, r) => Object.assign(a, r.alerts ?? { on }));
  // send() holds it from here; the asked state goes once it has answered.
  const done = (cx) => { if (al.busy.switch) return cx.timer.after(100, done); al.on = null; cx.notify(); };
  cx.timer.after(100, done);
}

// ws-vault's dialog, stacked over this window as Add cookies' is. With Secrets switched off there's none: Features then.
function openSecrets(view, cx) {
  const al = askedOf(view);
  if (!featureOn(view.wsx.settings, "vault")) { view.section = "features"; view.picking = null; return cx.notify(); }
  if (al.opening) return;
  al.opening = true;
  try {
    // A new secret made from here has to be for every workspace and never end, so its form begins that way.
    openOverlay({ mod: "ws-vault", kind: "dialog", modal: true, width: 940, height: 680, props: { workspace: shared("workspaces.active") ?? null, fresh: { every: true, ttl: "never" } } });
  } finally {
    // A double-click opens one.
    cx.timer.after(600, () => { al.opening = false; });
  }
}

function copyName(view, cx) {
  const al = askedOf(view);
  cx.spawn(async (cx) => {
    const r = await exec("sh", ["-c", COPY, "sh", APP_NAME]).catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
    if (r.code === 0) { al.copiedAt = Date.now(); cx.timer.after(1600, (cx) => cx.notify()); }
    else notify({ title: "Couldn't copy it", body: String(r.stderr || r.stdout || "").trim() || "The clipboard command failed.", level: "error" });
    cx.notify();
  });
}

function press(view, cx, h, act) {
  const al = askedOf(view), [what, arg] = act.split(":");
  const step1 = (then) => send(view, cx, h, act, ["step1"], (a) => { a.step1 = true; then?.(); });
  if (what === "firebase") return h.openIt([FIREBASE]);
  if (what === "secrets") return openSecrets(view, cx);
  if (what === "copy") return copyName(view, cx);
  if (what === "step1") return step1();
  if (what === "next") {
    if (arg === "1") return step1(() => { al.walk = 1; });
    al.walk = Number(arg);
    return cx.notify();
  }
  if (what === "test") return send(view, cx, h, act, ["test", arg], (a, r) => { a.test = { phone: arg, at: r.at ?? Date.now(), ok: r.ok, why: r.why ?? null }; }, "Couldn't send it");
  // "Keep it as it is" after "Set up again" is the same word to the Mac's part as "It rang": it's set up.
  if (what === "done" || what === "keep") return send(view, cx, h, act, ["done"], (a) => { a.done = true; delete a.again; al.walk = null; });
  if (what === "again") return send(view, cx, h, act, ["again"], (a) => { Object.assign(a, { step1: false, done: false, again: true, test: null }); al.walk = 0; });
}

// --- what's drawn ---

// A step's number, or its tick.
function mark(t, s) {
  const at = div().size(22).flex_none().flex().items_center().justify_center();
  if (s.done) return at.child(svg("mods/workspace-chrome/check.svg").size(14).text_color(t.ansi2));
  return at.rounded(11).border_1().border_color(s.open ? t.foreground : t.input).text_size(12).font_semibold().text_color(s.open ? t.foreground : t.muted).child(String(s.n));
}

function stepRow(t, view, h, s) {
  const al = askedOf(view), copied = Date.now() - al.copiedAt < 1500;
  const words = (text, color) => div().text_size(12).line_height("17px").text_color(color).child(text);
  const button = (b) => {
    const label = b.act === "copy" ? div().relative().child(div().when(copied, (el) => el.text_color("#00000000")).child(b.label))
      .when(copied, (el) => el.child(div().absolute().inset_0().flex().items_center().justify_center().child("Copied"))) : b.label;
    return h.button(t, `wsx-al-${b.act.replace(":", "-")}`, { label, kind: b.primary ? "primary" : "plain", off: al.busy[b.act] }, (_e, cx) => press(view, cx, h, b.act));
  };
  return h_flex().id(`wsx-al-step-${s.n}`).w_full().px(16).py(11).gap(12).items_start()
    .child(mark(t, s))
    .child(v_flex().flex_1().min_w(0).gap(5)
      .child(div().text_size(13.5).line_height("22px").text_color(s.open || s.done ? t.foreground : t.muted).child(s.title))
      .when(Boolean(s.text), (el) => el.child(words(s.text, t.muted)))
      .when(Boolean(s.name), (el) => el.child(div().font_family("JetBrains Mono").text_size(12).line_height("17px").text_color(t.foreground).child(s.name)))
      .children(s.warns.map((w) => words(w, t.working)))
      .when(s.buttons.length > 0, (el) => el.child(h_flex().flex_wrap().gap(8).pt(4).children(s.buttons.map(button)))));
}

// v: alertsView's page. kit: toggle.
export function alertPage(t, view, v, h) {
  const al = askedOf(view), blank = view.wsx.ph.blank;
  // Opened from further down the page Phone, so drawn once with nothing to scroll: it begins at the top.
  if (blank) { blank.drawn = true; return page(h.wayBack(t, view)); }
  const phoneRow = (r) => {
    const name = `Send a test to ${r.name}`, key = `test:${r.id}`;
    const btn = r.test && h.button(t, `wsx-al-test-${r.id}`, { label: "Send a test", kind: "plain", off: al.busy[key] }, (_e, cx) => press(view, cx, h, key));
    return row(t, `wsx-al-phone-${r.id}`, r.name, "", r.line, btn && div().id(`wsx-al-tip-${r.id}`).tooltip(name).child(btn), r.warn ? "amber" : false);
  };
  const keep = v.keep && div().when(al.busy.keep, (el) => el.opacity(0.45)).child(textLink(t, "wsx-al-keep", v.keep, (_e, cx) => press(view, cx, h, "keep")));
  const trouble = v.trouble && box(t, "wsx-al-trouble", "amber", v.trouble.title, v.trouble.body,
    v.trouble.secrets && h.button(t, "wsx-al-trouble-act", { label: "Open Secrets", kind: "plain" }, (_e, cx) => press(view, cx, h, "secrets")));
  return page(
    h.wayBack(t, view),
    group(t, HEAD, [row(t, "wsx-al-main", ROW, v.about, v.warn ?? "", h.kit.toggle(t, "wsx-al-switch", v.on, (_e, cx) => flip(view, cx, h, !v.on), al.on !== null), v.warn ? "amber" : false)]),
    trouble,
    v.steps && group(t, STEPS_HEAD, v.steps.map((s) => stepRow(t, view, h, s)), SEALED, { right: keep }),
    v.phones && group(t, "Phones", v.phones.none ? [cell("wsx-al-none").child(div().text_size(12).line_height("17px").text_color(t.muted).child(v.phones.none))] : v.phones.rows.map(phoneRow), v.phones.caption),
    v.foot && card(t, [row(t, "wsx-al-project", v.foot.title, v.foot.about, v.foot.warn ?? "",
      div().when(al.busy.again, (el) => el.opacity(0.45)).child(textLink(t, "wsx-al-again", "Set up again", (_e, cx) => press(view, cx, h, "again"))), v.foot.warn ? "amber" : false)]));
}
