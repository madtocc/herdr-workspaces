// Open a file (Cmd+O): a popup over the window, in Go to…'s frame (Herdr's `picker`), that finds a file
// in every folder of the shown space by a few of its letters and opens it in Files, full size.
//
// - Where it looks: the folders of the space's terminals, each once (openfacts.js pickRoots: a cwd
//   stands for its repo's top level; a plain folder inside another counts once, a repo is always its own
//   (a plain folder around it is listed around it: PLAIN_SH); the home folder never, it's too big). Asked on the space's machine, so another machine's space is searched there; a folder
//   that doesn't answer is left out quietly. The focused terminal's folder comes first.
// - What it lists: Files' list of names (filesfacts.js LIST_ALL_SH, git-aware, ignored files out, at
//   most LIST_CAP per folder). Kept in module scope between opens, so a second Cmd+O shows the last
//   list at once while it's listed again.
// - Typing: fuzzy over the shown path (filesfacts.js fuzzyScore: the letters in order, name and word
//   starts and runs count more, a shorter path wins a tie, the focused folder's first). "name:line" or
//   "name:line:col" opens there; a pasted absolute path under a folder is matched by its part under it.
// - Empty box: the files Files opened lately under these folders (shared "workspaces.files.recent",
//   Files writes it), newest first; none yet: the changed files (git status, gitscan.js, shared with
//   Files and Changes).
// - Enter or a click: asks the switcher's sidebar copy to open it in Files, full size (shared
//   "workspaces.files.open", placement "full", with the folder it was found in as `root`, so Files
//   shows that folder with the tree open down to the file). Files asks first over unsaved edits.
//   While the switcher is away nobody would open it: it says so instead.
// ↑ ↓ move, Enter opens, Esc closes. The lit row follows the pointer only when it moves.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { spaces, panes, focused, theme, settings, props, closeOverlay, shared, setShared, home, window, checking } from "herdr";
import { exec } from "./posix.js";
import { repoStatus } from "./gitscan.js";
import { LIST_ALL_SH, LIST_CAP, parseListing, pushOpen, switcherAway, rankPaths, pathOrder, parseOpenQuery, hitRuns, fileKind, extOf } from "./filesfacts.js";
import { ROOT_SH, PLAIN_SH, parseRoot, pickRoots, innerRoots, findArgs, noFolder, listFailed, buildItems, splitRow, cutDir, parseStatus, recentRows, changedRows, cutLine, underRoot } from "./openfacts.js";

// Between opens (module scope, shared by the popup's copies): each folder's last list, and what each
// terminal folder stood for. key: JSON [machine, path].
const LISTED = new Map();
const ROOTS = new Map();
const key = (on, path) => JSON.stringify([on ?? null, path]);

const SCAN = { exec, active: () => window()?.active !== false };
const ROW = 32, HEAD = 25, LIST_MAX = 352, SHOW = 60, SLICE = 3000;
// rankPaths' order, for rows from several slices.
const byScore = (a, b) => b.score - a.score || pathOrder(a, b);
const pointKey = (p) => (p && Number.isFinite(p.x) && Number.isFinite(p.y) ? `${p.x},${p.y}` : undefined);

// The icon of a row, as Files' tree draws it.
function iconOf(name) {
  const k = fileKind(name), ext = extOf(name);
  if (k === "markdown") return "file-text";
  if (k === "image" || k === "svg") return "image";
  if (["json", "jsonc", "yaml", "yml", "toml"].includes(ext)) return "braces";
  if (k === "text" && ext && !["txt", "log", "csv", "env", "lock"].includes(ext)) return "file-code";
  return "file";
}

