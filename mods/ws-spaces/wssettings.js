// Workspace settings: one named workspace's dialog (ws-spaces with props.settings: { ws, tab }), opened from the
// workspace menu's Workspace settings… (ws-switcher's gear, a workspace's right-click), the Projects +'s picker and
// the empty Projects list's Show folders. It opens over whatever is shown: no workspace, space or tab is switched.
//
// Projects: every folder of the workspace (its "folders", or what it finds in its root), each with a switch for its
// row in the sidebar's Projects list. Hiding writes "hiddenProjects" only (projfacts.js settingsText); the workspace
// menu, Agents and Specs keep the folder. A row's … has Remove from workspace, which asks first and refuses the
// workspace's only folder. Workspace details: the root and the file and folder behind it (name, group and color
// come in a later slice, as do search, Repos only / Show all and Choose folder…).
//
// Edits are a draft until Save changes, which writes the workspace's own workspace.jsonc once, only when the file
// still holds the text the draft was made on (writeTextFile's expected): changed meanwhile (another window, the +),
// the draft stays and Reload… is offered; a clean dialog follows the file. A file that doesn't read is never written
// over: it opens floating in Files' one-file editor, stacked on this dialog. A file or workspace gone is never made
// again. Esc, × and Cancel ask before dropping edits; nothing closes it while it writes.
//
// Keys: Tab and Shift-Tab walk every control (the two sections, each row's switch and …, the buttons), Space or
// Enter presses the lit one, ↑ ↓ move between the rows' switches, ⌘/Ctrl-Enter saves.
//
// RemoveDialog: the ask before a Projects row's Remove from workspace (ws-spaces with props.removeAsk). Tab lights
// Cancel and the other button, Space or Enter presses the lit one; with none lit, Enter answers only Hide from Projects.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { theme, shared, setShared, props, closeOverlay, readTextFile, writeTextFile, home, notify } from "herdr";
import { exec } from "./posix.js";
import { projectPaths, projectRows, hiddenNow, settingsText, removeWords, parseJsonc } from "./projfacts.js";
import { openFloating } from "./floatfile.js";

export const SETTINGS_SIZE = { width: 640, height: 600 };

const strip = (p) => (p.length > 1 ? String(p).replace(/[\\/]+$/, "") : String(p));
const tildeOf = (p) => { const h = home(); return p && h && (p === h || p.startsWith(h + "/")) ? `~${p.slice(h.length)}` : p ?? ""; };
const parentOf = (p) => { const s = strip(p), at = s.lastIndexOf("/"); return at > 0 ? s.slice(0, at) : s; };
const sameSet = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));
// How often an open dialog reads its file again (another window, the +, a hand edit).
const LOOK_MS = 1000;
const PALETTE = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];

export class SettingsDialog {
  constructor(cx, { MARK }) {
    const p = props() ?? {};
    this.MARK = MARK;
    this.wsId = String(p.settings?.ws ?? "");
    // The workspace as it was when the dialog opened: its file is the only one this dialog ever writes.
    const def = (shared("workspaces.defs") ?? []).find((d) => d.id === this.wsId) ?? null;
    this.dir = def?.dir ?? null;
    this.file = this.dir ? `${this.dir}/workspace.jsonc` : null;
    this.name = def?.name ?? this.wsId;
    this.tab = p.settings?.tab === "details" ? "details" : "projects";
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.scroll = ScrollHandle.new();
    this.focus = `tab-${this.tab}`; // the lit control (keys); null: none lit
    this.facts = {}; // path -> "g" (a git repository), "y" (a folder), "n" (missing)
    this.saved = new Set(); // paths the file hides (dirty() and the rows look only at members)
    this.draft = new Set(); // paths the dialog hides
    this.removed = new Set(); // folders taken out of the workspace in the draft
    this.loaded = null; // the file's text the draft was made on
    this.problem = null; // { kind: "invalid" | "gone" | "unread", detail }
    this.conflict = false; // the file changed under a draft
    this.saving = false;
    this.saveError = null;
    this.sheet = null; // { kind: "discard" | "reload" | "row" | "remove", path?, then? }
    this.read(cx);
    cx.timer.every(LOOK_MS, (cx) => this.look(cx));
  }

