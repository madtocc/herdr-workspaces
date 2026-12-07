// Settings > Skills (ws-settings): which agents can use each skill, and sharing a skill with the
// ones that can't. Built to the picked design (scratch notes: variant A, a grid): one row per
// skill, one column per shown agent (a green dot where it can use it, an amber dash where it
// can't, "off" where it's turned off). The answer comes first ("22 skills don't reach every
// agent" and what kind of gap), with the page's one solid button, Share N with every agent.
// Then, in order: the gaps (Not every agent, seven rows then Show N more), the problems (Needs a
// look, each with its own button), Every agent (folded while there are gaps), Kept for Claude
// only (folded), From plugins and built in (folded, read-only) with the answer's notes under it.
//
// A row opens in place: where the skill lives (the one place a path shows), why each agent can or
// can't use it, and its buttons (Share with every agent, which then is the solid one; Open SKILL.md,
// stacked over Settings in Files' one-file editor; Keep for Claude only). A share that couldn't write says so in that row, with Try again.
// After a share or a fix a green line says what changed, with Undo (it ignores presses for half a
// second, since it shows where Share N was). Search filters every section at once. "This Mac /
// Repos · <workspace>" switches to the skills inside the repos of the workspace that was shown
// when the window opened (shared "workspaces.active" and "workspaces.defs": its root and folders);
// a repo skill's Share is `share --repo <dir> <name>`, and Make one copy… fixes copies that differ.
// Rows are keyed by name and read-only (skillsfacts rowKey): a built-in can share a name with yours.
// Add a skill… picks a folder with the system's picker and links it in for every agent.
//
// A row at rest shows its name, what it does and the dots; its quiet Share shows only while the
// pointer is on it. Remove (picked design A + C): an opened skill has a dim Remove… at the far end
// of its buttons, which turns them into a confirm line in place (what happens to its folder, a red
// Remove, Cancel); Choose… beside Add a skill… puts tick boxes on the rows, and the head line then
// counts what's ticked, with Remove N… (the solid one) and Share N (the ticked gaps). Remove N…
// turns the head into the confirm line. `remove [--repo <dir>] <names…>` is one write, one Undo.
// Esc backs out of a confirm line, then choose mode, before it closes the window (skillsPage).
//
// Everything goes through ws-switcher's herdr-ws-skills (one JSON object per command; CONTRACT in
// the skills build notes), run with HOME=home() in cx.spawn, never in render: `list` when the
// page is shown, `list --repos <dirs>` when Repos is picked, a write, then `list` again. The words
// and the rules are in skillsfacts.js.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { shared, setShared, home, appHome, props, closeOverlay, window, pickFolder } from "herdr";
import { exec } from "./posix.js";
import { openFloating } from "./floatfile.js";
import {
  INTRO, FIRST_GAPS, parseSkillsAnswer, agentsOf, colWidth, cellOf, cellTip, sectionsOf, searched, searchFoot, shownGaps,
  headline, scanningLine, shareAllLabel, reasons, livesIn, problemView, keepChoices, problemsFor, primaryOf, doneText,
  failText, tildeAll, tooSoon, rowKey, repoSections, repoIntro, repoHeadline, REPO_FOOT, NO_WORKSPACE, repoDirs, readOnlyFoot, claudeOnlyLabel,
  canRemove, removeQuestion, removeSub, removeGo, chooseHead, removeChosenLabel, shareChosenLabel, shareable, removeDoneText,
  removeFailText, toggleChosen, removePrimary, removeWhyOf, writeArgs,
} from "./skillsfacts.js";
import { heading, caption } from "./look.js";
import { withAlpha } from "./alphafacts.js";

// A Repos-scope write whose repo folder came out empty would run without --repo, on the Mac's
// skills of the same name (REVIEW-remove L1): refused before it runs.
const NO_REPO_DIR = "Couldn't tell which repo this skill is in, so nothing was changed.";

const skillsBin = () => `${appHome()}/mods/ws-switcher/bin/herdr-ws-skills`;
const errText = (e) => String(e?.message ?? e);
// The action column at a row's right (the quiet Share).
const ACT_W = 64;
const CELL_GAP = 4;
const AWAY_WORDS = "Show the sidebar to do this";

// The CLI prints paths under the real path of HOME; the page shortens both forms to ~/… (homes()).
let realHome = null;
const homes = () => [home(), realHome].filter(Boolean);
async function findRealHome() {
  if (realHome !== null || window()?.platform === "windows") return;
  const r = await exec("sh", ["-c", 'cd "$1" && pwd -P', "sh", home()], { timeout: 5000 }).catch(() => null);
  realHome = r?.code === 0 ? String(r.stdout).trim() : "";
}

// herdr-ws-skills under Herdr's own home (the sandbox's in the sandbox), its answer parsed.
async function call(args, timeout = 60000) {
  const win = window()?.platform === "windows";
  const r = await (win ? exec(skillsBin(), args, { timeout }) : exec("env", [`HOME=${home()}`, skillsBin(), ...args], { timeout }))
    .catch((e) => ({ code: 1, stdout: "", stderr: errText(e) }));
  // Its sentences may name a path: said from home as ~/…, like everything on the page.
  const a = parseSkillsAnswer(r);
  if (a.error) a.error = tildeAll(a.error, homes());
  if (typeof a.value?.message === "string") a.value.message = tildeAll(a.value.message, homes());
  return a;
}

// The page's state, on the window's view (view.wsx.sk). From packageInit, before anything reads.
// The workspace for Repos is the one shown when the window opened (the switcher keeps publishing
// it while Settings is open, but a dialog over the window belongs to the view it was opened from).
export function skillsInit(view, cx) {
  const active = shared("workspaces.active");
  const def = (shared("workspaces.defs") ?? []).find((d) => d && d.id === active) ?? null;
  const sk = {
    list: null, // `list`'s answer
    error: null, // why it couldn't be read
    loading: false,
    reading: null, // the running `list`, so a read after a write waits for it
    repoReading: null,
    gen: 0, // counts writes, so a read from before one is dropped
    ws: def ? { id: def.id, name: def.name || def.id, dirs: repoDirs(def) } : null,
    scope: "mac", // "mac" | "repo"
    repo: null, // `list --repos`'s answer
    repoError: null,
    repoLoading: false,
    query: InputState.new({ value: "", placeholder: "Search skills" }),
    q: "",
    open: null, // the opened row's key (rowKey)
    hover: null, // the row under the pointer (rowKey): its background is drawn like an opened row's
    allGaps: false, // Show N more pressed
    allEvery: false,
    fold: { every: null, claude: true, readOnly: true }, // null: open only when there are no gaps
    busy: null, // { op, name?, id? } while a write runs
    failed: null, // { key, text }: a share that couldn't write (its row says so, Try again)
    rowError: null, // { key, text }: another write on an opened row that failed
    probError: {}, // problem id → why its fix failed
    headError: null, // a Share all or Add a skill that failed without naming a skill
    keep: null, // the problem id whose Keep one choice is open
    done: null, // { text, undo, at }: the green line
    changedAt: 0, // when the list last changed under the pointer (presses within SETTLE don't count)
    away: null, // which Open in Files press found the switcher away
    choosing: false, // Choose… is on: rows tick instead of opening
    chosen: [], // the ticked rows: [{ key, dir }] (skillsfacts toggleChosen)
    confirm: null, // { from: "row", key } or { from: "choose" }: the Remove confirm line is showing
    // The page's own focus, taken while a confirm line or choose mode shows, so Esc (the dialog's
    // overlay.close) reaches the page and backs out of those before it closes the window.
    focus: cx.focus_handle(),
  };
  sk.query.on("change", (_e, cx) => { sk.q = String(sk.query.value() ?? ""); cx.notify(); });
  view.wsx.sk = sk;
}