export default class OpenFile extends View {
  init(_props, cx) {
    this.input = InputState.new({ placeholder: "Type part of a file’s name or path" });
    this.input.on("change", (_e, cx) => { this.at = 0; this.scroll = 0; this.away = false; this.openRanked = false; this.update(cx); });
    // Enter while a big list is still being ranked opens the top row once it's in, not a row left from fewer letters.
    this.input.on("submit", (_e, cx) => { if (this.out.ranking) this.openRanked = true; else this.open(this.out.rows[this.at], cx); });
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    this.handle = cx.focus_handle();
    this.at = 0;
    this.scroll = 0;
    this.away = false;
    this.roots = null; // null: still asking where the terminals are
    this.why = null;
    this.lists = new Map(); // root path -> { paths, set, cut, busy, error }
    this.marks = new Map(); // root path -> Map(rel -> "M" | "+")
    this.ver = 0; // bumped when a list or the marks change
    this.out = { rows: [], head: null, total: 0, line: null, col: null, query: "", busy: true }; // what's drawn (update())
    const sp = this.shownSpace();
    this.space = sp;
    this.on = sp?.machine ?? null;
    this.tab = sp?.tabs?.find((t) => t.active)?.id ?? null;
    // Its own timer: opened from the command palette, which closes itself, work begun in init would be the palette's.
    cx.timer.after(1, (cx) => this.start(cx));
  }

  close() {
    closeOverlay(props().overlay);
  }

  // A path for this computer's Git sh on Windows ("C:/x", as Files does), else as it is.
  local(p) {
    return !this.on && window()?.platform === "windows" ? String(p).replace(/\\/g, "/") : p;
  }

  shownSpace() {
    if (shared("workspaces.covered")) return null; // an empty workspace is shown: no space of its own
    return spaces().find((s) => s.active) ?? null;
  }

  // The space's terminals' folders, each asked what it stands for, then each root listed.
  start(cx) {
    if (checking()) return;
    const sp = this.space;
    if (!sp) { this.roots = []; this.why = noFolder({ space: false }); this.update(cx); return; }
    const tabs = new Set((sp.tabs ?? []).map((t) => t.id)), f = focused();
    const cwds = new Map();
    for (const p of panes()) {
      if (!p.terminal || !tabs.has(p.tab) || !p.cwd) continue;
      cwds.set(p.cwd, Boolean(cwds.get(p.cwd)) || p.pane === f?.pane);
    }
    if (!cwds.size) { this.roots = []; this.why = noFolder({ terminals: 0 }); this.update(cx); return; }
    const settle = (found, cx) => {
      const roots = pickRoots(found);
      const same = this.roots && JSON.stringify(this.roots) === JSON.stringify(roots);
      if (same) return;
      this.roots = roots;
      this.why = roots.length ? null : noFolder({
        terminals: cwds.size, home: found.filter((x) => x.kind === "home").length,
        failed: found.filter((x) => x.kind === "failed").length, machine: this.on,
      });
      for (const r of roots) this.list(r, cx);
      this.changed(cx);
    };
    // What they stood for last time, at once; asked again all the same (a cd since).
    const known = [...cwds].map(([cwd, focus]) => { const r = ROOTS.get(key(this.on, cwd)); return r ? { ...r, focused: focus } : null; });
    if (known.every(Boolean)) settle(known, cx);
    cx.spawn(async (cx) => {
      const found = await Promise.all([...cwds].map(async ([cwd, focus]) => {
        const r = await exec("sh", ["-c", ROOT_SH, "open", this.local(cwd)], { on: this.on, timeout: 10000 }).catch(() => null);
        const root = parseRoot(r?.stdout, r?.code ?? 1);
        if (root) ROOTS.set(key(this.on, cwd), root);
        return root ? { ...root, focused: focus } : { kind: "failed" };
      }));
      settle(found, cx);
    });
  }