  def() { return (shared("workspaces.defs") ?? []).find((d) => d.id === this.wsId && d.dir === this.dir) ?? null; }
  members() { const d = this.def(); return d && !d.error ? projectPaths(d) : []; }
  dirty() {
    const m = new Set(this.members().map(strip));
    const was = new Set([...this.saved].filter((x) => m.has(x))), now = new Set([...this.draft].filter((x) => m.has(x) && !this.removed.has(x)));
    return this.removed.size > 0 || !sameSet(was, now);
  }

  // The file read (again): the draft starts from what it hides. Not readable: which file, Retry, Open workspace.jsonc.
  read(cx) {
    if (!this.file) { this.problem = { kind: "gone" }; return; }
    cx.spawn(async (cx) => {
      const text = await readTextFile(this.file).catch((e) => ({ failed: String(e?.message ?? e) }));
      this.take(text, cx);
      this.checkFolders(cx);
      cx.notify();
    });
  }
  take(text, _cx) {
    if (text === null) { this.problem = { kind: "gone" }; this.loaded = null; return; }
    if (typeof text !== "string") { this.problem = { kind: "unread", detail: text?.failed ?? "" }; this.loaded = null; return; }
    const now = hiddenNow(text, this.members(), home());
    if (!now) {
      let detail = "not a settings object";
      try { parseJsonc(text); } catch (e) { detail = String(e?.message ?? e).split("\n")[0]; }
      this.problem = { kind: "invalid", detail };
      this.loaded = text;
      return;
    }
    this.problem = null;
    this.loaded = text;
    // Every path the file hides, not only today's members: the switcher may not have read the file yet.
    this.saved = new Set(now.all);
    this.draft = new Set(now.all);
    this.removed = new Set();
    this.conflict = false;
    this.saveError = null;
  }

  // Each second: the file as it is now. A clean dialog follows it; a draft made on older text keeps its edits and
  // can't save until Reload… (the conflict). Not while it writes: its own write isn't someone else's.
  look(cx) {
    if (this.saving || !this.file) return;
    cx.spawn(async (cx) => {
      const text = await readTextFile(this.file).catch(() => undefined);
      if (text === undefined || this.saving) return;
      if (text === null) { if (this.problem?.kind !== "gone") { this.problem = { kind: "gone" }; cx.notify(); } return; }
      if (text === this.loaded && !this.problem) return;
      // A draft the file now says anyway (saved from another copy, the same ticks in the +) isn't a conflict.
      const now = this.removed.size ? null : hiddenNow(text, this.members(), home());
      const draftNow = new Set([...this.draft].filter((x) => this.members().map(strip).includes(x)));
      if (this.problem || !this.dirty() || (now && sameSet(now.hidden, draftNow))) { this.take(text, cx); this.checkFolders(cx); cx.notify(); return; }
      if (!this.conflict) { this.conflict = true; cx.notify(); }
    });
  }