// The page was shown (or the window opened on it): read the list again (it's quick), and the
// repos' when that scope is picked.
export function skillsShown(view, cx) {
  const sk = view.wsx?.sk;
  if (!sk) return;
  cx.spawn(async (cx) => {
    await findRealHome();
    await readList(sk, cx);
    if (sk.scope === "repo") await readRepos(sk, cx);
  });
}

// One read at a time. A read asked while one runs is skipped, unless it follows a write (fresh):
// then it waits for the running one (whose answer is from before the write, and dropped) and reads again.
async function readList(sk, cx, fresh = false) {
  if (sk.reading && !fresh) return;
  while (sk.reading) await sk.reading.catch(() => {});
  const p = (async () => {
    sk.loading = true;
    cx.notify();
    const gen = sk.gen;
    const r = await call(["list"]);
    sk.loading = false;
    if (sk.gen === gen) {
      if (r.value) { sk.list = r.value; sk.error = null; }
      else sk.error = r.error;
    }
    cx.notify();
  })();
  sk.reading = p;
  try { await p; } finally { if (sk.reading === p) sk.reading = null; }
}

async function readRepos(sk, cx, fresh = false) {
  if (!sk.ws || !sk.ws.dirs.length || (sk.repoReading && !fresh)) return;
  while (sk.repoReading) await sk.repoReading.catch(() => {});
  const p = (async () => {
    sk.repoLoading = true;
    cx.notify();
    const gen = sk.gen;
    const r = await call(["list", "--repos", ...sk.ws.dirs], 120000);
    sk.repoLoading = false;
    if (sk.gen === gen) {
      if (r.value) { sk.repo = r.value; sk.repoError = null; }
      else sk.repoError = r.error;
    }
    cx.notify();
  })();
  sk.repoReading = p;
  try { await p; } finally { if (sk.repoReading === p) sk.repoReading = null; }
}

// --- writes: each runs herdr-ws-skills, then reads the list again ---

// One write: args for the CLI; then(r, before) says what the page shows after.
function write(view, busy, args, then, cx) {
  const sk = view.wsx.sk;
  if (sk.busy) return;
  sk.busy = busy;
  sk.headError = null;
  sk.rowError = null;
  cx.notify();
  cx.spawn(async (cx) => {
    const before = sk.list;
    const r = await call(args, 180000);
    sk.gen += 1;
    sk.busy = null;
    // Rows move once the list is read again: what slides under the pointer waits (tooSoon).
    sk.changedAt = Date.now();
    await readList(sk, cx, true);
    if (sk.repo || sk.scope === "repo") await readRepos(sk, cx, true);
    then(r, before);
    sk.changedAt = Date.now();
    cx.timer.after(520, (cx) => cx.notify());
    cx.notify();
  });
}

function shareAll(view, cx) {
  const sk = view.wsx.sk;
  write(view, { op: "share-all" }, ["share", "--all"], (r, before) => {
    if (r.error) {
      const name = r.value?.skill;
      if (name) { const key = rowKey("mac", null, { name }); sk.failed = { key, text: failText(r.error, false) }; sk.open = key; }
      else sk.headError = `Couldn't share them: ${r.error}`;
      // Earlier skills got shared before the one that failed: they're said, with Undo.
      sk.done = r.value?.changed ? { text: `Shared some skills before ${name ?? "one"} stopped it.`, undo: true, at: Date.now() } : null;
      return;
    }
    sk.failed = null;
    sk.open = null;
    const skipped = Array.isArray(r.value?.skipped) ? r.value.skipped.map(String) : [];
    const why = r.value?.skippedWhy && typeof r.value.skippedWhy === "object" ? r.value.skippedWhy : {};
    sk.done = { text: doneText("share-all", { before, after: sk.list, skipped, skippedWhy: why }), undo: true, at: Date.now() };
  }, cx);
}

// One skill's Share: on this Mac, or (dir) inside that repo (share --repo <dir> <name>).
function shareOne(view, s, dir, where, cx) {
  const sk = view.wsx.sk;
  const name = s.name, key = rowKey(dir ? "repo" : "mac", dir, s);
  write(view, { op: "share", key }, dir ? ["share", "--repo", dir, name] : ["share", name], (r) => {
    if (r.error) {
      sk.failed = { key, text: failText(r.error, Boolean(r.value?.changed)) };
      sk.open = key;
      sk.done = r.value?.changed ? { text: `Part of sharing ${name} changed before it stopped.`, undo: true, at: Date.now() } : null;
      return;
    }
    sk.failed = null;
    // On this Mac it moves to Every agent (folded), so the opened row closes.
    if (sk.open === key && !dir) sk.open = null;
    sk.done = { text: doneText("share", { name, where }), undo: true, at: Date.now() };
  }, cx);
}

function undo(view, cx) {
  const sk = view.wsx.sk;
  if (tooSoon(sk.done?.at, Date.now())) return;
  write(view, { op: "undo" }, ["undo"], (r) => {
    if (r.error) { sk.headError = `Couldn't undo it: ${r.error}`; return; }
    sk.failed = null;
    sk.done = { text: doneText("undo", { message: r.value?.message }), undo: false, at: Date.now() };
  }, cx);
}

function claudeOnly(view, s, cx) {
  const sk = view.wsx.sk;
  const key = rowKey("mac", null, s);
  write(view, { op: "claude-only", name: s.name }, ["claude-only", ...(s.claudeOnly ? ["--clear"] : []), s.name], (r) => {
    if (r.error) { sk.rowError = { key, text: r.error }; return; }
    sk.open = null;
    sk.done = { text: doneText("claude-only", { message: r.value?.message || (s.claudeOnly ? `${s.name} counts as a gap again.` : `${s.name} is kept for Claude only.`) }), undo: true, at: Date.now() };
  }, cx);
}

// Remove: one skill from its opened row (from: "row") or the ticked ones (from: "choose"), on this
// Mac or (dir) inside that repo. skills: their `list` rows. One command, so one Undo puts all back.
function remove(view, skills, dir, from, cx, scope = dir ? "repo" : "mac") {
  const sk = view.wsx.sk;
  const names = skills.map((s) => s.name);
  const key = from === "row" ? rowKey(scope, dir, skills[0]) : null;
  const args = writeArgs("remove", scope, dir, names);
  if (!args) {
    sk.confirm = null;
    if (from === "row") sk.rowError = { key, text: NO_REPO_DIR };
    else sk.headError = NO_REPO_DIR;
    cx.notify();
    return;
  }
  write(view, { op: "remove", key, from }, args, (r) => {
    sk.confirm = null;
    if (r.error) {
      const text = removeFailText(r.error, Boolean(r.value?.changed), names.length);
      // Nothing changed: the row (or the choice) stays as it was, the reason said where it was asked.
      if (from === "row") sk.rowError = { key, text };
      else sk.headError = text;
      sk.done = r.value?.changed ? { text: "Part of the remove happened before it stopped.", undo: true, at: Date.now() } : null;
      return;
    }
    sk.open = null;
    sk.choosing = false;
    sk.chosen = [];
    sk.failed = null;
    sk.done = { text: removeDoneText(r.value), undo: true, at: Date.now() };
    view.handle?.focus();
  }, cx);
}