  // A root's names (its last list shows meanwhile), and its change marks.
  list(r, cx) {
    const k = key(this.on, r.path), had = LISTED.get(k);
    if (this.lists.get(r.path)?.busy) return;
    this.lists.set(r.path, { ...(had ?? { paths: null, set: null, cut: false }), busy: true, error: null });
    cx.spawn(async (cx) => {
      // A plain folder with repos inside it lists around them: they're roots of their own, listed by git.
      const inner = r.git ? [] : innerRoots(r, this.roots ?? []);
      const res = await (inner.length
        ? exec("sh", ["-c", PLAIN_SH, "open", this.local(r.path), String(LIST_CAP + 1), ...findArgs(inner)], { on: this.on, timeout: 60000 })
        : exec("sh", ["-c", LIST_ALL_SH, "open", this.local(r.path), r.git ? "git" : "", "0", String(LIST_CAP + 1)], { on: this.on, timeout: 60000 }))
        .catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
      const next = { paths: null, set: null, cut: false, busy: false, error: null };
      if (res.code === 0) {
        const { paths, cut } = parseListing(res.stdout, LIST_CAP);
        Object.assign(next, { paths, set: new Set(paths), cut });
        LISTED.set(k, { paths, set: next.set, cut, at: Date.now() });
      } else if (had) Object.assign(next, had, { busy: false });
      else next.error = String(res.stderr || "").split("\n")[0] || "Couldn't list the folder";
      this.lists.set(r.path, next);
      this.changed(cx);
    });
    if (!r.git) return;
    cx.spawn(async (cx) => {
      const req = { after: 0, visiting: false, urgent: false, allowInactive: true };
      const scan = await repoStatus(r.path, this.on, req, cx, () => true, SCAN).catch(() => null);
      if (scan?.status?.code !== 0) return;
      // Marks change no match: only the empty box's Changed rows are worked out again.
      this.marks.set(r.path, parseStatus(scan.status.stdout));
      if (!this.input.value().trim()) this.update(cx); else cx.notify();
    });
  }

  // A list or the marks changed: everything is worked out again.
  changed(cx) {
    this.ver++;
    this.update(cx);
  }

  // What's drawn (this.out: { rows, head, line, col, query, total, busy, ranking }), worked out on a
  // change, never in render. Narrowed from the last matches while the typing only adds letters. Over
  // SLICE files to rank, it's done in slices with a pause between them, so typing never waits for it:
  // the rows drawn stay until the new ones are in (ranking: true), and a newer change drops the old run.
  update(cx) {
    const raw = this.input.value(), roots = this.roots ?? [];
    const { query, line, col } = parseOpenQuery(raw);
    const q = underRoot(query, roots, this.on ? "" : home()).replace(/\s+/g, "");
    const busy = this.roots === null || roots.some((r) => { const l = this.lists.get(r.path); return l?.busy && !l.paths; });
    const job = this.job = (this.job ?? 0) + 1;
    const base = { line: q ? line : null, col: q ? col : null, query, busy, ranking: false };
    if (!q) {
      const recent = recentRows(shared("workspaces.files.recent"), roots, this.lists, this.on);
      const rows = recent.length ? recent : changedRows(roots, this.marks);
      this.out = { ...base, rows, total: rows.length, head: rows.length ? (recent.length ? "Recently opened" : "Changed") : null };
      cx.notify();
      return;
    }
    if (this.itemsVer !== this.ver) { this.items = buildItems(roots, this.lists); this.itemsVer = this.ver; this.pool = null; }
    const from = this.pool && q.startsWith(this.pool.q) ? this.pool.items : this.items;
    // `cx` is the one it runs on: after a pause that's the task's, never the caller's (that call is over).
    const done = (rows, total, matched, cx) => {
      if (this.job !== job) return;
      this.pool = { q, items: matched };
      this.out = { ...base, rows, total, head: null };
      if (this.openRanked) { this.openRanked = false; this.at = 0; this.open(rows[0], cx); return; }
      cx.notify();
    };
    if (from.length <= SLICE) { const r = rankPaths(from, q, SHOW); done(r.rows, r.total, r.matched, cx); return; }
    this.out = { ...this.out, ...base, ranking: true };
    cx.notify();
    cx.spawn(async (cx) => {
      let rows = [], total = 0;
      const matched = [];
      for (let i = 0; i < from.length; i += SLICE) {
        await cx.sleep(1);
        if (this.job !== job) return;
        const r = rankPaths(from.slice(i, i + SLICE), q, SHOW);
        total += r.total;
        for (const m of r.matched) matched.push(m);
        rows = [...rows, ...r.rows].sort(byScore).slice(0, SHOW);
      }
      done(rows, total, matched, cx);
    });
  }