  // Which members are git repositories, plain folders or missing (one sh run; no folder is changed).
  checkFolders(cx) {
    const paths = this.members();
    const key = paths.join("\n");
    if (!paths.length || this.factsKey === key) return;
    this.factsKey = key;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", 'for p; do if [ ! -d "$p" ]; then echo n; elif git -C "$p" rev-parse --git-dir >/dev/null 2>&1; then echo g; else echo y; fi; done', "sh", ...paths], { timeout: 15000 });
        const out = r.stdout.split("\n");
        this.facts = Object.fromEntries(paths.map((p, i) => [p, out[i] || "y"]));
        cx.notify();
      } catch {}
    });
  }

  // Save changes: one write per press, of this workspace's file only, from the text the draft was made on.
  save(cx) {
    if (this.saving || this.conflict || this.problem || !this.loaded || !this.dirty()) return;
    const members = this.members(), loaded = this.loaded, file = this.file;
    this.saving = true;
    this.saveError = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const now = await readTextFile(file);
        if (now === null) { this.problem = { kind: "gone" }; return; }
        if (now !== loaded) { this.conflict = true; return; }
        const out = settingsText(loaded, { members, hide: this.draft, remove: [...this.removed], home: home() });
        if (out.error === "invalid") { this.problem = { kind: "invalid", detail: "" }; return; }
        if (out.error === "last") { this.saveError = "A workspace keeps at least one folder. Hide it from Projects instead."; return; }
        if (out.error) { this.saveError = "The change couldn't be written safely. Nothing was saved."; return; }
        if (out.changed) await writeTextFile(file, out.text, loaded);
        this.saving = false;
        notify({ title: "Workspace settings saved", body: this.name, level: "info" });
        closeOverlay(props()?.overlay);
        return;
      } catch (e) {
        // Changed meanwhile (writeTextFile refused): the draft stays, Reload… is offered. Else the write failed.
        const now = await readTextFile(file).catch(() => undefined);
        if (now === null) this.problem = { kind: "gone" };
        else if (typeof now === "string" && now !== loaded) this.conflict = true;
        else this.saveError = `Couldn't save workspace.jsonc (${String(e?.message ?? e).split("\n")[0].replace(/^`[^`]*`:\s*/, "")}). Your edits are still here. Check write access and try again.`;
      } finally {
        this.saving = false;
        cx.notify();
      }
    });
  }

  // Esc, ×, Cancel: a draft asks first (the discard sheet); a sheet up closes first.
  close(cx) {
    if (this.saving) return;
    if (this.sheet) { this.sheet = null; this.focus = this.back ?? null; cx.notify(); return; }
    if (this.dirty() && !this.problem) { this.ask({ kind: "discard" }, cx); return; }
    closeOverlay(props()?.overlay);
  }
  ask(sheet, cx) { this.back = this.focus; this.sheet = sheet; this.focus = null; cx.notify(); }

  toggle(path, cx) {
    if (this.saving) return;
    if (this.draft.has(path)) this.draft.delete(path); else this.draft.add(path);
    this.saveError = null;
    cx.notify();
  }

  openFile(cx) {
    if (!this.file) return;
    cx.spawn(async () => { await openFloating(this.file, { kind: "dialog", owner: `ws-settings-${this.wsId}` }).catch(() => null); });
  }
  // Open settings folder: Files on the workspace's folder (the switcher's sidebar copy opens it), once the dialog is
  // closed; with a draft, after the discard ask.
  openFolder(cx) {
    if (!this.dir) return;
    const go = () => { setShared("workspaces.folder.open", { path: this.dir, at: Date.now() }); closeOverlay(props()?.overlay); };
    if (this.dirty() && !this.problem) { this.ask({ kind: "discard", then: go }, cx); return; }
    go();
  }

  render(cx) {
    const t = theme();
    const d = this.def();
    const stops = []; // the controls Tab walks, in drawn order: { id, act }
    const lit = (id) => this.focus === id;
    const stop = (id, act) => { stops.push({ id, act }); return id; };
    // A button: primary (the solid fill), danger (the danger fill), off (dimmed, no click).
    const button = (id, label, act, { primary = false, danger = false, off = false, small = false, icon = null } = {}) => {
      if (!off) stop(id, act);
      return h_flex().id(id).h(small ? 28 : 32).px(small ? 10 : 14).gap(6).flex_none().items_center().rounded(8).border_1()
        .border_color(lit(id) ? t.accent : danger ? t.blocked : primary ? t.solid : t.input)
        .bg(danger ? t.blocked : primary ? t.solid : t.raised)
        .text_color(danger || primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium()
        .when(off, (el) => el.opacity(0.45))
        .when(!off, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => { this.focus = id; act(cx); }))
        .when(Boolean(icon), (el) => el.child(svg(icon).size(13).flex_none()))
        .child(label);
    };
    const onClose = (_e, cx) => { cx.stop_propagation(); this.close(cx); };
    const keys = (e, cx) => {
      const mod = e.modifiers?.platform || e.modifiers?.control;
      if (e.key === "enter" && mod && !this.sheet) { this.save(cx); cx.stop_propagation(); return; }
      if (e.key === "tab") {
        if (!stops.length) return;
        const at = stops.findIndex((s) => s.id === this.focus);
        const next = at < 0 ? (e.modifiers?.shift ? stops.length - 1 : 0) : (at + (e.modifiers?.shift ? -1 : 1) + stops.length) % stops.length;
        this.reveal(stops[next].id);
        cx.stop_propagation();
        cx.notify();
        return;
      }
      if ((e.key === "space" || e.key === "enter") && !e.is_held) {
        const s = stops.find((x) => x.id === this.focus);
        if (s) { s.act(cx); cx.stop_propagation(); }
        return;
      }
      if ((e.key === "down" || e.key === "up") && String(this.focus ?? "").startsWith("sw:")) {
        const rows = stops.filter((s) => s.id.startsWith("sw:"));
        const at = rows.findIndex((s) => s.id === this.focus);
        const to = rows[at + (e.key === "down" ? 1 : -1)];
        if (to) { this.reveal(to.id); cx.notify(); }
        cx.stop_propagation();
      }
    };

    // The title: the workspace's mark and name (the workspace this dialog changes), ×.
    const fill = (() => {
      if (!d) return t.dim;
      const all = shared("workspaces.defs") ?? [];
      const c = d.color ?? PALETTE[Math.max(0, all.findIndex((x) => x.id === d.id)) % PALETTE.length];
      return c.startsWith("#") ? c : (this.MARK[c] ?? t[c] ?? t.accent);
    })();
    const title = h_flex().px(20).pt(16).pb(10).gap(10).items_center().flex_none()
      .child(h_flex().size(26).flex_none().rounded(6).bg(fill).items_center().justify_center().text_size(14).font_bold().text_color("#ffffff")
        .child([...String(d?.name ?? this.name)][0]?.toUpperCase() ?? "?"))
      .child(div().flex_none().text_size(15).font_semibold().text_color(t.foreground).child("Workspace settings"))
      .child(div().w(1).h(14).flex_none().bg(t.border))
      .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(t.muted).tooltip(d?.name ?? this.name).child(d?.name ?? this.name))
      .child(h_flex().id(stop("ws-set-x", (cx) => this.close(cx))).size(28).flex_none().items_center().justify_center().rounded(6).cursor_pointer()
        .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Close")
        .when(lit("ws-set-x"), (el) => el.border_1().border_color(t.accent))
        .on_click((_e, cx) => this.close(cx)).child(svg("mods/workspace-chrome/x.svg").size(14)));

    let body, foot;
    const gone = !d || this.problem?.kind === "gone";
    if (gone) {
      body = this.centered(t, "This workspace's file is gone",
        `${this.file ? tildeOf(this.file) : "Its workspace.jsonc"} isn't there any more, so nothing here can be saved. Nothing was written.`, []);
      foot = this.footer(t, "", [button("ws-set-close", "Close", (cx) => closeOverlay(props()?.overlay), { primary: true })]);
    } else if (this.problem) {
      // The file doesn't read: which file, why, and the way to fix it. Never written over.
      body = this.centered(t, "Couldn't read workspace.jsonc",
        `${tildeOf(this.file)}${this.problem.detail ? `: ${this.problem.detail}` : ""}. Fix the file before changing settings; your saved settings are safe.`,
        [button("ws-set-retry", "Retry", (cx) => this.read(cx)), button("ws-set-open-bad", "Open workspace.jsonc", (cx) => this.openFile(cx), { primary: true })]);
      foot = this.footer(t, "", [button("ws-set-close", "Close", (cx) => closeOverlay(props()?.overlay))]);
    } else {
      const nav = h_flex().px(20).gap(18).flex_none().border_b_1().border_color(t.border)
        .children([["projects", "mods/workspace-chrome/folder.svg", "Projects"], ["details", "mods/workspace-chrome/settings.svg", "Workspace details"]].map(([id, ic, label]) => {
          const sid = stop(`tab-${id}`, (cx) => { this.tab = id; cx.notify(); });
          const on = this.tab === id;
          return h_flex().id(sid).h(36).gap(7).items_center().cursor_pointer().border_b_2().border_color(on ? t.accent : "#00000000")
            .text_size(13).text_color(on ? t.foreground : t.muted).when(on, (el) => el.font_medium())
            .when(lit(sid), (el) => el.bg(t.hover)).hover((s) => s.text_color(t.foreground))
            .on_click((_e, cx) => { this.focus = sid; this.tab = id; cx.notify(); })
            .child(svg(ic).size(14).flex_none()).child(label);
        }));
      const banner = this.conflict ? "This workspace changed elsewhere. Reload to replace your draft with what's saved now."
        : this.saveError;
      const pane = v_flex().flex_1().min_h(0).px(20).pt(14).pb(6)
        .when(Boolean(banner), (el) => el.child(div().mb(10).px(12).py(8).rounded(8).border_1().border_color(this.conflict ? t.working : t.blocked)
          .text_size(12.5).text_color(t.foreground).child(banner)))
        .child(this.tab === "projects" ? this.projects(t, d, { stop, lit }) : this.details(t, d, button));
      const msg = this.saving ? `Saving ${d.name}…` : this.conflict ? "Changed elsewhere" : this.dirty() ? "Unsaved changes" : "";
      foot = this.footer(t, msg, [
        button("ws-set-cancel", "Cancel", (cx) => this.close(cx), { off: this.saving }),
        this.conflict
          ? button("ws-set-reload", "Reload…", (cx) => this.ask({ kind: "reload" }, cx))
          : button("ws-set-save", this.saving ? "Saving…" : this.saveError ? "Retry save" : "Save changes", (cx) => this.save(cx),
            { primary: true, off: this.saving || !this.dirty() }),
      ]);
      body = v_flex().flex_1().min_h(0).child(nav).child(pane);
    }
    this.stops = stops;
    const sheet = this.sheet ? this.sheetView(t, d) : null;
    return v_flex().id("ws-settings").track_focus(this.handle).size_full().min_h(0).relative().bg(t.popover).text_size(13)
      .on_action("overlay.close", onClose).on_action("tab.close", onClose).on_action("pane.close", onClose)
      .on_key_down((e, cx) => (this.sheet ? this.sheetKeys(e, cx) : keys(e, cx)))
      .child(title).child(body).child(foot)
      .when(Boolean(sheet), (el) => el.child(sheet));
  }

  // Bring a control into view and light it (a row's switch or … scrolls the list to its row).
  reveal(id) {
    this.focus = id;
    const m = /^(sw|more):(.*)$/.exec(id ?? "");
    if (m && this.rowIndex) { const i = this.rowIndex.get(m[2]); if (i >= 0) this.scroll.scroll_to_item(i); }
  }

  footer(t, msg, buttons) {
    return h_flex().px(20).py(14).gap(8).flex_none().items_center().border_t_1().border_color(t.border)
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.muted).child(msg))
      .children(buttons);
  }

  centered(t, head, words, buttons) {
    return v_flex().flex_1().min_h(0).px(40).gap(10).items_center().justify_center()
      .child(svg("mods/workspace-chrome/file-text.svg").size(24).text_color(t.dim))
      .child(div().text_size(14).font_semibold().text_color(t.foreground).child(head))
      .child(div().max_w(440).text_size(12.5).text_color(t.muted).text_center().child(words))
      .when(buttons.length > 0, (el) => el.child(h_flex().pt(4).gap(8).children(buttons)));
  }

  // Projects: the workspace's folders, each with its switch for the sidebar's row.
  projects(t, d, { stop, lit }) {
    const members = this.members().filter((p) => !this.removed.has(p));
    const rows = projectRows(members);
    const root = d.root ? strip(d.root) : "";
    const shown = rows.filter((r) => !this.draft.has(r.path)).length;
    this.rowIndex = new Map(rows.map((r, i) => [r.path, i]));
    if (!rows.length) {
      return this.centered(t, "No project folders", `${d.name} has no folders${root ? ` in ${tildeOf(root)}` : ""} yet. Add one with + in Projects.`, []);
    }
    const list = rows.map((r, i) => {
      const on = !this.draft.has(r.path), fact = this.facts[r.path];
      const sw = stop(`sw:${r.path}`, (cx) => this.toggle(r.path, cx));
      const more = stop(`more:${r.path}`, (cx) => this.ask({ kind: "row", path: r.path }, cx));
      const outside = root && r.path !== root && !r.path.startsWith(root + "/");
      const meta = fact === "n" ? div().flex_none().text_size(11.5).text_color(t.working).child("Missing")
        : fact === "g" ? h_flex().flex_none().gap(4).items_center().text_size(11.5).text_color(t.dim).child(svg("mods/workspace-chrome/git-branch.svg").size(12)).child("Git")
        : outside ? div().flex_shrink_1().min_w(0).max_w(160).truncate().text_size(11.5).text_color(t.dim).child(tildeOf(parentOf(r.path))) : null;
      return h_flex().id(`row:${r.path}`).h(38).px(12).gap(10).flex_none().items_center()
        .when(i > 0, (el) => el.border_t_1().border_color(t.border))
        .tooltip(tildeOf(r.path))
        .child(h_flex().id(`lbl:${r.path}`).flex_1().min_w(0).h_full().gap(10).items_center().cursor_pointer()
          .on_click((_e, cx) => { this.focus = sw; this.toggle(r.path, cx); })
          .child(svg("mods/workspace-chrome/folder.svg").size(14).flex_none().text_color(on ? t.muted : t.dim))
          .child(div().flex_1().min_w(0).truncate().text_color(on ? t.foreground : t.muted).child(r.label))
          .when(Boolean(meta), (el) => el.child(meta)))
        // The switch: the row in the sidebar's Projects list, or not.
        .child(div().id(sw).flex_none().p(2).rounded(12).border_1().border_color(lit(sw) ? t.accent : "#00000000")
          .cursor_pointer().on_click((_e, cx) => { this.focus = sw; this.toggle(r.path, cx); })
          .child(div().w(34).h(19).rounded(10).p(2).flex().bg(on ? t.accent : t.hover).when(on, (el) => el.justify_end())
            .when(this.saving, (el) => el.opacity(0.5))
            .child(div().w(15).h(15).rounded(8).bg(on ? t.accent_foreground : t.muted))))
        .child(h_flex().id(more).size(26).flex_none().items_center().justify_center().rounded(6).cursor_pointer()
          .border_1().border_color(lit(more) ? t.accent : "#00000000")
          .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(`Options for ${r.label}`)
          .on_click((_e, cx) => { this.focus = more; this.ask({ kind: "row", path: r.path }, cx); })
          .child(div().text_size(15).child("⋯")));
    });
    return v_flex().flex_1().min_h(0).gap(10)
      .child(h_flex().gap(8).items_center().flex_none()
        .child(div().text_size(13).font_semibold().text_color(t.foreground).child("In the sidebar"))
        .child(div().text_size(12.5).text_color(t.muted).child(`${shown} of ${rows.length} shown`)))
      // As tall as its rows (a scroll area would take the whole pane), shrinking under the caption when the dialog is short.
      .child(v_flex().id("ws-set-list").h(rows.length * 39 + 1).flex_grow_0().flex_shrink_1().min_h(0).rounded(10).border_1().border_color(t.border).bg(t.background)
        .overflow_y_scrollbar().track_scroll(this.scroll).children(list))
      .child(div().flex_none().text_size(12).text_color(t.dim)
        .child("Save changes to update the sidebar. Hidden folders stay in the workspace menu, Agents and Specs."));
  }

  // Workspace details: where the workspace is, and its file and folder (name, group and color come later).
  details(t, d, button) {
    const section = (head, kids, caption = null) => v_flex().gap(6).flex_none().pb(14)
      .child(div().text_size(13).font_semibold().text_color(t.foreground).child(head))
      .child(v_flex().rounded(10).border_1().border_color(t.border).bg(t.background).children(kids.map((k, i) => k.when(i > 0, (el) => el.border_t_1().border_color(t.border)))))
      .when(Boolean(caption), (el) => el.child(div().text_size(12).text_color(t.dim).child(caption)));
    const line = (words, btn = null) => h_flex().min_h(44).px(12).py(6).gap(10).items_center()
      .child(div().flex_1().min_w(0).text_size(12.5).text_color(t.foreground).child(words)).when(Boolean(btn), (el) => el.child(btn));
    return v_flex().flex_1().min_h(0).overflow_y_scrollbar()
      .child(section("Root folder", [line(d.root ? tildeOf(d.root) : "No root folder")], "Herdr finds this workspace's folders and matches its spaces from here."))
      .child(section("Advanced", [
        line("Configuration file", button("ws-set-file", "Open workspace.jsonc", (cx) => this.openFile(cx), { small: true })),
        line(tildeOf(this.dir), button("ws-set-folder", "Open settings folder", (cx) => this.openFolder(cx), { small: true })),
      ]));
  }

  // The sheet over the dialog: discard, reload, a row's options, a removal's ask. Its buttons are the only stops.
  sheetView(t, d) {
    const s = this.sheet, stops = [];
    const lit = (id) => this.focus === id;
    const btn = (id, label, act, { danger = false, off = false } = {}) => {
      if (!off) stops.push({ id, act });
      return h_flex().id(id).h(32).px(13).items_center().rounded(8).border_1()
        .border_color(lit(id) ? t.accent : danger ? t.blocked : t.input).bg(danger ? t.blocked : t.raised)
        .text_color(danger ? t.solid_foreground : t.foreground).text_size(12.5).font_medium()
        .when(off, (el) => el.opacity(0.45))
        .when(!off, (el) => el.cursor_pointer().hover((h) => h.opacity(0.88)).on_click((_e, cx) => act(cx)))
        .child(label);
    };
    const dismiss = (cx) => { this.sheet = null; this.focus = this.back ?? null; cx.notify(); };
    const members = this.members().filter((p) => !this.removed.has(p));
    const label = s.path ? (projectRows(members).find((r) => r.path === s.path)?.label ?? s.path) : "";
    let head = "", words = "", buttons = [];
    if (s.kind === "discard") {
      head = "Discard changes?"; words = "Your saved workspace settings will stay as they are.";
      buttons = [btn("sh-keep", "Keep editing", dismiss), btn("sh-discard", "Discard changes", (cx) => { this.sheet = null; if (s.then) s.then(); else closeOverlay(props()?.overlay); cx.notify(); }, { danger: true })];
    } else if (s.kind === "reload") {
      head = "Replace this draft?"; words = "Reloading takes the settings saved now (by another window or the Projects +). Your edits here will be lost.";
      buttons = [btn("sh-keep", "Cancel", dismiss), btn("sh-reload", "Reload settings", (cx) => { this.sheet = null; this.focus = "tab-projects"; this.problem = null; this.loaded = null; this.read(cx); cx.notify(); }, { danger: true })];
    } else if (s.kind === "row") {
      // The only folder too: its remove sheet says why it stays and offers Hide from Projects.
      head = label; words = tildeOf(s.path);
      buttons = [btn("sh-keep", "Close", dismiss), btn("sh-remove", "Remove from workspace…", (cx) => { this.sheet = { kind: "remove", path: s.path }; this.focus = null; cx.notify(); }, { danger: true })];
    } else if (s.kind === "remove") {
      const w = removeWords({ label, ws: d?.name ?? this.name, last: members.length < 2 });
      head = w.title; words = `${w.body} It's saved with Save changes.`;
      buttons = [btn("sh-keep", "Cancel", dismiss), w.hide
        ? btn("sh-hide", "Hide from Projects", (cx) => { this.draft.add(s.path); dismiss(cx); })
        : btn("sh-removed", "Remove from workspace", (cx) => { this.removed.add(s.path); this.draft.delete(s.path); this.sheet = null; this.focus = "tab-projects"; cx.notify(); }, { danger: true })];
    }
    this.sheetStops = stops;
    // The safe choice is lit first (Keep editing, Cancel, Close): Space or Enter never drops or removes by default.
    if (this.focus === null && stops.length) this.focus = stops[0].id;
    return div().absolute().top(0).left(0).right(0).bottom(0).bg("#00000066").flex().items_center().justify_center()
      .child(v_flex().id("ws-set-sheet").w(420).p(18).gap(10).rounded(12).border_1().border_color(t.border).bg(t.popover)
        .child(div().text_size(14).font_semibold().text_color(t.foreground).child(head))
        .child(div().text_size(12.5).text_color(t.muted).child(words))
        .child(h_flex().pt(6).gap(8).justify_end().children(buttons)));
  }

  sheetKeys(e, cx) {
    const stops = this.sheetStops ?? [];
    if (e.key === "tab" && stops.length) {
      const at = stops.findIndex((s) => s.id === this.focus);
      this.focus = stops[(at + (e.modifiers?.shift ? -1 : 1) + stops.length) % stops.length].id;
      cx.stop_propagation();
      cx.notify();
      return;
    }
    if ((e.key === "space" || e.key === "enter") && !e.is_held) {
      const s = stops.find((x) => x.id === this.focus);
      if (s) { s.act(cx); cx.stop_propagation(); }
    }
  }
}