// Share N in choose mode: the ticked skills that don't reach every agent, in one share.
function shareChosen(view, skills, dir, where, cx) {
  const sk = view.wsx.sk;
  const names = skills.map((s) => s.name);
  const args = writeArgs("share", sk.scope, dir, names);
  if (!args) { sk.headError = NO_REPO_DIR; cx.notify(); return; }
  write(view, { op: "share-chosen" }, args, (r, before) => {
    if (r.error) { sk.headError = failText(r.error, Boolean(r.value?.changed)); return; }
    sk.choosing = false;
    sk.chosen = [];
    view.handle?.focus();
    sk.done = names.length === 1
      ? { text: doneText("share", { name: names[0], where: dir ? where : "" }), undo: true, at: Date.now() }
      : { text: dir ? `Shared ${names.length} skills with every agent in ${where}. Agents already running pick them up when they start again.` : doneText("share-all", { before, after: sk.list }), undo: true, at: Date.now() };
  }, cx);
}

// Choose… on and off. On: the opened row closes and the page takes the keyboard (Esc backs out).
function setChoosing(view, on, cx) {
  const sk = view.wsx.sk;
  sk.choosing = on;
  sk.chosen = [];
  sk.confirm = null;
  sk.open = null;
  sk.keep = null;
  sk.headError = null;
  if (on) sk.focus.focus();
  else view.handle?.focus();
  cx.notify();
}

// Esc while a confirm line shows takes it away; in choose mode it leaves choose mode. Then (nothing
// left to back out of) the page gives the keyboard back, and the next Esc closes the window.
function backOut(view, cx) {
  const sk = view.wsx.sk;
  if (sk.busy) { cx.stop_propagation(); return; }
  if (sk.confirm) sk.confirm = null;
  else if (sk.choosing) { sk.choosing = false; sk.chosen = []; }
  if (!sk.confirm && !sk.choosing) view.handle?.focus();
  cx.stop_propagation();
  cx.notify();
}

function fix(view, p, keepPath, cx) {
  const sk = view.wsx.sk;
  write(view, { op: "fix", id: p.id }, ["fix", p.id, ...(keepPath ? ["--keep", keepPath] : [])], (r) => {
    if (r.error) { sk.probError = { ...sk.probError, [p.id]: r.error }; return; }
    const next = { ...sk.probError };
    delete next[p.id];
    sk.probError = next;
    sk.keep = null;
    sk.done = { text: doneText("fix", { message: r.value?.message }), undo: true, at: Date.now() };
  }, cx);
}

// Add a skill…: the system's folder picker, then `add <folder>`.
function addSkill(view, cx) {
  const sk = view.wsx.sk;
  if (sk.busy) return;
  cx.spawn(async (cx) => {
    let folder = null;
    try { folder = await pickFolder({ prompt: "Add this skill" }); }
    catch (e) { sk.headError = `Couldn't open the folder picker: ${errText(e)}`; cx.notify(); return; }
    if (!folder) return;
    write(view, { op: "add" }, ["add", String(folder)], (r) => {
      if (r.error) { sk.headError = `Couldn't add it: ${r.error}`; return; }
      // A search that wouldn't show the new skill is emptied (a filter never hides what was just made).
      if (sk.q) { sk.query.set_value(""); sk.q = ""; }
      sk.done = { text: doneText("add", { message: r.value?.message || "Added the skill for every agent." }), undo: true, at: Date.now() };
    }, cx);
  });
}

// --- Opening a skill's file. SKILL.md, and a problem whose path is a Markdown file, open in Files'
// one-file editor stacked over this window, which stays on Skills (floatfile.js, as extras.js'
// editStacked: the same owner, so packageInit's watch gives the keyboard back and reads the list again
// after a save). A problem that points at a folder, or any other file, opens in Files: the switcher's
// sidebar copy takes the ask (shared "workspaces.files.open") and this window closes; with the
// switcher away the button's line says so.

function switcherHere() {
  const a = shared("workspaces.switcher.alive");
  return Boolean(a && typeof a.at === "number" && Date.now() - a.at < 15000);
}

function openInFiles(view, which, path, isDir, cx) {
  const sk = view.wsx.sk;
  if (!switcherHere()) {
    sk.away = which;
    const tick = (cx) => { if (sk.away && !switcherHere()) cx.timer.after(2000, tick); else sk.away = null; cx.notify(); };
    cx.timer.after(2000, tick);
    cx.notify();
    return;
  }
  sk.away = null;
  const now = Date.now(), queue = shared("workspaces.files.open");
  const ask = { path, isDir, line: null, on: null, placement: "beside", id: `${now}-settings-${Math.random().toString(36).slice(2, 8)}`, at: now };
  setShared("workspaces.files.open", [...(Array.isArray(queue) ? queue : []).filter((a) => a && typeof a === "object" && now - (a.at ?? 0) < 15000), ask].slice(-64));
  if (props()?.overlay) closeOverlay(props().overlay);
}
// One at a time, with this window's owner, as extras.js' editStacked (the same flag: view.wsx.floatOpening).
const stacked = (view, path) => {
  const x = view.wsx;
  if (x.floatOpening) return;
  x.floatOpening = true;
  openFloating(path, { kind: "dialog", owner: x.floatOwner }).finally(() => { x.floatOpening = false; });
};
const openSkill = (view, s) => stacked(view, `${s.folder}/SKILL.md`);
const openProblem = (view, p, cx) => {
  const path = String(p.paths?.[0] ?? "");
  if (!path) return;
  if (/\.md$/i.test(path)) stacked(view, path);
  else openInFiles(view, `prob:${p.id}`, path, true, cx);
};

// --- drawn with the Settings window's own pieces ---

// kind: "primary" (the page's one solid button), "danger" (a confirm line's red Remove: solid too,
// it's the one then), "plain", "quiet" (no border, muted words), "dim" (quiet and dimmer: Remove…).
function button(t, id, label, onClick, kind = "plain", enabled = true) {
  const danger = kind === "danger", primary = kind === "primary", quiet = kind === "quiet" || kind === "dim";
  const fill = danger ? t.blocked : primary ? t.solid : quiet ? "#00000000" : t.raised;
  return h_flex().id(id).h(30).px(12).flex_none().items_center().rounded(7).border_1()
    .border_color(danger ? t.blocked : primary ? t.solid : quiet ? "#00000000" : t.border).bg(fill)
    .text_size(13).font_medium().text_color(danger ? t.background : primary ? t.solid_foreground : kind === "dim" ? t.dim : quiet ? t.muted : t.foreground)
    .when(!enabled, (el) => el.opacity(0.45))
    .when(enabled, (el) => el.cursor_pointer().hover((s) => (primary || danger ? s.opacity(0.88) : quiet ? s.text_color(t.foreground) : s.bg(t.hover)))
      .on_click((e, cx) => { cx.stop_propagation(); onClick(e, cx); }))
    .child(label);
}

