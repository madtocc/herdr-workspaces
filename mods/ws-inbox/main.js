// ws-inbox: Needs you, everything waiting on you in five sections, full size. The layout holds one copy
// (the block `screen-inbox`, props { screen: true }); the bell's Open full list (ws-switcher.show/inbox) and
// the command palette's Show Needs you (ws-tabs.inbox) show it in place of the tabs, through the switcher
// (shared "workspaces.screen" { screen: "inbox" }). It goes with Notifications in Settings > Features: off,
// neither opens it and the switcher sends it back to the terminals. herdr-ws-inbox prints the same sections.
//
// The sections (inboxfacts.js has the rules, a copy of ws-switcher's):
//   Blocked agents & failed runs, Checks & scripts to allow, Pull requests needing attention: the bell's own
//     Needs you rows (notif.js buildItems, from live state, a copy of the bell's), so the two never disagree;
//     a row dismissed in the bell is left out here too
//   Specs & decisions waiting for you: herdr-ws-spec list and spec list --json, for each workspace where Specs is
//     on (a proposed decision or spec, a spec with open questions, one with checks by hand waiting); read when the
//     screen shows, every minute while it's seen and when Specs changes something (workspaces.specs.changed)
//   Cards in Review to try: each workspace's tasks/*.md in its board's finish column, with its ## To try steps;
//     read when the screen shows and every 20 seconds while it's seen
// Each has its count; with nothing anywhere, one quiet "Nothing waiting on you". This workspace | Everywhere
// chips pick the scope (Everywhere only, while no workspace is shown); Everywhere labels each row with its
// workspace's mark and name.
//
// A row's click goes to its thing: an agent's terminal (its workspace shown first), a run that waits on you
// to its tab, any other run and a check or script to allow to the automation in Automations, a spec or a
// decision to Specs on it (nothing is accepted, declined or checked here), a card to the board with it shown
// and lit, a pull request to its page in the browser. All but the last go through the switcher's sidebar copy
// (shared "workspaces.notifications.act", as the bell's rows do): while it's away (the sidebar hidden), the
// row says "Show the sidebar to do this" in place and nothing is asked.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { agents, terminals, spaces, shared, setShared, theme, checking, window, run, home, appHome } from "herdr";
import { exec } from "./posix.js";
import { ACT_KEY, STORE_KEY, RESTORES_KEY, buildItems, wsColorOf, ago, stamp, pushQueue } from "./notif.js";
import { SECTIONS, EMPTY_WORDS, bellSections, specItems, reviewItem, finishOf, scoped, totalOf, emptySections } from "./inboxfacts.js";

