// mergedialog.js: the Merge pull request dialog, which Merge… on a Worktrees row or a board card opens: ws-changes as a dialog with
// mergefacts.js mergeOverlay()'s props { dialog: "merge", url, number, title, branch, base, root }. It asks GitHub (gh)
// about the pull request and its repo as it opens, and shows how its checks and review stand, what in the branch's
// worktree on this computer isn't in it yet, and the repo's merge methods, GitHub's default for you lit. Nothing is
// merged until Merge is pressed, and then only the commit it showed.
//
// It doesn't merge by itself, as its tasks end when it closes: it asks the switcher's sidebar copy (shared MERGE_KEY,
// ws-switcher/mergerun.js) and follows the entry. Merged by this press, it closes; refused, it says GitHub's words and
// Merge is back; new commits on the branch, it reads again; merged or closed by someone else, queued, it says so and
// only closes. A press on the same pull request from another screen is followed the same way. Closed meanwhile, the
// merge goes on.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, props, closeOverlay, setShared, shared, checking, agents, terminals } from "herdr";
import { exec } from "./posix.js";
import { switcherAway } from "./floatfacts.js";
import { MERGE_KEY, MERGE_OPEN_KEY, OPEN_BEAT, READ_TIMEOUT, METHODS, NOT_ALLOWED, MERGE_WIDTHS, prRef, viewArgs, repoArgs, parsePull, parseRepo, pickMethod, gaveUp, readProblem,
  isCheckoutOf, treeOf, treePaths, unpushedArgs, workingIn, factLines, whyOff, overLine, mergeLabel, mergeOf, isMerging, withAsk, withoutAsk, withEnd, withOpen, tooSoon } from "./mergefacts.js";

const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false"];
const AWAY = "Show the sidebar to do this";
const gh = (args) => exec("gh", args, { timeout: READ_TIMEOUT }).catch(gaveUp);
const git = (cwd, args) => exec("git", [...READ, ...args], { cwd, timeout: 15000 }).catch(gaveUp);

export class MergeDialog {
  constructor(cx) {
    const p = props() ?? {};
    this.handle = cx.focus_handle();
    this.id = `merge-${Math.random().toString(36).slice(2, 10)}`;
    this.ref = prRef(p.url);
    this.f = null; // the pull request as GitHub has it now (mergefacts parsePull)
    this.repo = null; // its repo (parseRepo)
    this.tree = null; // the branch's worktree on this computer, its folder
    this.trees = []; // every checkout of its repo here, so an agent in one nested in that worktree isn't taken for one in it
    this.local = {}; // { unpushed, dirty } there
    this.picked = null; // the method picked here, else GitHub's default
    this.reading = true;
    this.turn = 0;
    this.problem = null; // why GitHub couldn't be asked
    this.moved = false; // the last press met new commits
    this.said = null; // { text, tone }: the line under the methods
    this.over = null; // { result, line, auto }: it can't be merged from here any more
    this.waiting = null; // the id of the merge it follows
    this.mine = null; // the id of its own ask
    this.presses = 0;
    this.changedAt = 0; // when Merge last came on or changed its words (tooSoon)
    this.handle.focus();
    cx.timer.after(400, () => this.handle.focus());
    if (checking()) return;
    if (!this.ref) { this.reading = false; this.problem = "That isn't a pull request's address."; return; }
    const beat = () => setShared(MERGE_OPEN_KEY, withOpen(shared(MERGE_OPEN_KEY), this.id, this.ref.key, Date.now()));
    beat();
    cx.timer.every(OPEN_BEAT, beat);
    cx.timer.after(1, (cx) => this.read(cx));
    cx.timer.every(200, (cx) => this.follow(cx));
  }

  // GitHub asked about the pull request (and, once, its repo), then git about its worktree here. Merge stays off until
  // all of it is in, so nobody merges past a line that wasn't there yet.
  read(cx) {
    const turn = ++this.turn;
    this.reading = true;
    cx.notify();
    cx.spawn(async (cx) => {
      const [v, r] = await Promise.all([gh(viewArgs(this.ref)), this.repo ? null : gh(repoArgs(this.ref))]);
      if (turn !== this.turn) return;
      const odd = { code: 1, stdout: "", stderr: "its answer made no sense" };
      const f = v.code === 0 ? parsePull(v.stdout) : null;
      if (r?.code === 0) this.repo = parseRepo(r.stdout);
      this.f = f;
      this.problem = !f ? readProblem(v.code === 0 ? odd : v) : f.state === "open" && !this.repo ? readProblem(r?.code === 0 ? odd : r) : null;
      if (f && f.state !== "open") {
        this.over = { result: f.state === "merged" ? "already" : "closed" };
        const next = withEnd(shared(MERGE_KEY), { key: this.ref.key, id: `${this.id}-end`, url: props()?.url, number: f.number, title: f.title, branch: f.branch, base: f.base, head: f.head, result: this.over.result }, Date.now());
        if (next) setShared(MERGE_KEY, next);
      }
      if (f?.state === "open" && !this.problem) await this.readHere(f);
      if (turn !== this.turn) return;
      this.reading = false;
      this.changedAt = Date.now();
      cx.notify();
    });
  }