// The small quiet button of a row (Share, a problem's fix).
function small(t, id, label, onClick, enabled = true) {
  return h_flex().id(id).h(24).px(9).flex_none().items_center().rounded(6).border_1().border_color(t.input).bg(t.raised)
    .text_size(11.5).text_color(t.muted).whitespace_nowrap()
    .when(!enabled, (el) => el.opacity(0.45))
    .when(enabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((e, cx) => { cx.stop_propagation(); onClick(e, cx); }))
    .child(label);
}

const link = (t, id, label, onClick) => div().id(id).flex_none().text_size(12).text_color(t.accent).cursor_pointer()
  .hover((s) => s.opacity(0.8)).on_click(onClick).child(label);

// A line of words that wraps between them, some bold (the foreground) or mono (a path, unbroken).
function words(t, parts, size = 12.5) {
  const out = [];
  for (const p of parts) {
    if (!p.text) continue;
    if (p.mono) { out.push({ mono: true, el: div().flex_none().font_family("JetBrains Mono").text_size(size - 0.5).text_color(t.foreground).child(p.text) }); continue; }
    for (const w of String(p.text).split(" ").filter(Boolean)) {
      // A comma or full stop right after a path sits on it, with no space before it.
      if (/^[,.;:]/.test(w) && out.length && out[out.length - 1].mono) {
        const prev = out.pop();
        const head = w[0], rest = w.slice(1);
        out.push(h_flex().flex_none().child(prev.el).child(div().text_size(size).text_color(p.color ?? t.muted).child(head)));
        if (rest) out.push(div().flex_none().text_size(size).text_color(p.color ?? t.muted).child(rest));
        continue;
      }
      out.push(div().flex_none().text_size(size).text_color(p.bold ? t.foreground : p.color ?? t.muted).when(Boolean(p.bold), (el) => el.font_medium()).child(w));
    }
  }
  return h_flex().flex_wrap().gap_x(3.5).line_height("18px").children(out.map((o) => (o && o.mono ? o.el : o)));
}

// A section (Herdr 0.1.19's look, look.js): its heading ("Not every agent", the count beside it,
// Show / Hide at its right when it folds), then, unless folded, one card: the grid's header as its
// first row and the rows in a body 16px in from its sides (room for a hovered row's background,
// which reaches 10px past the columns), and the caption under the card.
function section(t, id, label, fold, head, rows, captionText) {
  const at = label.lastIndexOf(" · ");
  const name = at < 0 ? label : label.slice(0, at);
  const count = at < 0 ? undefined : label.slice(at + 3);
  const foldEl = fold && div().id(`${id}-fold`).text_size(12).text_color(t.accent).cursor_pointer()
    .hover((s) => s.opacity(0.8)).on_click(fold.onClick).child(fold.open ? "Hide" : "Show");
  const shown = !fold || fold.open;
  const lines = (Array.isArray(captionText) ? captionText : [captionText]).filter(Boolean);
  return v_flex().id(id).w_full()
    .child(heading(t, name, count, foldEl))
    .when(shown, (el) => el.child(v_flex().w_full().rounded(11).border_1().border_color(t.border).bg(t.surface)
      .when(Boolean(head), (e) => e.child(head))
      .child(v_flex().w_full().px(16).pb(head ? 4 : 0).children(rows))))
    .when(lines.length > 0, (el) => el.child(caption(t, lines)));
}

const moreRow = (t, id, n, onClick) => div().id(id).w_full().py(8).text_size(12).text_color(t.accent).cursor_pointer()
  .border_t(1).border_color(t.border).hover((s) => s.opacity(0.8)).on_click(onClick).child(`Show ${n} more`);

// The grid's header: Skill, then one column per agent.
function gridHead(t, agents, id) {
  return h_flex().id(id).w_full().px(16).pt(10).pb(6).gap(CELL_GAP).items_center().border_b(1).border_color(t.border)
    .child(div().flex_1().min_w(0).text_size(11.5).text_color(t.dim).child("Skill"))
    .children(agents.map((a) => div().w(colWidth(a.name)).flex_none().flex().justify_center().text_size(11.5).text_color(t.dim).whitespace_nowrap().child(a.name)))
    .child(div().w(ACT_W).flex_none());
}

function cell(t, id, s, a) {
  const c = cellOf(s, a.id);
  return div().id(id).w(colWidth(a.name)).h(18).flex_none().flex().items_center().justify_center().tooltip(cellTip(a.name, c))
    .child(c === "yes" ? div().w(8).h(8).rounded(4).bg(t.ansi2)
      : c === "off" ? div().text_size(11).text_color(t.dim).child("off")
      : div().text_size(12).font_semibold().text_color(t.working).child("–"));
}

const pill = (t, text, warn = false) => div().flex_none().h(20).px(7).rounded(10).flex().items_center().text_size(11)
  .bg(warn ? withAlpha(t.working, "24") : t.raised).text_color(warn ? t.working : t.muted).child(text);

// A tick box (choose mode): empty, or the accent with a check.
const tickBox = (t, on) => div().flex_none().w(15).h(15).rounded(4).border_1().flex().items_center().justify_center()
  .border_color(on ? t.accent : t.input).bg(on ? t.accent : "#00000000")
  .when(on, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(11).text_color(t.background)));

// One skill's row, and its opened detail under it. ctx: { scope, dir, agents, list, tag }.
// At rest a row shows its name, what it does and the dots; its quiet Share shows only while the
// pointer is on it. In choose mode a press ticks it (read-only rows have no box and do nothing).
function skillRow(t, view, s, ctx) {
  const sk = view.wsx.sk;
  const key = rowKey(ctx.scope, ctx.dir, s);
  const choosing = sk.choosing;
  const open = sk.open === key && !choosing;
  const hovered = sk.hover === key;
  const ticked = choosing && sk.chosen.some((c) => c.key === key);
  const id = `wsx-sk-${ctx.scope}-${ctx.dir ? ctx.dirIndex : ""}-${s.readOnly ? "ro-" : ""}${s.name}`;
  const canShare = Boolean(s.gap) && !s.readOnly;
  const sharing = sk.busy?.op === "share" && sk.busy.key === key;
  const press = (_e, cx) => {
    if (choosing) {
      if (!canRemove(s) || sk.busy || sk.confirm) return;
      sk.chosen = toggleChosen(sk.chosen, key, ctx.dir);
      sk.headError = null;
    } else { sk.open = open ? null : key; sk.keep = null; sk.confirm = null; sk.rowError = null; }
    cx.notify();
  };
  const line = h_flex().id(id).w_full().py(7).gap(CELL_GAP).items_center()
    .when(!choosing || canRemove(s), (el) => el.cursor_pointer())
    .when(open, (el) => el.py(9))
    .when(!open && !ctx.first, (el) => el.border_t(1).border_color(hovered || ticked ? "#00000000" : t.border))
    .when(!open, (el) => el
      .on_hover((on, cx) => { const next = on ? key : sk.hover === key ? null : sk.hover; if (next !== sk.hover) { sk.hover = next; cx.notify(); } }))
    .on_click(press)
    .when(choosing, (el) => el.child(div().w(15).mr(6).flex_none().when(canRemove(s), (e) => e.child(tickBox(t, ticked)))))
    .child(v_flex().flex_1().min_w(0)
      .child(h_flex().gap(8).items_center().min_w(0)
        .child(div().min_w(0).truncate().font_family("JetBrains Mono").text_size(13).text_color(t.foreground).child(s.name))
        .when(Boolean(s.claudeOnly), (el) => el.child(pill(t, "Claude only")))
        .when(Boolean(ctx.tag), (el) => el.child(pill(t, ctx.tag, true))))
      .child(div().min_w(0).truncate().text_size(12).text_color(t.dim).child(s.description || "No description")))
    .children(ctx.agents.map((a) => cell(t, `${id}-c-${a.id}`, s, a)))
    .child(h_flex().w(ACT_W).flex_none().justify_end()
      .when(canShare && !open && !choosing && (hovered || sharing), (el) => el.child(small(t, `${id}-share`, sharing ? "Sharing…" : "Share",
        (_e, cx) => { if (!tooSoon(sk.changedAt, Date.now())) shareOne(view, s, ctx.dir, ctx.where, cx); }, !sk.busy))));
  // Hovered or ticked: the opened row's background (10px wider than the columns, rounded), so the
  // name and Share don't touch its edges; the row's line goes clear under it.
  if (!open) return [div().id(`${id}-wrap`).relative().w_full()
    .when(hovered || ticked, (el) => el.child(div().absolute().top(0).bottom(0).left(-10).right(-10).rounded(8).bg(ticked ? t.selected ?? t.chrome : t.chrome)))
    .child(line)];
  // Opened: one block, its background 10px wider than the columns on each side (behind them, so
  // the cells stay under the header's names).
  return [div().id(`${id}-open`).relative().w_full().mb(6)
    .child(div().absolute().top(0).bottom(0).left(-10).right(-10).rounded(8).bg(t.chrome))
    .child(line).child(detail(t, view, s, ctx, key, id))];
}