const settings = () => shared("workspaces.settings") ?? null;
const featureOn = (key) => settings()?.features?.[key] !== false;
// Specs answers to its experiment (Settings > Experimental, off unless true) and to each workspace's block.
const specsOn = () => settings()?.experimental?.specs === true;
const defsNow = () => (shared("workspaces.defs") ?? []).filter((d) => d && !d.error);
const defOf = (id) => defsNow().find((d) => d.id === id) ?? null;
// The switcher writes "workspaces.switcher.alive" { at } every 5 s; missing or older than 15 s, it's away.
const switcherHere = () => Date.now() - Number(shared("workspaces.switcher.alive")?.at ?? 0) <= 15000;
const specBin = () => `${appHome()}/mods/ws-switcher/bin/herdr-ws-spec`;
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const CARDS_EVERY = 20000;
const SPECS_EVERY = 60000;
const AWAY_WORDS = "Show the sidebar to do this";
// Each card file's name and text, one workspace's tasks/ at once: a record separator (\036) before each name
// and after it, then the text.
const CARDS_SH = `cd "$1" 2>/dev/null || exit 0
for f in *.md; do [ -f "$f" ] || continue; printf '\\036%s\\036' "$f"; cat "./$f"; done`;
// A pull request's page, in the browser: GitHub's own pages only (ws-board's rule).
const openLink = (url) => {
  if (/^https:\/\/github\.com\//.test(String(url ?? ""))) exec("sh", ["-c", 'command -v open >/dev/null 2>&1 && exec open "$1"; command -v explorer.exe >/dev/null 2>&1 && exec explorer.exe "$1"; exec xdg-open "$1"', "sh", url]).catch(() => {});
};

let asked = 0;
// An ask for the switcher's sidebar copy (the bell's: it opens a row's thing).
const ask = (action, fields = {}) => {
  const now = Date.now();
  const id = `${now}-${++asked}-${Math.random().toString(36).slice(2, 7)}`;
  setShared(ACT_KEY, pushQueue(shared(ACT_KEY), { action, ...fields }, now, id));
  return id;
};
// The scope, kept while Herdr runs (module code outlives a reload of the view): "here" or "all".
let SCOPE = "here";

export default class Inbox extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.specs = {};      // workspace -> spec items (inboxfacts.js specItems)
    this.cards = {};      // workspace -> Review items (reviewItem)
    this.readAt = { specs: {}, cards: {} }; // workspace -> when last read
    this.busy = { specs: new Set(), cards: new Set() };
    this.hover = null;    // the row under the pointer (its key)
    this.away = null;     // the row whose press found the switcher away (its key)
    this.showing = false;
    if (checking()) return;
    // On a timer, not in render: a task started while rendering never gets to run.
    cx.timer.every(500, (cx) => this.tick(cx));
  }

  // The workspaces in scope: the shown one, or every one (Everywhere, or no workspace shown).
  scopeIds() {
    const active = shared("workspaces.active") ?? null;
    return SCOPE === "here" && defOf(active) ? [active] : defsNow().map((d) => d.id);
  }
  everywhere() { return !(SCOPE === "here" && defOf(shared("workspaces.active") ?? null)); }

  tick(cx) {
    const showing = shared("workspaces.screen")?.screen === "inbox" && featureOn("notifications");
    const back = showing && !this.showing;
    this.showing = showing;
    if (!showing) return;
    if (back) { this.handle.focus(); this.away = null; }
    const now = Date.now();
    const seen = window()?.visible !== false;
    const ids = this.scopeIds();
    // What's read by itself: when the screen comes back, for a workspace not read yet, and while it's seen.
    const changed = shared("workspaces.specs.changed")?.at ?? null;
    const specsAgain = changed !== this.specsChanged;
    this.specsChanged = changed;
    for (const id of ids) {
      if (back || this.readAt.cards[id] == null || (seen && now - this.readAt.cards[id] >= CARDS_EVERY)) this.readCards(id, cx);
      if (back || specsAgain || this.readAt.specs[id] == null || (seen && now - this.readAt.specs[id] >= SPECS_EVERY)) this.readSpecs(id, cx);
    }
    // The bell's rows come from live state: drawn again when what they say changed, and "5m" stays true.
    const sig = this.bellSig();
    if (sig !== this.lastSig || now - (this.drawnAt ?? 0) > 30000) { this.lastSig = sig; this.drawnAt = now; cx.notify(); }
  }

  // The bell's list now (notif.js buildItems, as the bell builds it), with the runs and pull requests it read.
  bell() {
    const runs = shared("workspaces.automation.runs") ?? [];
    const prs = shared("workspaces.prs") ?? null;
    const items = buildItems({
      agents: agents(), terminals: terminals(), spaces: spaces(),
      defs: shared("workspaces.defs") ?? [], assigned: shared("workspaces.assigned") ?? {},
      runs, automations: shared("workspaces.automations") ?? {}, prs, store: shared(STORE_KEY) ?? null,
      restores: shared(RESTORES_KEY) ?? null, features: { ...(settings()?.features ?? {}), notifications: true, specs: specsOn() }, now: Date.now(),
    });
    return bellSections(items, { runs, prs: prs ?? {} });
  }
  bellSig() {
    const b = this.bell();
    return [...b.blocked, ...b.allow, ...b.prs].map((x) => `${x.key}|${x.text}|${x.detail ?? ""}`).join("\n");
  }

  // A workspace's waiting specs and decisions (Specs off, for it or everywhere: none, and nothing is run).
  readSpecs(id, cx) {
    if (this.busy.specs.has(id)) return;
    this.readAt.specs[id] = Date.now();
    const def = defOf(id);
    if (!def || !specsOn() || def.specs !== true) { if (this.specs[id]?.length) { this.specs[id] = []; cx.notify(); } else this.specs[id] = []; return; }
    this.busy.specs.add(id);
    cx.spawn(async (cx) => {
      const one = async (args) => {
        const r = await exec(specBin(), [...args, "--workspace", id, "--json"], { timeout: 60000 }).catch(() => null);
        if (!r || r.code !== 0) return null;
        try { return JSON.parse(r.stdout); } catch { return null; }
      };
      const [dec, sp] = await Promise.all([one(["list"]), one(["spec", "list"])]);
      this.busy.specs.delete(id);
      // A read that failed keeps what the last one said.
      if (dec || sp) this.specs[id] = specItems(id, dec, sp, { wsName: def.name, wsColor: wsColorOf(def, shared("workspaces.defs") ?? []) });
      cx.notify();
    });
  }

  // A workspace's cards in its board's finish column, each with its To try steps.
  readCards(id, cx) {
    if (this.busy.cards.has(id)) return;
    this.readAt.cards[id] = Date.now();
    const def = defOf(id);
    if (!def || !featureOn("board")) { this.cards[id] = []; return; }
    this.busy.cards.add(id);
    const dir = `${home()}/.herdr/workspaces/${id}/tasks`;
    cx.spawn(async (cx) => {
      const r = await exec("sh", ["-c", CARDS_SH, "sh", dir], { timeout: 15000 }).catch(() => null);
      this.busy.cards.delete(id);
      if (!r || r.code !== 0) { cx.notify(); return; }
      const parts = String(r.stdout ?? "").split("\u001e");
      const finish = finishOf(def.board);
      const wsColor = wsColorOf(def, shared("workspaces.defs") ?? []);
      const list = [];
      for (let i = 1; i + 1 < parts.length; i += 2) {
        const name = parts[i];
        if (!name.endsWith(".md")) continue;
        try {
          const it = reviewItem(id, name, `${dir}/${name}`, parts[i + 1], finish, { wsName: def.name, wsColor });
          if (it) list.push(it);
        } catch {}
      }
      list.sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
      this.cards[id] = list;
      cx.notify();
    });
  }

  // What the screen shows now: the scope's workspaces and the five sections kept for it.
  view() {
    const all = this.everywhere();
    const ids = this.scopeIds();
    const sections = { ...emptySections(), ...this.bell() };
    // Specs turned off (everywhere, or for a workspace) counts at once, before the next read.
    sections.specs = specsOn() ? ids.filter((id) => defOf(id)?.specs === true).flatMap((id) => this.specs[id] ?? []) : [];
    sections.review = ids.flatMap((id) => this.cards[id] ?? []);
    return { all, ids, shown: scoped(sections, ids, all) };
  }

  setScope(scope, cx) {
    if (SCOPE === scope) return;
    SCOPE = scope;
    this.away = null;
    this.tick(cx);
    cx.notify();
  }

  // A row's click: to its thing (the header comment says where). Not with the switcher away (but a pull
  // request's page, which the browser opens).
  jump(it, sec, cx) {
    if (sec === "prs") { openLink(it.url); return; }
    if (!switcherHere()) { this.away = it.key; cx.notify(); return; }
    this.away = null;
    const active = shared("workspaces.active") ?? null;
    // Another workspace's agent or tab: that workspace first, so an empty one's block gives way.
    const toWorkspace = () => { if (it.workspace && it.workspace !== active && defOf(it.workspace)) setShared("workspaces.active", it.workspace); };
    if (sec === "blocked" && it.kind === "agent" && it.terminal) {
      setShared("workspaces.screen", null);
      toWorkspace();
      run("agent.focus", { terminal: String(it.terminal) });
      return;
    }
    if (sec === "blocked" && it.status === "needs_you" && it.bell?.target) {
      toWorkspace();
      ask("open", { item: it.key, target: it.bell.target, pinned: true, group: "needs" });
      return;
    }
    if (sec === "blocked" || sec === "allow") {
      if (!it.name) return;
      ask("open", { item: it.key, target: { kind: "automation", ws: it.global || !it.workspace ? "*" : it.workspace, name: it.name }, pinned: true, group: "needs" });
      return;
    }
    if (sec === "specs" && PLAIN.test(String(it.workspace ?? ""))) {
      const specs = it.kind === "spec" ? { workspace: it.workspace, spec: it.id } : { workspace: it.workspace, id: it.id };
      ask("open", { target: { kind: "action", name: `ws-switcher.show/specs/${it.workspace}`, specs } });
      return;
    }
    if (sec === "review" && PLAIN.test(String(it.workspace ?? ""))) {
      const card = PLAIN.test(String(it.id ?? "")) ? `/${it.id}/reveal` : "";
      ask("open", { target: { kind: "action", name: `ws-switcher.show/board/${it.workspace}${card}` } });
    }
  }

  render() {
    const t = theme();
    const shell = v_flex().id("inbox").track_focus(this.handle).size_full().min_h(0).bg(t.canvas).text_size(13).text_color(t.foreground);
    if (!featureOn("notifications")) {
      return shell.items_center().justify_center().text_size(12.5).text_color(t.dim).child("Needs you is off with Notifications, in Settings > Features.");
    }
    const now = Date.now();
    const active = shared("workspaces.active") ?? null;
    const def = defOf(active);
    const { all, ids, shown } = this.view();
    const total = totalOf(shown);
    const reading = ids.some((id) => this.readAt.cards[id] == null || this.busy.cards.has(id) && !this.cards[id] || this.busy.specs.has(id) && !this.specs[id]);

    const markOf = (name, color, size = 14) => h_flex().size(size).flex_none().rounded(4).bg(color ? (String(color).startsWith("#") ? color : t[color] ?? t.accent) : t.dim)
      .items_center().justify_center().text_size(Math.round(size * 0.62)).font_bold().text_color("#ffffff").child([...String(name || "?")][0].toUpperCase());
    // The scope chips (the package's chip: 26 px, 13 px corners; on: an accent border on `selected`).
    const chip = (id, on, label, go, { off = false, tip = null } = {}) => h_flex().id(id).h(26).px(10).flex_none().items_center().rounded(13).border_1()
      .border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background).text_size(12).text_color(on ? t.foreground : t.muted)
      .when(off, (el) => el.opacity(0.5))
      .when(!off, (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground)))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_click((_e, cx) => { if (!off) go(cx); })
      .child(label);
    const header = h_flex().id("inbox-head").h(48).flex_none().px(16).gap(10).items_center().border_b(1).border_color(t.border)
      .when(!all && Boolean(def), (el) => el.child(markOf(def.name, wsColorOf(def, shared("workspaces.defs") ?? []), 20)))
      .child(div().flex_none().font_semibold().child("Needs you"))
      .child(div().text_size(12).text_color(t.dim).child(total ? `${total} waiting${all ? ` across ${ids.length === 1 ? "1 workspace" : `${ids.length} workspaces`}` : def ? ` in ${def.name}` : ""}` : reading ? "Reading…" : ""))
      .child(div().flex_1())
      .child(h_flex().flex_none().gap(6).items_center()
        .child(chip("inbox-scope-here", !all, "This workspace", (cx) => this.setScope("here", cx),
          def ? { tip: def.name } : { off: true, tip: "Choose a workspace in the switcher first" }))
        .child(chip("inbox-scope-all", all, "Everywhere", (cx) => this.setScope("all", cx))));

    if (!total) {
      return shell.child(header).child(v_flex().id("inbox-empty").flex_1().min_h(0).items_center().justify_center().gap(6).px(20)
        .child(h_flex().size(34).rounded(9).bg(t.raised).items_center().justify_center().text_color(t.dim).child(svg("mods/ws-inbox/bell.svg").size(15)))
        .child(div().pt(4).text_size(13).font_medium().text_color(t.foreground).child(reading ? "Reading…" : EMPTY_WORDS))
        .child(div().max_w(360).text_size(12).text_color(t.dim).text_center()
          .child("Agents waiting on you, failed runs, checks to allow, specs waiting for you, cards in Review and pull requests needing attention show here.")));
    }

    const tones = { blocked: t.blocked, allow: t.blocked, specs: t.working, review: t.done, prs: t.blocked };
    // A section's label (the bell's: small capitals, its count at the right).
    const label = (s, n) => h_flex().id(`inbox-sec-${s.key}`).h(28).flex_none().px(16).pt(10).pb(4).items_center().justify_between()
      .text_size(10.5).font_semibold().text_color(t.dim).child(s.title.toUpperCase()).child(String(n));
    const where = (it, sec) => {
      const own = sec === "specs" ? (it.kind === "decision" ? "Specs · Decisions" : "Specs") : sec === "review" ? "Board · Review"
        : sec === "prs" ? `Board · ${it.card ?? ""}` : it.bell?.place ?? "";
      return [all ? it.wsName || (it.global ? "Every workspace" : "") : "", own].filter(Boolean).join(" · ");
    };
    const titleOf = (it, sec) => (sec === "specs" ? it.title || it.id : sec === "review" ? `${it.id} ${it.title}` : sec === "prs" ? `PR #${it.number ?? "?"}${it.title ? ` ${it.title}` : ""}` : it.bell?.title ?? it.text);
    const detailOf = (it, sec) => (sec === "specs" ? it.text.replace(/^.*? — /, "") + (it.title ? ` · ${it.id}` : "")
      : sec === "review" ? (it.toTryTotal ? `${it.toTryUnchecked} of ${it.toTryTotal} To try unchecked` : "No To try steps")
      : sec === "prs" ? it.reason : it.bell?.detail ?? "");
    const row = (it, sec, i) => {
      const id = `inbox-${sec}-${i}`;
      const hovered = this.hover === it.key;
      const awayNote = this.away === it.key && !switcherHere() ? AWAY_WORDS : null;
      const detail = awayNote ?? detailOf(it, sec);
      const place = where(it, sec);
      const at = it.at ?? it.bell?.at ?? null;
      return h_flex().id(id).flex_none().px(16).pt(9).pb(8).gap(10).items_start().border_b(1).border_color(t.border)
        .bg(hovered ? t.hover : t.canvas).cursor_pointer()
        .on_hover((h, cx) => { if (h && this.hover !== it.key) { this.hover = it.key; cx.notify(); } else if (!h && this.hover === it.key) { this.hover = null; cx.notify(); } })
        .on_click((_e, cx) => this.jump(it, sec, cx))
        .child(h_flex().w(10).pt(5).flex_none().justify_center().child(div().size(7).rounded(4).bg(tones[sec])))
        .child(v_flex().flex_1().min_w(0)
          .child(h_flex().h(18).flex_none().gap(8).items_center()
            .child(div().id(`${id}-title`).flex_1().min_w(0).truncate().tooltip(titleOf(it, sec)).text_size(12.8).font_medium().text_color(t.foreground).child(titleOf(it, sec)))
            .when(Boolean(at), (el) => el.child(div().id(`${id}-time`).flex_none().text_size(11).text_color(t.dim).tooltip(stamp(at, now)).child(ago(at, now)))))
          .when(Boolean(detail), (el) => el.child(div().id(`${id}-detail`).h(17).mt(2).flex_none().min_w(0).truncate().tooltip(detail).text_size(11.8)
            .text_color(awayNote ? t.foreground : t.muted).child(detail)))
          .child(h_flex().h(16).mt(3).flex_none().min_w(0).gap(5).items_center().text_size(11).text_color(t.dim)
            .when(all && Boolean(it.wsName), (el) => el.child(markOf(it.wsName, it.wsColor, 12)))
            .child(div().id(`${id}-where`).flex_1().min_w(0).truncate().when(Boolean(place), (el) => el.tooltip(place)).child(place))));
    };
    const list = [];
    for (const s of SECTIONS) {
      const rows = shown[s.key] ?? [];
      list.push(label(s, rows.length));
      rows.forEach((it, i) => list.push(row(it, s.key, i)));
    }
    return shell.child(header)
      .child(v_flex().id("inbox-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
        .child(v_flex().w_full().max_w(880).mx_auto().pb(16).children(list)));
  }
}