// The ask before a Projects row's Remove from workspace: what leaving the workspace means (projfacts.js removeWords),
// or, for the workspace's only folder, Hide from Projects instead. The list's copy does the edit (askProjects).
export class RemoveDialog {
  constructor(cx, { askProjects }) {
    this.askProjects = askProjects;
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.focus = null; // the lit button (Tab); none at first
  }
  render(_cx) {
    const t = theme(), a = props()?.removeAsk ?? {};
    const w = removeWords({ label: a.label ?? "", ws: a.wsName ?? "this workspace", last: Boolean(a.last) });
    const close = () => closeOverlay(props()?.overlay);
    const go = () => { this.askProjects({ action: w.hide ? "hide" : "remove", ws: a.ws, path: a.path }); close(); };
    const stops = [{ id: "ws-remove-cancel", act: close }, { id: "ws-remove-yes", act: go }];
    const btn = (id, label, act, danger = false) => h_flex().id(id).h(32).px(13).items_center().rounded(8).border_1()
      .border_color(this.focus === id ? t.accent : danger ? t.blocked : t.input).bg(danger ? t.blocked : t.raised).text_color(danger ? t.solid_foreground : t.foreground)
      .text_size(12.5).font_medium().cursor_pointer().hover((h) => h.opacity(0.88)).on_click(act).child(label);
    const keys = (e, cx) => {
      if (e.key === "tab") {
        const at = stops.findIndex((x) => x.id === this.focus);
        const next = at < 0 ? (e.modifiers?.shift ? stops.length - 1 : 0) : (at + (e.modifiers?.shift ? -1 : 1) + stops.length) % stops.length;
        this.focus = stops[next].id;
        cx.stop_propagation();
        cx.notify();
        return;
      }
      if ((e.key === "space" || e.key === "enter") && !e.is_held) {
        // The lit button; with none lit, Enter answers only the harmless Hide from Projects (a removal takes a press on it).
        const s = stops.find((x) => x.id === this.focus);
        if (s) s.act();
        else if (e.key === "enter" && w.hide) go();
        else return;
        cx.stop_propagation();
      }
    };
    return v_flex().id("ws-remove").track_focus(this.handle).size_full().p(18).gap(10).bg(t.popover).text_size(13)
      .on_key_down(keys)
      .child(div().text_size(15).font_semibold().text_color(t.foreground).child(w.title))
      .child(div().text_size(12.5).text_color(t.muted).child(w.body))
      .child(div().text_size(11.5).text_color(t.dim).truncate().child(tildeOf(a.path ?? "")))
      .child(div().flex_1())
      .child(h_flex().gap(8).justify_end().child(btn("ws-remove-cancel", "Cancel", close)).child(btn("ws-remove-yes", w.button, go, !w.hide)));
  }
}