// The confirm line in an opened skill, in place of its buttons: what Remove will do, a red Remove
// and a quiet Cancel (Esc cancels too).
function rowConfirm(t, view, s, ctx, id) {
  const sk = view.wsx.sk;
  const busy = sk.busy?.op === "remove";
  return h_flex().id(`${id}-confirm`).w_full().mt(4).pt(10).gap(10).items_center().border_t(1).border_color(t.border)
    .child(v_flex().flex_1().min_w(0)
      .child(div().text_size(13).text_color(t.foreground).child(removeQuestion([s], ctx.dir ? ctx.where : "")))
      .child(div().pt(1).text_size(12).line_height("17px").text_color(t.dim).child(removeSub([s]))))
    // While it runs, "Removing…" stays readable (not greyed); presses are ignored.
    .child(button(t, `${id}-rm-go`, removeGo(1, busy), (_e, cx) => { if (!sk.busy) remove(view, [s], ctx.dir, "row", cx, ctx.scope); }, "danger", !sk.busy || busy))
    .child(button(t, `${id}-rm-cancel`, "Cancel", (_e, cx) => { sk.confirm = null; view.handle?.focus(); cx.notify(); }, "quiet", !sk.busy));
}

// An opened skill: where it lives, why each agent can or can't use it, its buttons (Remove… quiet
// at the far end), or the confirm line once Remove… is pressed.
function detail(t, view, s, ctx, key, id) {
  const sk = view.wsx.sk;
  const live = livesIn(s, homes());
  const failed = sk.failed?.key === key ? sk.failed : null;
  const rowErr = sk.rowError?.key === key ? sk.rowError.text : null;
  const primary = ctx.primary;
  const canShare = Boolean(s.gap) && !s.readOnly;
  const sharing = sk.busy?.op === "share" && sk.busy.key === key;
  const confirming = sk.confirm?.from === "row" && sk.confirm.key === key;
  return v_flex().id(`${id}-detail`).w_full().pt(2).pb(12).gap(6)
    .child(words(t, [{ text: "Lives in", bold: true }, { text: live.path, mono: true }, { text: live.rest }]))
    .children(reasons(ctx.list, s).map((r) => words(t, [{ text: r.bold, bold: true }, { text: r.rest }])))
    .when(Boolean(failed), (el) => el.child(div().text_size(12).line_height("17px").text_color(t.blocked).child(failed.text)))
    .when(Boolean(rowErr), (el) => el.child(div().text_size(12).line_height("17px").text_color(t.blocked).child(rowErr)))
    .when(confirming, (el) => el.child(rowConfirm(t, view, s, ctx, id)))
    .when(!confirming, (el) => el.child(h_flex().pt(4).gap(8).items_center()
      .when(canShare || Boolean(failed), (e) => e.child(button(t, `${id}-go`,
        sharing ? "Sharing…" : failed ? "Try again" : "Share with every agent",
        (_e, cx) => shareOne(view, s, ctx.dir, ctx.where, cx), primary === "retry" || primary === "share-one" ? "primary" : "plain", !sk.busy)))
      .child(button(t, `${id}-files`, "Open SKILL.md", () => openSkill(view, s)))
      .when(ctx.scope === "mac" && !s.readOnly, (e) => e.child(button(t, `${id}-claude`, claudeOnlyLabel(s), (_e, cx) => claudeOnly(view, s, cx), "quiet", !sk.busy)))
      .when(canRemove(s), (e) => e.child(div().flex_1()).child(button(t, `${id}-rm`, "Remove…", (_e, cx) => {
        if (tooSoon(sk.changedAt, Date.now())) return;
        sk.confirm = { from: "row", key };
        sk.rowError = null;
        sk.focus.focus();
        cx.notify();
      }, "dim", !sk.busy)))))
    // No Remove…: the CLI would refuse it (outside the home folder, …); its sentence says why.
    .when(Boolean(removeWhyOf(s)), (el) => el.child(div().text_size(12).line_height("17px").text_color(t.dim).child(tildeAll(removeWhyOf(s), homes()))));
}

// A problem's row ("daily-log: 3 old copies load as skills in OpenCode and Grok"), its button, and
// the Keep one choice under it while that's open.
function problemRow(t, view, list, p, first = false) {
  const sk = view.wsx.sk;
  const v = problemView(list, p, homes());
  const id = `wsx-sk-p-${p.id}`;
  const err = sk.probError[p.id];
  const fixing = sk.busy?.op === "fix" && sk.busy.id === p.id;
  const press = (_e, cx) => {
    if (tooSoon(sk.changedAt, Date.now())) return;
    if (v.act === "fix") fix(view, p, null, cx);
    else if (v.act === "keep") { sk.keep = sk.keep === p.id ? null : p.id; cx.notify(); }
    else openProblem(view, p, cx);
  };
  const away = sk.away === `prob:${p.id}` && !switcherHere();
  return v_flex().id(id).w_full().when(!first, (el) => el.border_t(1).border_color(t.border))
    .child(h_flex().w_full().py(9).gap(12).items_start()
      .child(div().flex_none().mt(7).w(6).h(6).rounded(3).bg(t.working))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(words(t, [{ text: `${p.skill}:`, mono: true }, { text: v.title, color: t.foreground }], 13))
        .when(Boolean(v.sub), (el) => el.child(div().text_size(12).line_height("17px").text_color(t.dim).child(v.sub)))
        .when(Boolean(err), (el) => el.child(div().text_size(12).line_height("17px").text_color(t.blocked).child(err)))
        .when(away, (el) => el.child(div().text_size(12).line_height("17px").text_color(t.muted).child(AWAY_WORDS))))
      .child(small(t, `${id}-go`, fixing ? "Working…" : v.button, press, !sk.busy || v.act === "open")))
    .when(sk.keep === p.id, (el) => el.child(keepBox(t, view, p)));
}