  // The branch's worktree on this computer: its commits that aren't pushed and its uncommitted files, only read. Nothing
  // when the folder given is another repo's (isCheckoutOf): a branch there only shares its name.
  async readHere(f) {
    const root = props()?.root;
    this.tree = null; this.local = {};
    if (!root || f.fork) return; // a fork's branch may only share its name with one here
    // known: the pull request's head is in that repo (its worktrees share their commits).
    const [remotes, head] = await Promise.all([git(root, ["remote", "-v"]), f.head ? git(root, ["cat-file", "-e", `${f.head}^{commit}`]) : null]);
    const known = head?.code === 0;
    if (!isCheckoutOf(remotes.code === 0 ? remotes.stdout : "", this.ref, known)) return;
    const all = await git(root, ["worktree", "list", "--porcelain"]);
    const path = all.code === 0 ? treeOf(all.stdout, f.ref) : null;
    if (!path) return;
    const [ahead, st] = await Promise.all([git(path, unpushedArgs(known ? f.head : null)), git(path, ["status", "--porcelain"])]);
    this.tree = path; this.trees = treePaths(all.stdout);
    this.local = { unpushed: ahead.code === 0 ? Number(ahead.stdout.trim()) || 0 : 0, dirty: st.code === 0 ? st.stdout.split("\n").filter((l) => l.trim()).length : 0 };
  }

  method() { return pickMethod(this.repo, this.picked); }
  off() { return this.f && this.repo ? whyOff(this.f, this.repo) : null; }
  canGo() { return Boolean(this.f && this.repo && !this.reading && !this.waiting && !this.over && !this.problem && !this.off()); }

  merge(cx) {
    const now = Date.now();
    if (!this.canGo() || tooSoon(this.changedAt, now)) return;
    if (switcherAway(shared("workspaces.switcher.alive"), now)) { this.said = { text: AWAY, tone: "muted" }; cx.notify(); return; }
    const p = props() ?? {}, f = this.f;
    const ask = { key: this.ref.key, id: `${this.id}-${++this.presses}`, url: p.url, number: f.number, title: f.title, branch: f.branch, base: f.base, head: f.head, method: this.method() };
    const next = withAsk(shared(MERGE_KEY), ask, now);
    this.said = null; this.moved = false;
    if (next) { setShared(MERGE_KEY, next); this.mine = this.waiting = ask.id; }
    else {
      // Another screen's press came first: its merge, followed.
      const m = mergeOf(shared(MERGE_KEY), this.ref.key, now);
      if (isMerging(m)) this.waiting = m.id; else this.over = { result: "already" };
    }
    cx.notify();
  }

  // Every 200 ms: how the merge it waits for went, its own or another screen's.
  follow(cx) {
    if (this.over) return;
    const now = Date.now(), key = this.ref.key;
    const m = mergeOf(shared(MERGE_KEY), key, now);
    if (!this.waiting) {
      if (isMerging(m)) { this.waiting = m.id; this.said = null; cx.notify(); }
      return;
    }
    if (m?.id === this.waiting && isMerging(m)) return;
    const mine = this.mine === this.waiting;
    const untaken = mine ? withoutAsk(shared(MERGE_KEY), key, this.waiting, now) : null;
    this.waiting = null;
    this.changedAt = now;
    if (untaken) { setShared(MERGE_KEY, untaken); this.said = { text: `${AWAY}. Nothing was merged.`, tone: "muted" }; }
    else if (m?.state !== "done") { this.said = { text: "That merge gave no answer. This is how the pull request is now.", tone: "blocked" }; this.read(cx); }
    else if (m.result === "merged" && mine) return this.close();
    else if (m.result === "refused") this.said = { text: m.line, tone: "blocked" };
    else if (m.result === "moved") { this.moved = true; this.read(cx); }
    else this.over = { result: m.result, line: m.line ?? null, auto: Boolean(m.auto) };
    cx.notify();
  }

  // Esc, ×, Cancel and Close. A merge under way goes on (ws-switcher/mergerun.js). The stamp: the board ignores a click
  // for 500 ms (its dialogJustClosed()), so a double-click here doesn't open or start the card under it.
  close() {
    this.cleanup();
    setShared("workspaces.board.closed", Date.now());
    closeOverlay(props()?.overlay);
  }
  // Also from Changes' close(), however the dialog went.
  cleanup() {
    if (this.ref && !checking()) setShared(MERGE_OPEN_KEY, withOpen(shared(MERGE_OPEN_KEY), this.id, null, Date.now()));
  }