  open(r, cx) {
    if (!r) return;
    if (switcherAway(shared("workspaces.switcher.alive"), Date.now())) { this.away = true; cx?.notify(); return; }
    const v = this.out, now = Date.now(), id = `${now}-open-${Math.random().toString(36).slice(2, 8)}`;
    // On Windows the path as Windows writes it, as a Cmd-click sends it.
    const win = !this.on && window()?.platform === "windows", native = (p) => (win ? p.replace(/\//g, "\\") : p);
    setShared("workspaces.files.open", pushOpen(shared("workspaces.files.open"), {
      path: native(`${r.root}/${r.rel}`), isDir: false, line: v.line ?? null, col: v.col ?? null, on: this.on,
      space: this.space?.id ?? null, tab: this.tab, placement: "full", root: native(r.root),
    }, now, id));
    this.close();
  }

  pointerRow(i, e, cx) {
    const here = pointKey(e?.position);
    if (here === undefined || here === this.pointerLast) return;
    const first = this.pointerLast === undefined;
    this.pointerLast = here;
    if (first) return; // the pointer resting where the popup opened isn't a pick
    if (this.at !== i) { this.at = i; cx.notify(); }
  }

  runs(t, runs, { size, color, onColor, weight }) {
    return runs.map((s) => div().flex_none().text_size(size).text_color(s.on ? onColor : color).when(s.on, (d) => (weight === "bold" ? d.font_bold() : d.font_semibold())).child(s.text));
  }

  fileRow(t, r, i, on, v) {
    const { name, dir, nameHits, dirHits } = splitRow(r.path, r.hits ?? []);
    const many = (this.roots ?? []).length > 1;
    const shownName = name.length > 60 ? `${name.slice(0, 59)}…` : name;
    const lineText = v.line ? `:${v.line}${v.col ? `:${v.col}` : ""}` : "";
    // The folder gets what the name and line leave (12px text is about 6.6px a letter, 13px bold about 7.4).
    const room = Math.max(8, Math.floor((520 - shownName.length * 7.4 - lineText.length * 6.6) / 6.6));
    const root = many ? `${(this.roots.find((x) => x.path === r.root) ?? {}).name ?? ""}/` : "";
    const cut = cutDir(dir, room, dirHits, root);
    const mark = this.marks.get(r.root)?.get(r.rel);
    return h_flex()
      .id(`op-row-${i}`)
      .mx(4).px(10).h(ROW).flex_none().rounded(7).gap(8).items_center().cursor_pointer()
      .when(on, (el) => el.bg(t.hover))
      .on_mouse_move((e, cx) => this.pointerRow(i, e, cx))
      .on_click((_e, cx) => this.open(r, cx))
      .child(svg(`mods/ws-open/${iconOf(name)}.svg`).size(14).flex_none().text_color(t.dim))
      .child(h_flex().flex_none().children(this.runs(t, hitRuns(shownName, nameHits), { size: 13, color: t.foreground, onColor: t.foreground, weight: "bold" })))
      .when(Boolean(lineText), (el) => el.child(div().flex_none().text_size(12).text_color(t.dim).child(lineText)))
      .child(h_flex().flex_1().min_w(0).overflow_hidden().children(this.runs(t, hitRuns(cut.text, cut.hits), { size: 12, color: t.dim, onColor: t.muted, weight: "semibold" })))
      .child(div().w(12).flex_none().text_size(11).font_semibold().text_color(mark === "+" ? t.ansi2 : t.blocked).child(mark ?? ""));
  }

  render() {
    const t = theme();
    const v = this.out;
    const roots = this.roots;
    const noRoots = Array.isArray(roots) && !roots.length;
    const lines = [];
    if (v.head && v.rows.length) lines.push({ kind: "head", text: v.head });
    v.rows.forEach((r, i) => lines.push({ kind: "file", r, i }));
    const pickable = v.rows.length;
    this.at = Math.max(0, Math.min(this.at, pickable - 1));
    // One strip, each line at a fixed y, scrolled only as far as keeps the lit row in sight (Go to…'s way).
    const H = (l) => (l.kind === "head" ? HEAD : ROW);
    const tops = [];
    let y = 0;
    for (const l of lines) { tops.push(y); y += H(l); }
    const total = y, height = Math.min(LIST_MAX, total), maxScroll = Math.max(0, total - height);
    const fixed = total > height;
    this.scroll = Math.max(0, Math.min(this.scroll, maxScroll));
    const li = lines.findIndex((l) => l.kind === "file" && l.i === this.at);
    if (li >= 0) {
      if (tops[li] < this.scroll) this.scroll = tops[li];
      if (tops[li] + ROW > this.scroll + height) this.scroll = tops[li] + ROW - height;
    }
    const place = (el, i) => (fixed ? el.absolute().left(0).right(0).top(tops[i] - this.scroll).h(H(lines[i])) : el);
    const visible = (i) => !fixed || (tops[i] + H(lines[i]) > this.scroll && tops[i] < this.scroll + height);
    const line = (l) => l.kind === "head"
      ? div().h(HEAD).flex_none().px(10).pt(7).text_size(11).font_semibold().text_color(t.dim).child(l.text)
      : this.fileRow(t, l.r, l.i, l.i === this.at, v);

    let message = null;
    const failed = roots && !noRoots && !v.busy ? listFailed(roots, this.lists) : null;
    if (noRoots) message = this.why ?? noFolder({});
    else if (failed) message = failed;
    else if (v.query && !v.rows.length && !v.busy && !v.ranking) message = { title: `No file matches “${v.query}”`, why: "Hidden and git-ignored files are left out. Show them in Files with the eye." };
    else if (!v.query && !v.rows.length && !v.busy && roots) message = { title: "Nothing opened here yet", why: "Type part of a file’s name or path." };
    const foot = this.away ? "Show the sidebar to do this" : roots?.length ? cutLine(roots, this.lists) : null;
    const where = this.space ? `in ${this.space.name}` : "";

    return v_flex()
      .id("ws-open")
      .track_focus(this.handle)
      .w_full()
      .p(18)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .on_key_down((e, cx) => {
        const k = e.key;
        if (k === "escape") return this.close();
        if (!pickable) return;
        if (k === "down") this.at = (this.at + 1) % pickable;
        else if (k === "up") this.at = (this.at + pickable - 1) % pickable;
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(h_flex().items_center().gap(8)
        .child(div().flex_none().text_size(15).font_semibold().text_color(t.foreground).child("Open file"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(where))
        .child(div().id("op-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => this.close()).child("Esc")))
      .child(
        h_flex().h(36).flex_none().px(10).gap(8).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
          .child(svg("mods/ws-open/search.svg").size(15).flex_none().text_color(t.dim))
          .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground)),
      )
      .when(v.busy && !noRoots, (el) => el.child(h_flex().h(20).flex_none().px(12).gap(8).items_center().text_size(12).text_color(t.dim)
        .child(svg("mods/ws-open/spinner.svg").size(11).flex_none().text_color(t.dim).spin(900))
        .child("Listing files…")))
      .when(lines.length > 0, (el) => el.child(
        v_flex()
          .id("op-list")
          .h(height)
          .flex_none()
          .when(fixed, (el) => el.relative().overflow_hidden().on_scroll_wheel((e, cx) => {
            this.scroll = Math.max(0, Math.min(this.scroll - e.delta.y, maxScroll));
            // The lit row follows the wheel, so the next frame doesn't scroll back to it.
            const topOf = (i) => tops[lines.findIndex((l) => l.kind === "file" && l.i === i)];
            while (this.at < pickable - 1 && topOf(this.at) < this.scroll) this.at++;
            while (this.at > 0 && topOf(this.at) + ROW > this.scroll + height) this.at--;
            cx.notify();
          }))
          .children(lines.map((l, i) => (visible(i) ? place(line(l), i) : null)).filter(Boolean)),
      ))
      .when(Boolean(message), (el) => el.child(v_flex().flex_none().px(14).pt(8).pb(10).gap(2)
        .child(div().text_size(13.5).text_color(t.foreground).child(message.title))
        .child(div().text_size(13).text_color(t.muted).child(message.why))))
      .when(Boolean(foot), (el) => el.child(div().flex_none().px(10).text_size(11).text_color(this.away ? t.muted : t.dim).child(foot)));
  }
}