// Keep one: a row per copy, with where it is and its path; the others go to the Trash.
function keepBox(t, view, p) {
  const sk = view.wsx.sk;
  const id = `wsx-sk-keep-${p.id}`;
  return v_flex().id(id).w_full().mb(10).p(10).gap(8).rounded(8).bg(t.chrome)
    .child(h_flex().gap(10).items_center()
      .child(div().flex_1().text_size(12.5).text_color(t.foreground).child(`Which copy of ${p.skill} should stay?`))
      .child(div().id(`${id}-cancel`).text_size(12).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => { sk.keep = null; cx.notify(); }).child("Cancel")))
    .children(keepChoices(p, homes()).map((c, i) => h_flex().id(`${id}-${i}`).gap(12).items_center()
      .child(v_flex().flex_1().min_w(0)
        .child(div().text_size(12.5).text_color(t.foreground).child(`The one in ${c.place}`))
        .child(div().min_w(0).truncate().font_family("JetBrains Mono").text_size(11.5).text_color(t.dim).child(c.shown)))
      .child(small(t, `${id}-${i}-go`, "Keep this", (_e, cx) => fix(view, p, c.path, cx), !sk.busy))))
    .child(div().text_size(12).line_height("17px").text_color(t.dim).child("The other copy goes to the Trash and its place points to the one you keep. Undo puts it back."));
}

// The search box: an × while it holds text, and Esc in it empties it (Esc reaches a dialog as
// Herdr's overlay.close, so it's claimed here while there's text; empty, Esc closes the window).
function searchBox(t, sk) {
  const has = Boolean(sk.q);
  return h_flex().id("wsx-sk-search").flex_1().min_w(0).h(28).px(9).gap(7).items_center().rounded(7).border_1().border_color(t.input).bg(t.background)
    .when(has, (el) => el.on_action("overlay.close", (_e, cx) => { sk.query.set_value(""); sk.q = ""; cx.stop_propagation(); cx.notify(); }))
    .child(svg("mods/workspace-chrome/search.svg").size(13).flex_none().text_color(t.dim))
    .child(Input.new(sk.query).flex_1().min_w(0).text_size(13).text_color(t.foreground))
    .when(has, (el) => el.child(div().id("wsx-sk-search-x").flex_none().cursor_pointer().text_color(t.dim).hover((s) => s.text_color(t.foreground))
      .tooltip("Clear the search").on_click((_e, cx) => { sk.query.set_value(""); sk.q = ""; cx.notify(); }).child(svg("mods/workspace-chrome/x.svg").size(12))));
}

// This Mac | Repos · <workspace>, drawn as the window's other choices.
function scopeSwitch(t, view) {
  const sk = view.wsx.sk;
  const pick = (scope, cx) => {
    if (sk.scope === scope) return;
    sk.scope = scope;
    sk.open = null;
    sk.keep = null;
    sk.choosing = false;
    sk.chosen = [];
    sk.confirm = null;
    cx.notify();
    if (scope === "repo") cx.spawn(async (cx) => { await readRepos(sk, cx); });
  };
  const seg = (scope, label) => div().id(`wsx-sk-scope-${scope}`).px(10).py(3).rounded(6).border_1().text_size(12.5).whitespace_nowrap()
    .when(sk.scope === scope, (el) => el.bg(t.raised).text_color(t.foreground).border_color(t.border))
    .when(sk.scope !== scope, (el) => el.border_color("#00000000").text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => pick(scope, cx)))
    .child(label);
  return h_flex().flex_none().p(2).gap(2).rounded(8).border_1().border_color(t.border)
    .child(seg("mac", "This Mac")).child(seg("repo", `Repos · ${sk.ws.name}`));
}

// Search, the scope switch, then Choose… (quiet) and Add a skill…; in choose mode only Cancel, hidden
// while the choose confirm shows (its own Cancel is the one way back then).
// canChoose: there are rows to choose from.
function tools(t, view, canChoose = false) {
  const sk = view.wsx.sk;
  return h_flex().w_full().gap(8).items_center()
    .child(searchBox(t, sk))
    .when(Boolean(sk.ws), (el) => el.child(scopeSwitch(t, view)))
    .when(sk.choosing && sk.confirm?.from !== "choose", (el) => el.child(button(t, "wsx-sk-choose-cancel", "Cancel", (_e, cx) => setChoosing(view, false, cx), "quiet", !sk.busy)))
    .when(!sk.choosing && canChoose, (el) => el.child(button(t, "wsx-sk-choose", "Choose…", (_e, cx) => setChoosing(view, true, cx), "quiet", !sk.busy)))
    .when(!sk.choosing, (el) => el.child(button(t, "wsx-sk-add", sk.busy?.op === "add" ? "Adding…" : "Add a skill…", (_e, cx) => addSkill(view, cx), "plain", !sk.busy)));
}

// Choose mode's head, in place of the answer line: what's ticked with Share N (only the ticked
// gaps; gone when there are none) and Remove N… (the solid one); nothing ticked, no button. Remove
// N… turns it into the confirm line. chosen: the ticked skills' rows; dir/where: the repo (Repos).
function chooseBlock(t, view, chosen, dir, where) {
  const sk = view.wsx.sk;
  const n = chosen.length;
  const busy = sk.busy?.op === "remove";
  if (sk.confirm?.from === "choose" && n) {
    return h_flex().id("wsx-sk-choose-confirm").w_full().mb(14).px(12).py(10).gap(10).items_center().rounded(8).bg(withAlpha(t.blocked, "1f"))
      .child(v_flex().flex_1().min_w(0)
        .child(div().text_size(13).text_color(t.foreground).child(removeQuestion(chosen, dir ? where : "")))
        .child(div().pt(1).text_size(12).line_height("17px").text_color(t.dim).child(removeSub(chosen))))
      .child(button(t, "wsx-sk-choose-rm-go", removeGo(n, busy), (_e, cx) => { if (!sk.busy) remove(view, chosen, dir, "choose", cx, sk.scope); }, "danger", !sk.busy || busy))
      .child(button(t, "wsx-sk-choose-rm-cancel", "Cancel", (_e, cx) => { sk.confirm = null; cx.notify(); }, "quiet", !sk.busy));
  }
  const gaps = chosen.filter(shareable);
  const h = chooseHead(n);
  const sharing = sk.busy?.op === "share-chosen";
  return h_flex().id("wsx-sk-choose-head").w_full().pb(14).gap(10).items_center()
    .child(v_flex().flex_1().min_w(0)
      .child(div().text_size(14).text_color(t.foreground).child(h.text))
      .when(Boolean(h.sub), (el) => el.child(div().pt(1).text_size(12).line_height("17px").text_color(t.dim).child(h.sub))))
    .when(gaps.length > 0, (el) => el.child(button(t, "wsx-sk-choose-share", sharing ? "Sharing…" : shareChosenLabel(gaps.length),
      (_e, cx) => shareChosen(view, gaps, dir, where, cx), "plain", !sk.busy)))
    .when(n > 0, (el) => el.child(button(t, "wsx-sk-choose-rm", removeChosenLabel(n), (_e, cx) => {
      sk.confirm = { from: "choose" };
      sk.headError = null;
      sk.focus.focus();
      cx.notify();
    }, "primary", !sk.busy)));
}

