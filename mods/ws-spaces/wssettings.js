// Workspace settings: one named workspace's dialog (ws-spaces with props.settings: { ws, tab }), opened from the
// workspace menu's Workspace settings… (ws-switcher's gear, a workspace's right-click), the Projects +'s picker and
// the empty Projects list's Show folders. It opens over whatever is shown: no workspace, space or tab is switched.
//
// Projects: every folder of the workspace (its "folders", or what it finds in its root, read again here), each with
// a switch for its row in the sidebar's Projects list. Hiding writes "hiddenProjects" only (projfacts.js
// settingsText); the workspace menu, Agents and Specs keep the folder. Search narrows the rows by name or path and
// changes nothing; Repos only and Show all set every row's switch once (gone while a search is on). Choose folder…
// adds a folder at the end (another path to a folder already there lights that row instead); while the workspace
// finds its folders in the root, adding or removing one writes them all out first. A row's … has Remove from
// workspace, which asks first and offers Hide from Projects for the workspace's only folder instead. While the root
// is read: Reading folders… (read again when the root changes; Retry after a few seconds); a root that doesn't read:
// Retry (the draft stays); none found: Choose folder. Workspace details: the name (with
// the mark it makes), the group (one there is, a new one typed, or Clear; the switcher's rules, arrange.js) and the
// mark color (Herdr's six, or six hex digits), each written only when changed; then the root, and Open
// workspace.jsonc (Files' one-file editor, stacked on this dialog; a clean dialog follows what's saved there) and
// Open settings folder. A blank name or a bad hex says so beside its field and Save changes waits.
// Root folder's Change… picks a new root into the draft (nothing written; Undo takes it back): it's read first (a
// root that doesn't read can't be saved; the root it is already changes nothing), and Save changes becomes Review
// root change (the new root read again for the draft as it is now): both roots, every folder's old and new path (hidden ones too, fixed ones Unchanged, missing and
// doubled ones flagged; while the workspace finds its folders, what each root holds), Back (edits kept), Cancel, and
// Change root and save, which reads the root again and asks again if anything changed (projfacts.js rootChange).
//
// Edits are a draft until Save changes, which writes the workspace's own workspace.jsonc once, only when the file
// still holds the text the draft was made on (writeTextFile's expected): changed meanwhile (another window, the +),
// the draft stays and Reload… is offered; a clean dialog follows the file. A file that doesn't read is never written
// over: it opens floating in Files' one-file editor, stacked on this dialog. A file or workspace gone is never made
// again. Esc, × and Cancel ask before dropping edits; nothing closes it while it writes.
//
// Connectors (connview.js): the workspace's connected accounts, read through this Mac's Claude accounts' connectors and
// gh. It acts at once through the switcher's connector store; nothing there is part of Save changes. While it adds or
// removes an account, that step's own two buttons take the footer's place (its Cancel drops the step, not the dialog).
//
// Keys: Tab and Shift-Tab walk every control (the two sections, Repos only, Show all, the search field, Choose
// folder…, each row's switch and …; the name, group and hex fields, each group, Clear and each swatch; Undo and
// Change…; the buttons), Space or Enter presses the lit one, ↑ ↓ move between the rows' switches (↓ from the search
// field to the first row), Esc in the search field clears it, ⌘/Ctrl-Enter presses the main button.
//
// RemoveDialog: the ask before a Projects row's Remove from workspace (ws-spaces with props.removeAsk). Tab lights
// Cancel and the other button, Space or Enter presses the lit one; with none lit, Enter answers only Hide from Projects.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, InputState, Input } from "gpui-base";
import { theme, shared, setShared, props, closeOverlay, readTextFile, writeTextFile, home, notify, pickFolder } from "herdr";
import * as fs from "fs/promises";
import { exec } from "./posix.js";
import { projectPaths, projectRows, hiddenNow, settingsText, removeWords, parseJsonc, matchRows, bulkHidden,
  hexColor, detailsNow, detailsText, groupHint, groupAsk, groupNames, rootChange, rootText, scanDue } from "./projfacts.js";
import { openFloating } from "./floatfile.js";
import { connectorsView, steady } from "./connview.js";
import { serviceOf, usageRows, usageDigest, monthStartOf } from "./connfacts.js";

export const SETTINGS_SIZE = { width: 640, height: 600 };