  // What's between the header and the buttons: { lines, methods (the chips show) }.
  body() {
    const p = props() ?? {}, f = this.f;
    const bad = (text) => ({ lines: [{ g: "✕", tone: "blocked", text }], methods: false });
    if (this.over) return { lines: [overLine(this.over.result, { base: f?.base || p.base }, this.over)], methods: false };
    if (this.reading) {
      const moved = this.moved && f ? factLines(f, null, {}, { moved: true }).slice(0, 1) : [];
      return { lines: [...moved, { g: "", tone: "quiet", text: "Asking GitHub about its checks…" }], methods: true };
    }
    const why = this.problem ?? this.off();
    if (why || !f) return bad(why ?? "GitHub gave no answer.");
    const real = Object.assign({}, ...(shared("workspaces.defs") ?? []).map((d) => d?.real ?? {}));
    const working = this.tree ? workingIn(this.tree, { agents: agents(), terminals: terminals(), real, trees: this.trees }) : [];
    return { lines: factLines(f, this.repo, { ...this.local, working }, { moved: this.moved }), methods: true };
  }

  render() {
    const t = theme(), p = props() ?? {}, f = this.f;
    const { lines, methods } = this.body();
    const busy = Boolean(this.waiting), go = this.canGo(), lit = this.reading ? null : this.method();
    const tones = { blocked: t.blocked, working: t.working, done: t.done, quiet: t.muted, muted: t.muted };
    const button = (id, text, primary, on, action, { widths = [], tip = null } = {}) => h_flex().id(id).h(32).px(14).flex_none().items_center().justify_center().rounded(8).border_1()
      .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
      .text_size(12.5).font_medium().when(!on, (el) => el.opacity(0.5)).when(on, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_click((_e, cx) => { if (on) action(cx); })
      .child(v_flex().items_center().child(div().child(text))
        .children(widths.filter((w) => w !== text).map((w) => div().h(0).overflow_hidden().invisible().child(w))));
    const line = (l, i) => h_flex().id(`mg-line-${i}`).gap(8).items_start().text_size(12.5)
      .text_color(l.tone === "blocked" ? t.blocked : l.tone === "quiet" ? t.muted : t.foreground)
      .when(Boolean(l.tip), (el) => el.tooltip(l.tip))
      .child(div().w(12).flex_none().text_center().text_color(tones[l.tone]).child(l.g))
      .child(div().flex_1().min_w(0).child(l.text));
    const chip = ([key, label]) => {
      const no = !this.reading && this.repo && !this.repo.allowed[key], on = lit === key, can = !no && !this.reading && !busy;
      return div().id(`mg-method-${key}`).h(26).px(10).flex_none().flex().items_center().rounded(13).border_1()
        .border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background).text_size(12)
        .text_color(t.foreground).when(no || this.reading, (el) => el.opacity(0.45)) // only one not allowed is dimmed
        .when(can && !on, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
        .when(Boolean(no), (el) => el.tooltip(NOT_ALLOWED))
        .on_click((_e, cx) => { if (can) { this.picked = key; cx.notify(); } }).child(label);
    };
    // Esc, and Cmd/Ctrl+W, reach a dialog as Herdr's actions, never as keys: claimed here.
    const onClose = (_e, cx) => { cx.stop_propagation(); this.close(); };
    return v_flex().id("merge-dialog").track_focus(this.handle).w_full().min_h(0).p(18).bg(t.popover).text_size(13).text_color(t.foreground)
      .on_action("overlay.close", onClose).on_action("tab.close", onClose).on_action("pane.close", onClose)
      // A held Enter repeats: only a fresh press counts.
      .on_key_down((e, cx) => { if (e.key === "enter" && !e.is_held) { cx.stop_propagation(); this.merge(cx); } })
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).text_size(15).font_semibold().child("Merge pull request"))
        .child(this.closeX(t)))
      .child(h_flex().pt(10).gap(6).items_start()
        .child(div().min_w(0).child(f?.title || p.title || "Pull request"))
        .child(div().flex_none().text_color(t.dim).child(`#${f?.number ?? p.number ?? ""}`)))
      .child(h_flex().id("mg-branches").pt(3).gap(4).text_size(12).text_color(t.muted)
        .child(div().min_w(0).truncate().child(f?.branch || p.branch || "its branch"))
        .child(div().flex_none().max_w(200).truncate().child(`→ ${f?.base || p.base || "its base"}`))
        .tooltip(`${f?.branch || p.branch} → ${f?.base || p.base}`))
      .child(v_flex().mt(14).pt(12).gap(7).border_t(1).border_color(t.border).children(lines.map(line)))
      .when(methods, (el) => el
        .child(div().pt(14).pb(6).text_size(11.5).text_color(t.dim).child("How to merge"))
        .child(h_flex().gap(6).children(METHODS.map(chip))))
      .when(Boolean(this.said) && !this.over, (el) => el.child(div().pt(14).text_size(12.5).text_color(tones[this.said.tone]).child(this.said.text)))
      .child(h_flex().pt(18).gap(8).justify_end()
        .child(button("mg-cancel", this.over ? "Close" : "Cancel", false, true, () => this.close(), { tip: busy ? "Closes this; the merge goes on" : null }))
        .when(!this.over, (el) => el.child(button("mg-merge", mergeLabel(this.reading ? null : f, busy), true, go, (cx) => this.merge(cx), { widths: MERGE_WIDTHS }))));
  }

  closeX(t) {
    return div().id("mg-close").size(26).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
      .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Close")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => this.close())
      .child(svg("mods/workspace-chrome/x.svg").size(14));
  }
}