// The shape of the list while it reads, so nothing jumps when it lands.
const SKEL = [[118, 286], [96, 240], [140, 330], [104, 262], [126, 300], [88, 228], [132, 318]];
function skeleton(t) {
  return SKEL.map(([a, b], i) => v_flex().id(`wsx-sk-skel-${i}`).w_full().py(9).gap(6).when(i > 0, (el) => el.border_t(1).border_color(t.border))
    .child(div().w(a).h(10).rounded(5).bg(t.raised))
    .child(div().w(b).h(8).rounded(4).bg(t.raised)));
}

function doneLine(t, view) {
  const sk = view.wsx.sk;
  const canUndo = sk.done.undo && Boolean(sk.list?.undo);
  return h_flex().id("wsx-sk-done").w_full().mb(14).px(12).py(9).gap(10).items_center().rounded(8).bg(withAlpha(t.ansi2, "1f"))
    .child(div().flex_1().min_w(0).text_size(12.5).line_height("18px").text_color(t.foreground).child(sk.done.text))
    .when(canUndo, (el) => el.child(sk.busy?.op === "undo" ? div().flex_none().text_size(12).text_color(t.muted).child("Undoing…")
      : link(t, "wsx-sk-undo", "Undo", (_e, cx) => { if (!sk.busy) undo(view, cx); })));
}

const errLine = (t, id, text) => div().id(id).pb(10).text_size(12).line_height("17px").text_color(t.blocked).child(text);

// The page (Herdr 0.1.19's look): no title (the list at the left names it); the answer line, the
// green line and the tools on top, then the sections 26px apart, each a heading over a card. The
// page's sentence is the first card's caption (under the top part when there's no card).
// secs: section()'s arguments after t, as { id, label, fold, head, rows, cap }.
function layout(t, intro, top, secs) {
  const out = secs.map((x, i) => section(t, x.id, x.label, x.fold ?? null, x.head ?? null, x.rows ?? [], [i === 0 ? intro : null, ...(Array.isArray(x.cap) ? x.cap : [x.cap])]));
  return v_flex().w_full().gap(26)
    .child(v_flex().w_full().children(top.filter(Boolean)).when(!secs.length && Boolean(intro), (el) => el.child(caption(t, intro))))
    .children(out);
}

// Rows of a section's body: the first has no line above it (the card's edge or the header has one).
const firstOf = (list, make) => list.flatMap((x, i) => make(x, i === 0));

// The answer line: the headline (and the kinds of gap under it), the page's button at its right.
function head(t, text, sub, ok, btn) {
  return h_flex().id("wsx-sk-head").w_full().pb(14).gap(12).items_center()
    .child(v_flex().flex_1().min_w(0)
      .child(div().text_size(13.5).text_color(ok ? t.foreground : t.foreground).child(text))
      .when(Boolean(sub), (el) => el.child(div().pt(1).text_size(12).line_height("17px").text_color(t.dim).child(sub))))
    .when(Boolean(btn), (el) => el.child(btn));
}

// The This Mac scope.
function macPage(t, view) {
  const sk = view.wsx.sk;
  const list = sk.list;
  if (!list) {
    if (sk.error && !sk.loading) {
      return layout(t, INTRO, [head(t, "Couldn't read the skills", sk.error, false,
        button(t, "wsx-sk-reload", "Try again", (_e, cx) => cx.spawn(async (cx) => { await readList(sk, cx); }), "primary"))], []);
    }
    return layout(t, INTRO, [head(t, scanningLine(sk.lastAgents ?? 0), "", false, null), tools(t, view)],
      [{ id: "wsx-sk-s-reading", label: "Skills", rows: skeleton(t) }]);
  }
  const agents = agentsOf(list);
  sk.lastAgents = agents.length;
  const secs = sectionsOf(list);
  const problems = problemsFor(list);
  const openName = sk.open?.startsWith("mac::own:") ? sk.open.slice(9) : null;
  // Choose mode: the ticked rows (read-only ones never are), by their keys.
  const byKey = new Map([...secs.gaps, ...secs.every, ...secs.claudeOnly].filter(canRemove).map((s) => [rowKey("mac", null, s), s]));
  const chosen = sk.choosing ? sk.chosen.map((c) => byKey.get(c.key)).filter(Boolean) : [];
  // Try again leads only while the skill that failed is open (its button is in that row). While
  // removing, the confirm line's red Remove (or Remove N…) is the one solid button.
  const rp = removePrimary({ confirming: sk.confirm?.from === "row" || (Boolean(sk.confirm) && chosen.length > 0), choosing: sk.choosing, chosen: chosen.length });
  const primary = rp !== undefined ? rp : primaryOf({ list, openGap: secs.gaps.some((g) => g.name === openName), failed: Boolean(sk.open) && sk.failed?.key === sk.open });
  const ctx = { scope: "mac", dir: null, agents, list, primary };
  const rows = (xs) => firstOf(xs, (s, first) => skillRow(t, view, s, { ...ctx, first }));

  // The head: the green line after a change, then the answer while gaps are left.
  const h = headline(list);
  const shareBtn = button(t, "wsx-sk-share-all", sk.busy?.op === "share-all" ? "Sharing…" : shareAllLabel(secs.gaps.length),
    (_e, cx) => { if (!tooSoon(sk.changedAt, Date.now())) shareAll(view, cx); }, primary === "share-all" ? "primary" : "plain", !sk.busy);
  const top = [
    sk.done && doneLine(t, view),
    sk.choosing && chooseBlock(t, view, chosen, null, ""),
    !sk.choosing && (!sk.done || secs.gaps.length > 0) && head(t, h.text, h.sub, h.ok, secs.gaps.length ? shareBtn : null),
    sk.headError && errLine(t, "wsx-sk-head-error", sk.headError),
    sk.error && errLine(t, "wsx-sk-read-error", `Couldn't read the skills again: ${sk.error}`),
    tools(t, view, byKey.size > 0),
  ];

  if (sk.q.trim()) {
    const r = searched(list, sk.q);
    return layout(t, INTRO, top, [{ id: "wsx-sk-s-search", label: "Skills", head: gridHead(t, agents, "wsx-sk-gh-search"), rows: rows(r.rows), cap: searchFoot(r.rows.length, r.of, r.q) }]);
  }

  const out = [];
  // Not every agent.
  if (secs.gaps.length) {
    const g = shownGaps(secs.gaps, { all: sk.allGaps, open: openName });
    out.push({ id: "wsx-sk-s-gaps", label: `Not every agent · ${secs.gaps.length}`, head: gridHead(t, agents, "wsx-sk-gh-gaps"),
      rows: [...rows(g.rows), g.more > 0 && moreRow(t, "wsx-sk-more-gaps", g.more, (_e, cx) => { sk.allGaps = true; cx.notify(); })].filter(Boolean) });
  }
  // Needs a look.
  if (problems.length) {
    out.push({ id: "wsx-sk-s-probs", label: `Needs a look · ${problems.length}`, rows: firstOf(problems, (p, first) => [problemRow(t, view, list, p, first)]) });
  }
  // Every agent: folded while there are gaps, open (seven, then Show N more) when there are none.
  if (secs.every.length) {
    const open = sk.fold.every ?? secs.gaps.length === 0;
    const shown = sk.allEvery || secs.every.length <= FIRST_GAPS ? secs.every : secs.every.slice(0, FIRST_GAPS);
    out.push({ id: "wsx-sk-s-every", label: `Every agent · ${secs.every.length}`, fold: { open, onClick: (_e, cx) => { sk.fold.every = !open; cx.notify(); } },
      head: gridHead(t, agents, "wsx-sk-gh-every"),
      rows: [...rows(shown), shown.length < secs.every.length && moreRow(t, "wsx-sk-more-every", secs.every.length - shown.length, (_e, cx) => { sk.allEvery = true; cx.notify(); })].filter(Boolean) });
  }
  // Kept for Claude only.
  if (secs.claudeOnly.length) {
    const open = !sk.fold.claude;
    out.push({ id: "wsx-sk-s-claude", label: `Kept for Claude only · ${secs.claudeOnly.length}`, fold: { open, onClick: (_e, cx) => { sk.fold.claude = open; cx.notify(); } },
      head: gridHead(t, agents, "wsx-sk-gh-claude"), rows: rows(secs.claudeOnly) });
  }
  // From plugins and built in: read-only, and the answer's notes under it.
  const notes = readOnlyFoot(list);
  if (secs.readOnly.length) {
    const open = !sk.fold.readOnly;
    out.push({ id: "wsx-sk-s-ro", label: `From plugins and built in · ${secs.readOnly.length}`, fold: { open, onClick: (_e, cx) => { sk.fold.readOnly = open; cx.notify(); } },
      head: gridHead(t, agents, "wsx-sk-gh-ro"), rows: rows(secs.readOnly), cap: notes });
  } else if (notes.length > 1) {
    if (out.length) out[out.length - 1].cap = notes.slice(1);
    else top.push(caption(t, notes.slice(1)));
  }
  return layout(t, INTRO, top, out);
}