const strip = (p) => (p.length > 1 ? String(p).replace(/[\\/]+$/, "") : String(p));
const tildeOf = (p) => { const h = home(); return p && h && (p === h || p.startsWith(h + "/")) ? `~${p.slice(h.length)}` : p ?? ""; };
const parentOf = (p) => { const s = strip(p), at = s.lastIndexOf("/"); return at > 0 ? s.slice(0, at) : s; };
const sameSet = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));
// How often an open dialog reads its file again (another window, the +, a hand edit).
const LOOK_MS = 1000;
// How long Reading folders… waits before it offers Retry (a slow disk, a network folder).
const SLOW_MS = 3000;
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
    this.tab = ["details", "connectors"].includes(p.settings?.tab) ? p.settings.tab : "projects";
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.scroll = ScrollHandle.new();
    this.focus = `tab-${this.tab}`; // the lit control (keys); null: none lit
    this.facts = {}; // path -> "g" (a git repository), "y" (a folder), "n" (missing)
    this.saved = new Set(); // paths the file hides (dirty() and the rows look only at members)
    this.draft = new Set(); // paths the dialog hides
    this.removed = new Set(); // folders taken out of the workspace in the draft
    this.added = []; // folders added in the draft (Choose folder…), at the end of the list
    this.scan = null; // the root read here while the workspace finds its folders in it: { root, at, state: "loading" | "ok" | "unreadable", children, slow }
    this.scanSeq = 0; // each read of the root has its number: one that comes back after another started is dropped
    this.note = null; // a word over the list (a folder chosen that's there already)
    this.searching = false; // the search field has the keyboard
    this.searchIn = InputState.new({ value: "", placeholder: "Search folders" });
    this.searchIn.on("change", (_e, cx) => { this.note = null; this.scroll.scroll_to_item(0); cx.notify(); });
    this.searchIn.on("focus", (_e, cx) => { this.searching = true; this.focus = "ws-set-search"; cx.notify(); });
    this.searchIn.on("blur", (_e, cx) => { this.searching = false; cx.notify(); });
    // Workspace details: the name, group and mark color fields (their values are the draft; take() sets them).
    this.typing = null; // the details field that has the keyboard (its focus event), else null
    this.nameIn = InputState.new({ value: "", placeholder: "Workspace name" });
    this.groupIn = InputState.new({ value: "", placeholder: "No group" });
    this.colorIn = InputState.new({ value: "", placeholder: "#5b8def" });
    for (const [id, input] of [["ws-set-name", this.nameIn], ["ws-set-group", this.groupIn], ["ws-set-hex", this.colorIn]]) {
      input.on("change", (_e, cx) => { this.saveError = null; cx.notify(); });
      input.on("focus", (_e, cx) => { this.typing = id; this.focus = id; cx.notify(); });
      input.on("blur", (_e, cx) => { if (this.typing === id) this.typing = null; cx.notify(); });
    }
    this.from = { name: "", group: "", color: "" }; // the details as the file had them (color: the hex the field showed)
    this.swatch = null; // the theme color a swatch click picked (written by its name while the field still shows its hex)
    this.loaded = null; // the file's text the draft was made on
    this.problem = null; // { kind: "invalid" | "gone" | "unread", detail }
    this.conflict = false; // the file changed under a draft
    this.saving = false;
    this.saveError = null;
    this.sheet = null; // { kind: "discard" | "reload" | "row" | "remove", path?, then? }
    // A new root chosen (Change…): { path, state: "checking" | "ok" | "unreadable", detail, next, facts, real, key }.
    // Each read has its number (rootSeq): a read that comes back after another root was chosen, or Undo, is dropped.
    this.root = null;
    this.rootSeq = 0;
    this.rootNote = null; // a word under Root folder (the folder chosen is the root already)
    this.view = "settings"; // "review": Review root change, over both sections
    this.reviewed = null; // the preview (its key) the person was shown; Change root and save writes only that one
    this.reviewNote = null; // why the preview changed before it was confirmed
    // Connectors (connview.js): the name field (rename, or a new account's name), the account being added, the last ask and its error.
    this.connNameIn = InputState.new({ value: "", placeholder: "Account name" });
    this.connNameIn.on("change", (_e, cx) => cx.notify());
    this.connNameIn.on("focus", (_e, cx) => { this.typing = "ws-set-conn-name"; this.focus = "ws-set-conn-name"; cx.notify(); });
    this.connNameIn.on("blur", (_e, cx) => { if (this.typing === "ws-set-conn-name") this.typing = null; cx.notify(); });
    this.connAdd = null; this.connRenaming = null; this.connWaiting = null; this.connError = null; this.connDisconnect = null; this.connSaid = null;
    // Opened from a source's Setup (Add a Slack account…): straight on adding that service's account.
    if (this.tab === "connectors" && serviceOf(p.settings?.connect)?.ready) this.connAdd = { service: p.settings.connect, step: "pick", account: null };
    this.read(cx);
    this.scanRoot(cx);
    cx.timer.every(LOOK_MS, (cx) => this.look(cx));
  }

  def() { return (shared("workspaces.defs") ?? []).find((d) => d.id === this.wsId && d.dir === this.dir) ?? null; }
  // The workspace finds its folders in its root (no "folders" list, and the root isn't the project itself).
  finds() { const d = this.def(); return Boolean(d && !d.error && !d.folders?.length && d.root); }
  // Its folders as the file has them; while it finds them in the root, from this dialog's own read of the root.
  members() {
    const d = this.def();
    if (!d || d.error) return [];
    return projectPaths(this.finds() && this.scan?.state === "ok" ? { ...d, children: this.scan.children } : d);
  }
  // The rows of the list: the members not taken out, then the folders added.
  rowPaths() { return [...this.members().filter((p) => !this.removed.has(p)), ...this.added]; }
  // The root isn't read (yet, or it doesn't read): the members aren't known, so nothing is saved.
  unscanned() { return this.finds() && this.scan?.state !== "ok"; }
  dirty() { return Boolean(this.root) || this.projectsDirty() || this.detailsDirty(); }
  projectsDirty() {
    const m = new Set(this.members().map(strip));
    const was = new Set([...this.saved].filter((x) => m.has(x))), now = new Set([...this.draft].filter((x) => m.has(x) && !this.removed.has(x)));
    return this.removed.size > 0 || this.added.length > 0 || !sameSet(was, now);
  }
  // The details as they'd be written: each field undefined while it says what the file says (so a custom value
  // stays exactly as written), else its new value. bad: { name?, color? } the words beside a field that can't save.
  details() {
    const out = {}, bad = {};
    const name = this.nameIn.value().trim();
    if (!name) bad.name = "Enter a workspace name.";
    else if (name !== this.from.name) out.name = name;
    const { group, hint } = groupHint(this.groupIn.value(), this.groups(), this.from.group);
    if (group !== this.from.group) out.group = group;
    const typed = this.colorIn.value().trim(), hex = hexColor(typed);
    if ((hex ?? typed) !== this.from.color) {
      if (!hex) bad.color = "Use six hex digits, like #5b8def.";
      else out.color = this.swatch && this.MARK[this.swatch] === hex ? this.swatch : hex;
    }
    return { out, bad, hint, name, hex: hex ?? (typed ? null : this.from.color) };
  }
  detailsDirty() { const d = this.details(); return Object.keys(d.out).length > 0 || Object.keys(d.bad).length > 0; }
  detailsBad() { return Object.keys(this.details().bad).length > 0; }
  groups() { return groupNames(shared("workspaces.defs") ?? [], shared("workspaces.order") ?? {}); }
  query() { return this.searchIn.value().trim(); }
  // The search field has the keyboard: it said so, or Tab lit it (the field's own focus event may come late).
  inSearch() { return this.searching || this.focus === "ws-set-search"; }
  // Connectors is adding or removing an account (connview.js), with its own two buttons.
  connStep() { return this.view === "settings" && this.tab === "connectors" && Boolean(this.connAdd || this.connDisconnect); }
  // The text fields Tab walks into, by their stop's id.
  inputs() { return { "ws-set-search": this.searchIn, "ws-set-name": this.nameIn, "ws-set-group": this.groupIn, "ws-set-hex": this.colorIn, "ws-set-conn-name": this.connNameIn }; }
  // A text field has the keyboard (Space and Enter type there): the one that said so, or the lit stop's.
  inInput() { return this.inSearch() || Boolean(this.typing) || this.focus in this.inputs(); }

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
  take(text, cx) {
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
    this.takeDetails(text);
    // Every path the file hides, not only today's members: the switcher may not have read the file yet.
    this.saved = new Set(now.all);
    this.draft = new Set(now.all);
    this.removed = new Set();
    this.added = [];
    this.note = null;
    this.conflict = false;
    this.saveError = null;
    this.dropRoot();
    if (cx) this.followRoot(cx);
  }

  // The name, group and color fields from the file. The color field shows the mark's hex: the file's own, a theme
  // color's (ansi1..ansi6), or, with none written, the one the switcher gives it by its place in the list.
  takeDetails(text) {
    const now = detailsNow(text, this.wsId) ?? { name: this.name, group: "", color: null };
    const all = shared("workspaces.defs") ?? [];
    const c = now.color ?? PALETTE[Math.max(0, all.findIndex((x) => x.id === this.wsId)) % PALETTE.length];
    this.from = { name: now.name, group: now.group, color: hexColor(c) ?? this.MARK[c] ?? "" };
    this.nameIn.set_value(now.name);
    this.groupIn.set_value(now.group);
    this.colorIn.set_value(this.from.color);
    this.swatch = null;
  }

  // The root's folders, read here (the switcher's list may be older): only while the workspace finds them there.
  // A read that fails shows Retry and leaves the draft as it is. Each read keeps the root it's for (scan.root).
  scanRoot(cx) {
    const d = this.def(), seq = ++this.scanSeq;
    if (!this.finds()) { this.scan = null; return; }
    const root = d.root;
    this.scan = { root, at: Date.now(), state: "loading" };
    cx.spawn(async (cx) => {
      let next;
      try {
        const list = await fs.readdir(root, { withFileTypes: true });
        next = { root, state: "ok", children: list.filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => e.name).sort() };
      } catch (e) {
        // "cannot list `x`: Permission denied (os error 13)" says "permission denied".
        const why = String(e?.message ?? e).split("\n")[0].replace(/^.*`:\s*/, "").replace(/\s*\(os error \d+\)\s*$/, "");
        next = { root, state: "unreadable", detail: why ? why[0].toLowerCase() + why.slice(1) : "" };
      }
      if (seq !== this.scanSeq) return;
      this.scan = next;
      this.checkFolders(cx);
      cx.notify();
    });
  }
  // The read of the root that the workspace needs now: one when it starts finding its folders there (a broken file
  // fixed) or its root changed (another window), none when it stops; a slow one offers Retry.
  followRoot(cx) {
    const due = scanDue(this.scan, { finds: this.finds(), root: this.def()?.root ?? "", now: Date.now(), slowMs: SLOW_MS });
    if (due === "scan" || due === "drop") { this.scanRoot(cx); cx.notify(); }
    else if (due === "slow") { this.scan.slow = true; cx.notify(); }
  }

  // Connectors > Usage: this workspace's usage.jsonl read again every 4 s while it's shown (outside render).
  loadUsage(cx, force = false) {
    if (this.usageLoading || (!force && Date.now() - (this.usage?.at ?? 0) < 4000)) return;
    this.usageLoading = true;
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(`${home()}/.herdr/connectors/${this.wsId}/usage.jsonl`).catch(() => null);
        // Thousands of lines, appended to: worked out again only when the file changed (its length and last bytes) or the month
        // turned. The digest (the month's summary per service, the day the records start, the newest rows of each list) is what
        // render reads: render has 50 ms and never walks the rows.
        const month = monthStartOf(Date.now());
        const stamp = `${month}:${text == null ? -1 : text.length}:${text == null ? "" : text.slice(-120)}`;
        this.usage = this.usageStamp === stamp && this.usage ? { ...this.usage, at: Date.now() } : { at: Date.now(), ...usageDigest(usageRows(text ?? ""), month) };
        this.usageStamp = stamp;
      } finally { this.usageLoading = false; }
      cx.notify();
    });
  }

  // Each second: the file as it is now. A clean dialog follows it; a draft made on older text keeps its edits and
  // can't save until Reload… (the conflict). Not while it writes: its own write isn't someone else's.
  look(cx) {
    // Connectors follows the switcher's store (an identity read finishing, accounts looked at): drawn again each second while shown.
    if (this.tab === "connectors" && this.view === "settings") { cx.notify(); if (this.connPane === "usage") this.loadUsage(cx); }
    if (this.saving || !this.file) return;
    this.followRoot(cx);
    cx.spawn(async (cx) => {
      const text = await readTextFile(this.file).catch(() => undefined);
      if (text === undefined || this.saving) return;
      if (text === null) { if (this.problem?.kind !== "gone") { this.problem = { kind: "gone" }; cx.notify(); } return; }
      if (text === this.loaded && !this.problem) return;
      // A draft the file now says anyway (saved from another copy, the same ticks in the +) isn't a conflict.
      const now = this.removed.size || this.added.length ? null : hiddenNow(text, this.members(), home());
      const draftNow = new Set([...this.draft].filter((x) => this.members().map(strip).includes(x)));
      if (this.problem || !this.dirty() || (now && sameSet(now.hidden, draftNow) && !this.detailsDirty() && !this.root)) { this.take(text, cx); this.checkFolders(cx); cx.notify(); return; }
      if (!this.conflict) { this.conflict = true; cx.notify(); }
    });
  }

  // Which members are git repositories, plain folders or missing (one sh run; no folder is changed).
  checkFolders(cx) {
    const paths = this.rowPaths();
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
  // Projects and Workspace details go in the same write; the root needs reading only for a Projects edit.
  canSave() {
    return !this.saving && !this.conflict && !this.problem && Boolean(this.loaded) && this.dirty() && !this.detailsBad()
      && !(this.projectsDirty() && this.unscanned()) && !(this.root && (this.root.state !== "ok" || this.root.checking || !this.change()));
  }
  save(cx) {
    if (!this.canSave()) return;
    const members = this.members(), added = [...this.added], loaded = this.loaded, file = this.file;
    const projects = this.projectsDirty(), details = this.details().out, id = this.wsId;
    // A new root: only the preview the person confirmed (the same draft, the same folders found there).
    const moving = this.root ? this.change() : null;
    if (this.root && (!moving || this.root.key !== this.reviewed)) return;
    this.saving = true;
    this.saveError = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const now = await readTextFile(file);
        if (now === null) { this.problem = { kind: "gone" }; return; }
        if (now !== loaded) { this.conflict = true; return; }
        const out = moving ? rootText(loaded, moving, { add: added, home: home() })
          : projects ? settingsText(loaded, { members, hide: this.draft, remove: [...this.removed], add: added, home: home() }) : { text: loaded };
        const res = out.error ? out : detailsText(out.text, details);
        if (res.error === "invalid") { this.problem = { kind: "invalid", detail: "" }; this.view = "settings"; return; }
        if (res.error === "last") { this.saveError = "A workspace keeps at least one folder. Hide it from Projects instead."; return; }
        if (res.error) { this.saveError = "The change couldn't be written safely. Nothing was saved."; return; }
        if (res.text !== loaded) await writeTextFile(file, res.text, loaded);
        // A new group: the switcher's menu order with the workspace in it, the rest where they were (its own
        // ask; the file already says the group, so the switcher only saves the order).
        if (details.group !== undefined) setShared("workspaces.arrange", groupAsk(shared("workspaces.defs") ?? [], shared("workspaces.order") ?? {}, id, details.group || null, Date.now()));
        this.saving = false;
        notify({ title: "Workspace settings saved", body: details.name ?? this.name, level: "info" });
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
    this.note = null;
    cx.notify();
  }

  // Repos only / Show all: every row's switch, once (folders that turn up later follow the usual rules).
  bulk(kind, cx) {
    if (this.saving) return;
    this.draft = bulkHidden(this.draft, this.rowPaths(), this.facts, kind);
    this.saveError = null;
    this.note = null;
    cx.notify();
  }

  clearSearch(cx) { this.searchIn.set_value(""); this.note = null; cx.notify(); }

  // Choose folder…: the system's folder picker; cancelled, the draft stays as it was.
  chooseFolder(cx) {
    if (this.saving) return;
    cx.spawn(async (cx) => {
      const path = await pickFolder({ prompt: "Add to workspace" }).catch(() => null);
      if (path) this.addFolder(path, cx);
    });
  }
  // A folder for the workspace: a new one goes at the end of the list, shown. Where it really is decides (pwd -P):
  // another path to a row (a symlink, a trailing /) lights that row instead; a folder taken out in this draft
  // comes back where it was.
  addFolder(path, cx) {
    if (this.saving) return;
    const p = strip(String(path)), rows = this.rowPaths(), out = [...this.removed];
    cx.spawn(async (cx) => {
      let reals = [];
      try {
        const r = await exec("sh", ["-c", 'for p; do (cd "$p" 2>/dev/null && pwd -P) || printf "%s\\n" "$p"; done', "sh", p, ...rows, ...out], { timeout: 15000 });
        reals = r.stdout.split("\n");
      } catch {}
      const real = reals[0] || p;
      const same = (q, k) => strip(q) === p || (reals[k] && reals[k] === real);
      const at = rows.findIndex((q, k) => same(q, k + 1));
      const back = at < 0 ? out.findIndex((q, k) => same(q, k + 1 + rows.length)) : -1;
      let to = p;
      if (at >= 0) {
        to = rows[at];
        const label = projectRows(rows).find((r) => r.path === to)?.label ?? to;
        this.note = `${label} is already in this workspace. Use its switch to show or hide it in Projects.`;
      } else if (back >= 0) {
        to = out[back];
        this.removed.delete(to);
        this.note = null;
      } else {
        this.added.push(p);
        this.draft.delete(p);
        this.note = null;
      }
      this.saveError = null;
      this.searchIn.set_value("");
      this.focus = `sw:${to}`;
      this.revealPath = to;
      this.checkFolders(cx);
      cx.notify();
    });
  }

  // A swatch: the field shows its hex; it's written by its name (ansi1..ansi6), as the switcher writes them.
  pickColor(c, cx) {
    this.colorIn.set_value(this.MARK[c]);
    this.swatch = c;
    this.saveError = null;
    cx.notify();
  }

  // --- The root (Workspace details' Change…): staged in the draft, read, reviewed, then saved with the rest ---

  // The root change as it would be saved now (projfacts.js rootChange): null without a new root read.
  change() {
    const r = this.root;
    if (!r || r.state !== "ok" || !this.loaded) return null;
    return rootChange(this.loaded, { members: this.members(), added: this.added, removed: [...this.removed], hide: this.draft,
      to: r.path, next: r.next, real: r.real, home: home() });
  }
  dropRoot() { this.root = null; this.rootSeq++; this.view = "settings"; this.reviewed = null; this.reviewNote = null; }
  chooseRoot(cx) {
    if (this.saving) return;
    cx.spawn(async (cx) => {
      const path = await pickFolder({ prompt: "Choose the root folder" }).catch(() => null);
      if (path) this.stageRoot(path, cx);
    });
  }
  // A root chosen: read it (nothing is written). The root it is already (where both really are): nothing staged.
  // again: the same root read once more before it's saved; the preview stays up meanwhile. then(cx): after the read.
  stageRoot(path, cx, { again = false, then = null } = {}) {
    const p = strip(String(path)), seq = ++this.rootSeq, cur = this.def()?.root ?? "";
    if (again && this.root) this.root.checking = true;
    else { this.root = { path: p, state: "checking" }; this.rootNote = null; }
    this.saveError = null;
    cx.notify();
    cx.spawn(async (cx) => {
      const look = await this.readRoot(p, cur);
      if (seq !== this.rootSeq) return;
      if (look.same) { this.dropRoot(); this.rootNote = `${tildeOf(p)} is this workspace's root already.`; }
      else this.root = { path: p, ...look };
      then?.(cx);
      cx.notify();
    });
  }
  // What the new root holds: whether it reads, what the workspace would find there (without a "folders" list: its
  // folders, or itself when it's the project, the switcher's rule), and whether each folder the preview names is
  // there (facts: "n" missing) and where it really is (real, so two paths to one folder are one row).
  async readRoot(p, cur) {
    const sh = async (script, args) => { try { return (await exec("sh", ["-c", script, "sh", ...args], { timeout: 15000 })).stdout.split("\n"); } catch { return []; } };
    const reals = await sh('for p; do (cd "$p" 2>/dev/null && pwd -P) || echo; done', [p, cur]);
    if (reals[0] && cur && reals[0] === reals[1]) return { same: true };
    let list;
    try { list = await fs.readdir(p, { withFileTypes: true }); } catch (e) {
      const why = String(e?.message ?? e).split("\n")[0].replace(/^.*`:\s*/, "").replace(/\s*\(os error \d+\)\s*$/, "");
      return { state: "unreadable", detail: why ? why[0].toLowerCase() + why.slice(1) : "" };
    }
    const d = this.def(), children = list.filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => e.name).sort();
    let next = [];
    if (d && (!d.folders?.length || d.rootFolder)) {
      const git = async (q) => { try { return (await fs.readdir(q)).includes(".git"); } catch { return false; } };
      let project = list.some((e) => e.name === ".git");
      if (!project) {
        let repos = false;
        for (const c of children) if (await git(`${p}/${c}`)) { repos = true; break; }
        project = !repos && list.some((e) => !e.isDirectory() && !e.name.startsWith("."));
      }
      next = project ? [p] : children.map((c) => `${p}/${c}`);
    }
    // The paths the preview shows, checked in one sh run: missing, else where it really is.
    const draft = this.loaded ? rootChange(this.loaded, { members: this.members(), added: this.added, removed: [...this.removed], hide: this.draft, to: p, next, home: home() }) : null;
    const paths = [...new Set((draft?.rows ?? []).map((r) => r.next).filter(Boolean))];
    const out = paths.length ? await sh('for p; do (cd "$p" 2>/dev/null && pwd -P) || echo; done', paths) : [];
    const facts = {}, real = {};
    paths.forEach((q, i) => { if (!out[i]) facts[q] = "n"; else if (out[i] !== q) real[q] = out[i]; });
    return { state: "ok", next, facts, real, key: JSON.stringify([next, facts, real]) };
  }
  // Save changes with a new root: the review first (the current draft, both roots, every path). The new root is read
  // again for the draft as it is now (a folder added since it was chosen gets its Missing or Same folder as…); one
  // that doesn't read any more stays on the settings, where Root folder says so.
  review(cx) {
    if (!this.canSave()) return;
    this.stageRoot(this.root.path, cx, { again: true, then: () => {
      if (!this.root || this.root.state !== "ok" || !this.change()) return;
      this.view = "review";
      this.reviewed = this.root.key;
      this.reviewNote = null;
      this.focus = "ws-set-confirm";
    } });
  }
  // Change root and save: the root read once more; anything different from what was shown (its folders, a folder
  // gone, the root not readable any more) shows the new preview and asks again; else the one write.
  confirmRoot(cx) {
    if (!this.root || this.saving || this.root.checking) return;
    const shown = this.reviewed;
    this.stageRoot(this.root.path, cx, { again: true, then: (cx) => {
      if (!this.root) return;
      if (this.root.state !== "ok") { this.reviewNote = `Can't read ${tildeOf(this.root.path)} any more${this.root.detail ? ` (${this.root.detail})` : ""}. Go back and pick a different root, or check access.`; return; }
      if (this.root.key !== shown) { this.reviewed = this.root.key; this.reviewNote = "The folders at the new root changed since this was shown. Check the paths again."; return; }
      this.save(cx);
    } });
  }
  // The main button (and ⌘/Ctrl-Enter): with a new root, the review, then its confirm; else Save changes.
  // Nothing while Connectors adds or removes an account: Save changes isn't there to see.
  primary(cx) {
    if (this.connStep()) return;
    if (this.view === "review") this.confirmRoot(cx);
    else if (this.root) this.review(cx);
    else this.save(cx);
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
    // Esc in the search field with words in it clears them; else it closes (asking first with a draft).
    const onClose = (_e, cx) => {
      cx.stop_propagation();
      if (this.inSearch() && !this.sheet && this.query()) { this.clearSearch(cx); return; }
      this.close(cx);
    };
    // A text field gives the keyboard back to the dialog when Tab (or ↓ from the search field) leaves it.
    const leaveSearch = () => {
      if (!this.inInput()) return;
      for (const input of Object.values(this.inputs())) input.blur();
      this.searching = false;
      this.typing = null;
      this.handle.focus();
    };
    const keys = (e, cx) => {
      const mod = e.modifiers?.platform || e.modifiers?.control;
      if (e.key === "enter" && mod && !this.sheet) { this.primary(cx); cx.stop_propagation(); return; }
      if (e.key === "tab") {
        if (!stops.length) return;
        const at = stops.findIndex((s) => s.id === this.focus);
        const next = at < 0 ? (e.modifiers?.shift ? stops.length - 1 : 0) : (at + (e.modifiers?.shift ? -1 : 1) + stops.length) % stops.length;
        const field = this.inputs()[stops[next].id];
        if (field) { this.typing = null; field.focus(); } else leaveSearch();
        this.reveal(stops[next].id);
        cx.stop_propagation();
        cx.notify();
        return;
      }
      // Typing in a text field: its own keys (Space is a space, Enter does nothing here); ↓ goes from the search
      // field to the rows.
      if (this.inInput()) {
        if (e.key === "down" && this.inSearch()) {
          const first = stops.find((s) => s.id.startsWith("sw:"));
          if (first) { leaveSearch(); this.reveal(first.id); cx.notify(); }
          cx.stop_propagation();
        }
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
    } else if (this.view === "review" && this.root) {
      // Review root change: both roots and every path, over the two sections (Back returns to them, edits kept).
      const banner = this.conflict ? "This workspace changed elsewhere. Go back and reload to see what's saved now."
        : this.saveError ?? this.reviewNote;
      body = v_flex().flex_1().min_h(0).px(20).pt(14).pb(6)
        .when(Boolean(banner), (el) => el.child(div().mb(10).px(12).py(8).rounded(8).border_1().flex_none()
          .border_color(this.saveError ? t.blocked : t.working).text_size(12.5).text_color(t.foreground).child(banner)))
        .child(this.reviewView(t, d));
      const busy = this.saving || this.root.checking;
      foot = this.footer(t, this.saving ? `Saving ${d.name}…` : "", [
        button("ws-set-cancel", "Cancel", (cx) => this.close(cx), { off: busy }),
        button("ws-set-back", "Back", (cx) => { this.view = "settings"; this.tab = "details"; this.reviewNote = null; this.focus = "ws-set-root"; cx.notify(); }, { off: busy }),
        button("ws-set-confirm", steady(this.saving ? "Saving…" : this.root.checking ? "Checking…" : "Change root and save", ["Saving…", "Checking…", "Change root and save"]), (cx) => this.confirmRoot(cx),
          { primary: true, off: busy || !this.canSave() }),
      ]);
    } else {
      const nav = h_flex().px(20).gap(18).flex_none().border_b_1().border_color(t.border)
        .children([["projects", "mods/workspace-chrome/folder.svg", "Projects"], ["details", "mods/workspace-chrome/settings.svg", "Workspace details"], ["connectors", "mods/workspace-chrome/layers.svg", "Connectors"]].map(([id, ic, label]) => {
          const sid = stop(`tab-${id}`, (cx) => { this.tab = id; cx.notify(); });
          const on = this.tab === id;
          return h_flex().id(sid).h(36).gap(7).items_center().cursor_pointer().border_b_2().border_color(on ? t.accent : "#00000000")
            .text_size(13).text_color(on ? t.foreground : t.muted).when(on, (el) => el.font_medium())
            .when(lit(sid), (el) => el.bg(t.hover)).hover((s) => s.text_color(t.foreground))
            .on_click((_e, cx) => { this.focus = sid; this.tab = id; cx.notify(); })
            .child(svg(ic).size(14).flex_none()).child(label);
        }));
      const banner = this.conflict ? "This workspace changed elsewhere. Reload to replace your draft with what's saved now."
        : this.saveError ?? (this.tab === "projects" ? this.note : null);
      // Drawn first: an answer it takes here can end its Add or Remove, and the footer is there again.
      const shown = this.tab === "projects" ? this.projects(t, d, { stop, lit, button }) : this.tab === "connectors" ? connectorsView(this, t, d, { stop, lit, button }) : this.detailsView(t, d, { stop, lit, button });
      const pane = v_flex().flex_1().min_h(0).px(20).pt(14).pb(this.connStep() ? 14 : 6)
        .when(Boolean(banner), (el) => el.child(div().mb(10).px(12).py(8).rounded(8).border_1()
          .border_color(this.conflict ? t.working : this.saveError ? t.blocked : t.input)
          .text_size(12.5).text_color(t.foreground).child(banner)))
        .child(shown);
      const rs = this.root?.state;
      const msg = this.saving ? `Saving ${d.name}…` : this.conflict ? "Changed elsewhere" : this.detailsBad() ? "Check Workspace details."
        : rs === "checking" ? "Reading the new root…" : rs === "unreadable" ? "Can't read the new root" : rs ? "Root folder will change"
        : this.dirty() ? "Unsaved changes" : "";
      foot = this.connStep() ? null : this.footer(t, msg, [
        button("ws-set-cancel", "Cancel", (cx) => this.close(cx), { off: this.saving }),
        this.conflict
          ? button("ws-set-reload", "Reload…", (cx) => this.ask({ kind: "reload" }, cx))
          : button("ws-set-save", steady(this.saving ? "Saving…" : this.root?.checking ? "Checking…" : this.root ? "Review root change" : this.saveError ? "Retry save" : "Save changes",
            ["Save changes", "Saving…", "Retry save", "Checking…", "Review root change"]), (cx) => this.primary(cx),
            { primary: true, off: !this.canSave() }),
      ]);
      body = v_flex().flex_1().min_h(0).child(nav).child(pane);
    }
    this.stops = stops;
    const sheet = this.sheet ? this.sheetView(t, d) : null;
    return v_flex().id("ws-settings").track_focus(this.handle).size_full().min_h(0).relative().bg(t.popover).text_size(13)
      .on_action("overlay.close", onClose).on_action("tab.close", onClose).on_action("pane.close", onClose)
      .on_key_down((e, cx) => (this.sheet ? this.sheetKeys(e, cx) : keys(e, cx)))
      .child(title).child(body).when(Boolean(foot), (el) => el.child(foot))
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

  centered(t, head, words, buttons, icon = "file-text") {
    return v_flex().flex_1().min_h(0).px(40).gap(10).items_center().justify_center()
      .child(svg(`mods/workspace-chrome/${icon}.svg`).size(24).text_color(t.dim))
      .child(div().text_size(14).font_semibold().text_color(t.foreground).child(head))
      .child(div().max_w(440).text_size(12.5).text_color(t.muted).text_center().child(words))
      .when(buttons.length > 0, (el) => el.child(h_flex().pt(4).gap(8).children(buttons)));
  }

  // Projects: the workspace's folders, each with its switch for the sidebar's row; above them the count, Repos only
  // and Show all, the search field and Choose folder….
  projects(t, d, { stop, lit, button }) {
    const root = d.root ? strip(d.root) : "";
    const choose = (id, label, primary = false) => button(id, label, (cx) => this.chooseFolder(cx), { primary, off: this.saving, icon: "mods/workspace-chrome/plus.svg", small: !primary });
    // While the workspace finds its folders in the root: the root being read, or not readable (Retry; the draft stays).
    if (this.finds() && this.scan?.state !== "ok") {
      if (this.scan?.state === "unreadable") {
        return this.centered(t, "Can't read the root folder", `${tildeOf(root)} is unavailable${this.scan.detail ? ` (${this.scan.detail})` : ""}. Check access and try again.`,
          [button("ws-set-rescan", "Retry", (cx) => { this.scanRoot(cx); cx.notify(); }, { primary: true })], "folder");
      }
      return this.centered(t, "Reading folders…", `Looking for project folders in ${tildeOf(root)}.${this.scan?.slow ? " This is taking a while." : ""}`,
        this.scan?.slow ? [button("ws-set-rescan", "Retry", (cx) => { this.scanRoot(cx); cx.notify(); })] : [], "spinner");
    }
    const all = projectRows(this.rowPaths());
    if (!all.length) {
      return this.centered(t, "No project folders", `${root ? `${tildeOf(root)} has no folders yet. ` : ""}Choose a folder to add to ${d.name}.`,
        [choose("ws-set-choose", "Choose folder…", true)], "folder");
    }
    const q = this.query();
    const rows = matchRows(all, q, home());
    const shown = all.filter((r) => !this.draft.has(r.path)).length;
    const repos = all.some((r) => this.facts[r.path] === "g");
    this.rowIndex = new Map(rows.map((r, i) => [r.path, i]));
    if (this.revealPath && this.rowIndex.has(this.revealPath)) { this.scroll.scroll_to_item(this.rowIndex.get(this.revealPath)); this.revealPath = null; }
    // Repos only and Show all act on the whole list, so they're there only while no search narrows it.
    const head = h_flex().gap(8).items_center().flex_none()
      .child(div().text_size(13).font_semibold().text_color(t.foreground).child("In the sidebar"))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.muted).child(`${shown} of ${all.length} shown`))
      .when(!q, (el) => el
        .child(button("ws-set-repos", "Repos only", (cx) => this.bulk("repos", cx), { small: true, off: this.saving || !repos, icon: "mods/workspace-chrome/git-branch.svg" }))
        .child(button("ws-set-all", "Show all", (cx) => this.bulk("all", cx), { small: true, off: this.saving })));
    const sid = stop("ws-set-search", () => this.searchIn.focus());
    const search = h_flex().id(sid).flex_1().min_w(0).h(30).relative().items_center()
      .child(Input.new(this.searchIn).w_full().h(30).pl(30).pr(10).rounded(8).border_1()
        .border_color(this.searching || lit(sid) ? t.accent : t.input).bg(t.background).text_size(12.5).text_color(t.foreground))
      .child(div().absolute().left(10).top(8).text_color(t.dim).child(svg("mods/workspace-chrome/search.svg").size(14)));
    const tools = h_flex().gap(8).items_center().flex_none().child(search).child(choose("ws-set-add", "Choose folder…"));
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
    const body = rows.length
      // As tall as its rows (a scroll area would take the whole pane), shrinking under the caption when the dialog is short.
      ? v_flex().id("ws-set-list").h(rows.length * 39 + 1).flex_grow_0().flex_shrink_1().min_h(0).rounded(10).border_1().border_color(t.border).bg(t.background)
        .overflow_y_scrollbar().track_scroll(this.scroll).children(list)
      : v_flex().h(150).flex_none().gap(8).items_center().justify_center().rounded(10).border_1().border_color(t.border).bg(t.background)
        .child(svg("mods/workspace-chrome/search.svg").size(20).text_color(t.dim))
        .child(div().text_size(13).font_semibold().text_color(t.foreground).child("No matching folders"))
        .child(button("ws-set-clear", "Clear search", (cx) => this.clearSearch(cx), { small: true }));
    return v_flex().flex_1().min_h(0).gap(10)
      .child(head)
      .child(tools)
      .child(body)
      .child(div().flex_none().text_size(12).text_color(t.dim)
        .child("Save changes to update the sidebar. Hidden folders stay in the workspace menu, Agents and Specs."));
  }

  // Workspace details: the name (with the mark it makes), the group (one there is, a new one typed, or none), the
  // mark color (Herdr's six or a hex), then where the workspace is and its file and folder.
  detailsView(t, d, { stop, lit, button }) {
    const det = this.details();
    const section = (head, kids, caption = null) => v_flex().gap(6).flex_none().pb(14)
      .child(div().text_size(13).font_semibold().text_color(t.foreground).child(head))
      .child(v_flex().rounded(10).border_1().border_color(t.border).bg(t.background).children(kids.map((k, i) => k.when(i > 0, (el) => el.border_t_1().border_color(t.border)))))
      .when(Boolean(caption), (el) => el.child(div().text_size(12).text_color(t.dim).child(caption)));
    const line = (words, btn = null) => h_flex().min_h(44).px(12).py(6).gap(10).items_center()
      .child(div().flex_1().min_w(0).text_size(12.5).text_color(t.foreground).child(words)).when(Boolean(btn), (el) => el.child(btn));
    // A labelled field: the label, what it holds (and the words under it: a problem, else a hint), what's beside it.
    const field = (label, kids, { bad = null, hint = null, side = null } = {}) => h_flex().px(12).py(8).gap(10).items_start()
      .child(div().w(84).flex_none().pt(7).text_size(12.5).text_color(t.muted).child(label))
      .child(v_flex().flex_1().min_w(0).gap(5).children(kids)
        .when(Boolean(bad || hint), (el) => el.child(div().text_size(11.5).text_color(bad ? t.blocked : t.dim).child(bad ?? hint))))
      .when(Boolean(side), (el) => el.child(h_flex().h(30).flex_none().items_center().child(side)));
    const box = (id, input, { bad = false, w = null } = {}) => {
      stop(id, () => input.focus());
      return h_flex().id(id).h(30).items_center().when(w !== null, (el) => el.w(w)).when(w === null, (el) => el.w_full())
        .child(Input.new(input).w_full().h(30).px(10).rounded(8).border_1()
          .border_color(bad ? t.blocked : this.typing === id || lit(id) ? t.accent : t.input).bg(t.popover).text_size(12.5).text_color(t.foreground));
    };
    const fill = det.hex ?? t.dim;
    const preview = h_flex().size(30).flex_none().rounded(7).bg(fill).items_center().justify_center().text_size(15).font_bold().text_color("#ffffff")
      .tooltip("The mark in the switcher").child([...det.name][0]?.toUpperCase() ?? "?");
    // Built in Tab's order: the name, the group's field, its groups and Clear, the swatches, the hex.
    const nameBox = box("ws-set-name", this.nameIn, { bad: Boolean(det.bad.name) });
    // Group: the field (a new name typed), the groups there are to pick, and Clear.
    const names = this.groups();
    const chosen = groupHint(this.groupIn.value(), names, this.from.group).group;
    const chip = (n) => {
      const id = stop(`grp:${n}`, (cx) => { this.groupIn.set_value(n); this.saveError = null; cx.notify(); });
      const on = chosen === n;
      return h_flex().id(id).h(24).px(9).gap(5).flex_none().items_center().rounded(12).border_1().cursor_pointer()
        .border_color(lit(id) ? t.accent : on ? t.solid : t.input).bg(on ? t.solid : t.raised)
        .text_size(12).text_color(on ? t.solid_foreground : t.foreground).hover((h) => h.opacity(0.88))
        .on_click((_e, cx) => { this.focus = id; this.groupIn.set_value(n); this.saveError = null; cx.notify(); })
        .child(svg("mods/workspace-chrome/layers.svg").size(11).flex_none()).child(n);
    };
    const groupKids = [box("ws-set-group", this.groupIn)];
    if (names.length) groupKids.push(h_flex().flex_wrap().gap(6).children(names.map(chip)));
    const clear = this.groupIn.value().trim()
      ? button("ws-set-ungroup", "Clear", (cx) => { this.groupIn.set_value(""); this.saveError = null; cx.notify(); }, { small: true }) : null;
    // Mark color: Herdr's six (as the switcher's list gives them out), and the hex field.
    const swatches = h_flex().gap(8).items_center().children(PALETTE.map((c) => {
      const id = stop(`col:${c}`, (cx) => this.pickColor(c, cx));
      const on = det.hex === this.MARK[c];
      return div().id(id).size(24).flex_none().rounded(12).p(2).border_2().cursor_pointer()
        .border_color(lit(id) ? t.accent : on ? t.foreground : "#00000000").tooltip(c)
        .on_click((_e, cx) => { this.focus = id; this.pickColor(c, cx); })
        .child(div().size_full().rounded(10).bg(this.MARK[c]));
    }));
    const colorKids = [h_flex().gap(12).items_center().flex_wrap().child(swatches).child(box("ws-set-hex", this.colorIn, { bad: Boolean(det.bad.color), w: 110 }))];
    return v_flex().flex_1().min_h(0).overflow_y_scrollbar()
      .child(section("Workspace", [
        field("Name", [nameBox], { bad: det.bad.name, side: preview }),
        field("Group", groupKids, { hint: det.hint ?? (names.length ? null : "Type a name to start a group."), side: clear }),
        field("Mark color", colorKids, { bad: det.bad.color }),
      ], "Workspaces in the same group sit together in the switcher."))
      .child(section("Root folder", [this.rootLine(t, d, { stop, lit, button })], "Herdr finds this workspace's folders and matches its spaces from here."))
      .child(section("Advanced", [
        line("Configuration file", button("ws-set-file", "Open workspace.jsonc", (cx) => this.openFile(cx), { small: true })),
        line(tildeOf(this.dir), button("ws-set-folder", "Open settings folder", (cx) => this.openFolder(cx), { small: true })),
      ]));
  }

  // Root folder: the root (the new one once chosen, with the saved one under it), what's known about it, Undo and Change….
  rootLine(t, d, { button }) {
    const r = this.root;
    const sub = !r ? (this.rootNote ? [this.rootNote, t.dim] : null)
      : r.state === "checking" ? ["Reading the folder…", t.dim]
      : r.state === "unreadable" ? [`Can't read it${r.detail ? ` (${r.detail})` : ""}. Pick a different root or check access; nothing is saved until it reads.`, t.blocked]
      : ["Review the new paths before saving.", t.working];
    const words = v_flex().flex_1().min_w(0).gap(3)
      .child(div().text_size(12.5).text_color(t.foreground).child(r ? tildeOf(r.path) : d.root ? tildeOf(d.root) : "No root folder"))
      .when(Boolean(r), (el) => el.child(div().text_size(11.5).text_color(t.dim).child(`Saved: ${tildeOf(d.root) || "none"}`)))
      .when(Boolean(sub), (el) => el.child(div().text_size(11.5).text_color(sub[1]).child(sub[0])));
    return h_flex().min_h(44).px(12).py(8).gap(8).items_center()
      .child(words)
      .when(Boolean(r), (el) => el.child(button("ws-set-unroot", "Undo", (cx) => { this.dropRoot(); this.focus = "ws-set-root"; cx.notify(); }, { small: true, off: this.saving })))
      .child(button("ws-set-root", "Change…", (cx) => this.chooseRoot(cx), { small: true, off: this.saving, icon: "mods/workspace-chrome/folder.svg" }));
  }

  // Review root change: the two roots, what changes in a line, then every folder's old and new path (hidden ones
  // too): fixed paths Unchanged, a folder not at the new root Missing, two paths to one folder Same folder as….
  reviewView(t, d) {
    const r = this.root, pv = this.change();
    const head = v_flex().gap(8).flex_none().pb(12)
      .child(div().text_size(15).font_semibold().text_color(t.foreground).child("Review root change"))
      .child(h_flex().gap(8).items_center().flex_wrap()
        .child(div().text_size(12.5).text_color(t.muted).child(tildeOf(pv?.from || d.root) || "No root folder"))
        .child(svg("mods/workspace-chrome/chevron-right.svg").size(13).flex_none().text_color(t.dim))
        .child(div().text_size(12.5).font_semibold().text_color(t.foreground).child(tildeOf(r.path))));
    if (!pv) return v_flex().flex_1().min_h(0).child(head);
    const gone = (x) => x.next && r.facts?.[x.next] === "n";
    const missing = pv.rows.filter(gone).length;
    const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    const words = [
      `${plural(pv.moved, "path changes", "paths change")}.`,
      pv.auto && (pv.found || pv.lost) ? `${pv.found} found only at the new root, ${pv.lost} only at the old one.` : "",
      missing ? `${missing} missing at the new root.` : "",
      pv.same ? `${plural(pv.same, "entry leads", "entries lead")} to a folder listed already: one row in Projects, every entry kept.` : "",
      pv.hidden ? `${plural(pv.hidden, "folder stays", "folders stay")} hidden in Projects.` : "",
      "New spaces will match the new root. Terminals, agents, open files and folders on disk stay where they are.",
    ].filter(Boolean).join(" ");
    const warn = missing || pv.same || pv.lost;
    const status = div().flex_none().mb(10).px(12).py(8).rounded(8).border_1().border_color(warn ? t.working : t.border).bg(t.background)
      .text_size(12.5).text_color(warn ? t.foreground : t.muted).child(words);
    const labels = new Map(projectRows([...new Set(pv.rows.map((x) => x.next).filter(Boolean))]).map((x) => [x.path, x.label]));
    const hint = (words, color) => div().text_size(11.5).text_color(color).child(words);
    const rows = pv.rows.map((x, i) => {
      const left = v_flex().flex_1().min_w(0).gap(2)
        .child(div().text_size(12.5).text_color(t.muted).child(x.old ? tildeOf(x.old) : "Not at the old root"))
        .when(Boolean(x.old && x.hidden), (el) => el.child(hint("Hidden in Projects", t.dim)));
      const notes = [];
      if (x.kind === "keep") notes.push(hint(x.added ? "Unchanged (added in this draft)" : "Unchanged", t.dim));
      if (x.kind === "new") notes.push(hint(x.hidden ? "Only at the new root · hidden in Projects" : "Only at the new root", t.dim));
      if (x.kind === "gone") notes.push(hint("Leaves the list", t.dim));
      if (gone(x)) notes.push(hint("Missing", t.working));
      if (x.same) notes.push(hint(`Same folder as ${labels.get(x.same) ?? tildeOf(x.same)}`, t.working));
      const right = v_flex().flex_1().min_w(0).gap(2)
        .child(div().text_size(12.5).text_color(x.next ? t.foreground : t.muted).child(x.next ? tildeOf(x.next) : "Not at the new root"))
        .children(notes);
      return h_flex().id(`rv:${i}`).px(12).py(7).gap(9).items_center().flex_none()
        .when(i > 0, (el) => el.border_t_1().border_color(t.border))
        .child(left).child(svg("mods/workspace-chrome/chevron-right.svg").size(12).flex_none().text_color(t.dim)).child(right);
    });
    const list = rows.length
      ? v_flex().flex_none().rounded(10).border_1().border_color(t.border).bg(t.background).children(rows)
      : v_flex().h(80).flex_none().items_center().justify_center().rounded(10).border_1().border_color(t.border).bg(t.background)
        .child(div().text_size(12.5).text_color(t.muted).child("No folders at either root."));
    return v_flex().id("ws-set-review").flex_1().min_h(0).overflow_y_scrollbar().child(head).child(status).child(list);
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
    const members = this.rowPaths();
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
        : btn("sh-removed", "Remove from workspace", (cx) => {
          // A folder added in this draft just leaves it again; one from the file is taken out on Save changes.
          if (this.added.includes(s.path)) this.added = this.added.filter((x) => x !== s.path); else this.removed.add(s.path);
          this.draft.delete(s.path); this.sheet = null; this.focus = "tab-projects"; cx.notify();
        }, { danger: true })];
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