// The Repos · <workspace> scope.
function repoPage(t, view) {
  const sk = view.wsx.sk;
  const ws = sk.ws;
  const intro = ws ? repoIntro(ws.name) : NO_WORKSPACE;
  if (!ws) return layout(t, intro, [tools(t, view)], []);
  const list = sk.repo;
  if (!list) {
    if (sk.repoError && !sk.repoLoading) {
      return layout(t, intro, [head(t, `Couldn't read ${ws.name}'s repos`, sk.repoError, false,
        button(t, "wsx-sk-repo-reload", "Try again", (_e, cx) => cx.spawn(async (cx) => { await readRepos(sk, cx); }), "primary"))], []);
    }
    return layout(t, intro, [head(t, ws.dirs.length ? `Looking through ${ws.name}'s repos…` : `No skills in ${ws.name}'s repos`, "", false, null), tools(t, view)],
      ws.dirs.length > 0 ? [{ id: "wsx-sk-s-reading", label: "Skills", rows: skeleton(t) }] : []);
  }
  const agents = agentsOf(list);
  const secs = repoSections(list, homes());
  const problems = problemsFor(list, true);
  const openGap = secs.some((sec) => sec.skills.some((s) => s.gap && !s.readOnly && sk.open === rowKey("repo", sec.dir, s)));
  // Choose mode: one repo at a time (one --repo, one Undo); the ticked rows by their keys.
  const byKey = new Map(secs.flatMap((sec) => sec.skills.filter(canRemove).map((s) => [rowKey("repo", sec.dir, s), { s, sec }])));
  const picked = sk.choosing ? sk.chosen.map((c) => byKey.get(c.key)).filter(Boolean) : [];
  const chosen = picked.map((x) => x.s);
  const chosenSec = picked[0]?.sec ?? null;
  const rp = removePrimary({ confirming: sk.confirm?.from === "row" || (Boolean(sk.confirm) && chosen.length > 0), choosing: sk.choosing, chosen: chosen.length });
  const primary = rp !== undefined ? rp : primaryOf({ list, scope: "repo", repoProblems: problems, openGap, failed: Boolean(sk.open) && sk.failed?.key === sk.open });
  const differ = problems.filter((p) => p.fix === "keep");
  const h = repoHeadline(problems, secs, ws.name);
  const first = differ[0];
  // Make one copy… stays while copies differ; it's the solid one unless an opened row's Share leads,
  // or its own choice is open (then the next step is one of two equal Keep this).
  const keepBtn = first
    ? button(t, "wsx-sk-make-one", "Make one copy…", (_e, cx) => { sk.keep = sk.keep === first.id ? null : first.id; cx.notify(); }, primary === "keep" && sk.keep !== first.id ? "primary" : "plain", !sk.busy)
    : null;
  const top = [
    sk.done && doneLine(t, view),
    sk.choosing && chooseBlock(t, view, chosen, chosenSec?.dir ?? null, chosenSec?.title ?? ""),
    !sk.choosing && head(t, h.text, h.sub, false, keepBtn),
    !sk.choosing && Boolean(first) && sk.keep === first?.id && keepBox(t, view, first),
    sk.headError && errLine(t, "wsx-sk-head-error", sk.headError),
    tools(t, view, byKey.size > 0),
  ];

  const q = sk.q.trim().toLowerCase();
  const tagOf = (s) => (differ.some((p) => p.skill === s.name) ? "2 versions" : "");
  const out = [];
  secs.forEach((sec, i) => {
    const shown = sec.skills.filter((s) => !q || String(s.name).toLowerCase().includes(q) || String(s.description ?? "").toLowerCase().includes(q));
    if (!shown.length) return;
    const ctx = { scope: "repo", dir: sec.dir, dirIndex: i, where: sec.title, agents, list, primary };
    out.push({ id: `wsx-sk-s-repo-${i}`, label: `${sec.title} · ${sec.skills.length}`, head: gridHead(t, agents, `wsx-sk-gh-repo-${i}`),
      rows: firstOf(shown, (s, first) => skillRow(t, view, s, { ...ctx, tag: tagOf(s), first })) });
  });
  // The repo's other problems (an old copy, a broken link) have their own rows.
  const others = problems.filter((p) => p !== first);
  if (others.length) {
    out.push({ id: "wsx-sk-s-repo-probs", label: `Needs a look · ${others.length}`, rows: firstOf(others, (p, f) => [problemRow(t, view, list, p, f)]) });
  }
  // The foot explains Make one copy…, which choose mode hides.
  if (Boolean(first) && !sk.choosing) {
    if (out.length) out[out.length - 1].cap = REPO_FOOT;
    else top.push(caption(t, REPO_FOOT));
  }
  return layout(t, intro, top, out);
}

// The page: the window's body shows it for "skills".
// The page holds its own focus while a confirm line or choose mode shows (taken when Remove…,
// Choose… or Remove N… is pressed), so Esc, which reaches a dialog as overlay.close, backs out of
// those first; with nothing to back out of it isn't claimed and closes the window as before.
export function skillsPage(t, view) {
  const sk = view.wsx?.sk;
  if (!sk) return layout(t, INTRO, [head(t, scanningLine(0), "", false, null)], [{ id: "wsx-sk-s-reading", label: "Skills", rows: skeleton(t) }]);
  return v_flex().id("wsx-sk-page").w_full().track_focus(sk.focus)
    .when(Boolean(sk.confirm) || sk.choosing, (el) => el.on_action("overlay.close", (_e, cx) => backOut(view, cx)))
    .child(sk.scope === "repo" ? repoPage(t, view) : macPage(t, view));
}
