// prdialog.js: the Open a pull request dialog, which Changes' Push & PR… and a Worktrees row's
// Open PR… both open: ws-changes as a dialog with props { dialog: "pr", root, on, branch, base,
// baseRef, ahead, dirty, workspace, repo }, and from Specs also { title, body } (a decision accepted on
// its own branch), which take the place of the commits' prefill. It reads the branch's commits for its Title and
// Description, says when the title doesn't follow Conventional Commits where the repo (or the
// workspace's "conventionalCommits") uses them, then pushes the branch to origin and opens the pull
// request with gh. After: the workspace's card for that branch gets its pr: line (prs.js follows it
// from there), a toast has Open on GitHub and Copy link (ws-toast), and shared "workspaces.pr.opened"
// tells Changes and Worktrees to look again. The rules are in prcreatefacts.js.
//
// Generate (on the Description row) has an agent's CLI write the title and description from the
// branch's commits, git diff --stat and the diff (cut at 24,000 characters), with Settings >
// Automations' Drafter (claude, codex, agy or pi, as ws-automations drafts); Undo puts back what was
// there. Write | Preview shows the description as Markdown (mdpreview.js, shared with the PR rules editor).
// The drafting rules are in prdrafter.js.
//
// Generate | ▾: the ▾ opens a picker (a Popup under it, as Files' Open in ▾): Agent (Auto or an
// installed CLI), Model and Effort for a named one (knobs.js, copied from ws-switcher: its flags,
// models and levels), each pick saved at once to "pr" in ~/.herdr/settings.jsonc (withPrSetting,
// comments kept, written only over the text read). Under them, Edit (or Create) the workspace's and
// the global PR rules (PR.md, a starter comment when new), in Files' one-file editor stacked over this
// one (floatfile.js, ADR "Files opened from outside Files float in Files' one-file editor"), which leaves
// this dialog as it was and says when it saved and closed (shared "workspaces.files.stamps", floatfacts
// stampsSeen: this dialog takes the keyboard back on its close, as Herdr gives it to the frame, not a
// field, and reads the rules again on a save); and the repo's pull request template when it has one.
// Generate follows all three (prdrafter.js rulesLines).

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input, TextareaState, Textarea, Popup } from "gpui-base";
import { theme, props, closeOverlay, openOverlay, notify, setShared, shared, readTextFile, writeTextFile, home, window, checking, knownAgents } from "herdr";
import { openFloating } from "./floatfile.js";
import { FLOAT_STAMPS, STAMP_KEEP, stampsSeen, stampsStart } from "./floatfacts.js";
import { exec } from "./posix.js";
import * as fs from "fs/promises";
import { PR_DRAFTER_NAMES, PR_DRAFTER_ORDER, PR_DRAFT_MODEL, PR_DRAFT_TIMEOUT, PR_SCHEMA, SCHEMA_FILE_SH, schemaFileOk, promptBudget, drafterSetting, pickPrDrafters, buildPrPrompt, buildPrDraftCommand, decisionsKeptOut, parsePrDraftOutput, allFailed, diffArgs,
  parsePrSetting, withPrSetting, startFields, prGenerator, generatorSummary, okModel, TEMPLATE_PATHS, hasRuleText, rulesSummary, prRulesSpec, rulesToFiles, rulesPressOk } from "./prdrafter.js";
import { writePreviewToggle, markdownPreview } from "./mdpreview.js";
import { KNOBS, configModels, keptModels, listModels, shownModels } from "./knobs.js";
import { conventionalSetting, conventionalOn, isConventionalTitle, typesIn, parseLog, prefill, pushArgs, createArgs, parsePrUrl, prError, withPr, cardFields, expandHome, prToast, okBranch } from "./prcreatefacts.js";

// The board's words for Esc and × with something typed (ws-board's ASK_AGAIN).
const ASK_AGAIN = { esc: "Press Esc again to close and drop what you typed.", x: "Click × again to close and drop what you typed." };
const PUSH_TIMEOUT = 300000; // a pre-push hook may run the tests
const CREATE_TIMEOUT = 120000;
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false"];
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const inside = (p, dir) => Boolean(p && dir) && (p === dir || p.startsWith(dir + "/"));
const message = (e) => String(e?.message ?? e);
const tilde = (p) => (p && p.startsWith(home() + "/") ? `~${p.slice(home().length)}` : p);
// Model chips the picker shows at most (knobs.js shownModels): a longer list takes the box.
const MODEL_CHIPS = 8;

// The agents Herdr knows (knownAgents()), asked once while the dialog is open: which drafters are
// installed, and where Herdr starts each one.
let agentsSeen = null;
// Where a CLI is: on Herdr's PATH (its name is enough), else the path your login shell gives (only a
// line starting with "/" is taken), as ws-automations' programBin finds a drafter. "" when it's on
// the PATH or nowhere.
const bins = new Map();
async function programBin(name) {
  if (bins.has(name)) return bins.get(name);
  let bin = "";
  const onPath = await exec("sh", ["-c", 'command -v "$1"', "sh", name], { timeout: 5000 }).catch(() => null);
  if (!String(onPath?.stdout ?? "").trim()) {
    for (const flags of ["-lc", "-lic"]) {
      const found = await exec("sh", ["-c", 'exec "${SHELL:-/bin/sh}" "$1" "command -v $2"', "sh", flags, name], { timeout: 15000 }).catch(() => null);
      bin = String(found?.stdout ?? "").split("\n").map((l) => l.trim()).filter((l) => l.startsWith("/")).pop() ?? "";
      if (bin) break;
    }
  }
  bins.set(name, bin);
  return bin;
}

// The workspace a checkout belongs to: the one whose root or folders hold it, else the one shown.
export function workspaceOf(root) {
  const defs = (shared("workspaces.defs") ?? []).filter((d) => d && !d.error);
  const hit = defs.find((d) => [d.root, ...(d.folders ?? []), ...Object.values(d.real ?? {})].some((dir) => inside(root, dir)));
  return hit?.id ?? shared("workspaces.active") ?? null;
}

// A multi-line box takes ⌘/Ctrl+Enter itself: it puts a line break at the cursor, then says "submit"
// with `secondary` (ws-board's dropEnterBreak). This takes that break back out.
export function dropEnterBreak(state) {
  const at = state.selected_range()?.start ?? -1, text = state.value();
  if (at > 0 && text[at - 1] === "\n") {
    state.set_value(text.slice(0, at - 1) + text.slice(at));
    state.set_selected_range({ start: at - 1, end: at - 1 });
  }
}

export class PrDialog {
  constructor(cx) {
    const p = props() ?? {};
    this.handle = cx.focus_handle();
    this.titleInput = InputState.new({ placeholder: "What this pull request does" });
    this.bodyInput = TextareaState.new({ rows: 8, placeholder: "What changed and why. Markdown works." });
    this.baseInput = InputState.new({ value: p.base ?? "", placeholder: "main" });
    this.draft = false;
    this.reading = true;
    this.commits = null;
    this.cc = null; // { on, by: "workspace" | "repo" }
    this.busy = null; // "push" | "create" while it works
    this.error = null;
    this.escAsked = false;
    this.mode = "write"; // the description: "write" (the box) or "preview" (Markdown)
    this.mdSeq = 0; // the preview's id changes with its text
    this.gen = null; // { cli } while Generate runs
    this.genJob = 0; // bumped by a new Generate, a stop and a close: a late answer is dropped
    this.genNote = null; // "Drafted with Claude" after it filled the fields
    this.undo = null; // { title, body } as they were before Generate filled them
    this.generated = null; // { title, body } as Generate wrote them: Undo shows while both still say that
    this.schemaPaths = new Set(); // codex's schema files not deleted yet (cleanup() on close)
    // The picker beside Generate.
    this.prSet = { agent: null, model: null, effort: null }; // "pr" in ~/.herdr/settings.jsonc as picked
    this.rules = null; // { global, ws, template }: the PR.md files and the repo's template (readRules)
    this.popOpen = false;
    this.popShut = 0; // when a press outside closed it: ▾'s click right after doesn't open it again
    this.popError = null; // a pick that couldn't be saved
    this.rulesSeen = stampsStart(shared(FLOAT_STAMPS)); // the editors' stamps seen (floatfacts stampsSeen)
    this.rulesOpen = false; // its editor is open over it (editRules), until its close stamp comes
    this.rulesOpening = false; // openFloating() is on its way: a second press waits
    this.rulesOwner = `pr-${Math.random().toString(36).slice(2, 10)}`; // this dialog's mark in its editors' stamps
    this.rulesNote = null; // the rules went to Files while this dialog keeps what was typed: said under the fields
    this.boxFocused = null; // the box of this dialog that has the keyboard, else null
    this.listed = {}; // program -> models it listed (knobs.js keptModels, listModels)
    this.looked = new Set(); // the programs asked for their models in this dialog
    this.codexModels = [];
    this.lastField = null; // the box that had the keyboard before the model box, to give it back
    this.modelFocused = false;
    this.modelIn = InputState.new({ placeholder: "Other model…" });
    this.modelIn.on("focus", (_e, cx) => { this.modelFocused = true; cx.notify(); });
    this.modelIn.on("blur", (_e, cx) => { this.modelFocused = false; cx.notify(); });
    this.modelIn.on("change", (_e, cx) => { this.popError = null; cx.notify(); });
    this.modelIn.on("submit", (_e, cx) => this.typedModel(cx));
    for (const box of [this.titleInput, this.bodyInput, this.baseInput]) {
      box.on("focus", () => { this.lastField = box; this.boxFocused = box; });
      box.on("blur", () => { if (this.boxFocused === box) this.boxFocused = null; });
    }
    this.at = { title: "", body: "", base: this.baseInput.value() };
    const changed = (_e, cx) => { this.unask(); this.error = null; this.rulesNote = null; cx.notify(); };
    this.titleInput.on("change", changed);
    this.bodyInput.on("change", (e, cx) => { this.mdSeq++; changed(e, cx); });
    this.baseInput.on("change", changed);
    this.titleInput.on("submit", (_e, cx) => { if (!this.popOpen) this.create(cx); });
    this.baseInput.on("submit", (_e, cx) => { if (!this.popOpen) this.create(cx); });
    // ⌘/Ctrl+Enter in the description creates it (a plain Enter is a line break there).
    this.bodyInput.on("submit", (e, cx) => { if (!e?.secondary) return; dropEnterBreak(this.bodyInput); if (!this.popOpen) this.create(cx); });
    // The root first (so Esc and ⌘Enter reach it), the title last: typing goes there from the start.
    this.handle.focus();
    this.titleInput.focus();
    cx.timer.after(400, () => this.titleInput.focus());
    if (checking()) { this.reading = false; return; }
    // Its own timer starts the reading, so it belongs to the dialog whoever opened it.
    cx.timer.after(1, (cx) => cx.spawn(async (cx) => this.read(cx)));
    // The installed agents and the settings file (Settings > Automations' Drafter, when Settings
    // hasn't shared it), for Generate's drafters and its "Drafting with …" line.
    cx.timer.after(1, (cx) => cx.spawn(async (cx) => {
      this.settingsText = await readTextFile(`${home()}/.herdr/settings.jsonc`).catch(() => null);
      this.prSet = parsePrSetting(this.settingsText);
      cx.notify();
      const all = await knownAgents().catch(() => null);
      if (Array.isArray(all) && all.length) { agentsSeen = all; cx.notify(); }
    }));
    // The PR rules and the template, for the picker and Generate's tooltip (read again at Generate);
    // Codex's own models and what each CLI listed before (no CLI runs until the picker asks).
    cx.timer.after(1, (cx) => cx.spawn(async (cx) => {
      this.rules = await this.readRules();
      cx.notify();
      this.codexModels = configModels(await readTextFile(`${home()}/.codex/config.toml`).catch(() => null));
      const io = { exec, readTextFile, writeTextFile, home };
      for (const cli of PR_DRAFTER_ORDER.filter((c) => KNOBS[c]?.list)) this.listed[cli] = (await keptModels(io, cli).catch(() => null))?.models ?? [];
      cx.notify();
    }));
    // The PR rules editor over this dialog (shared "workspaces.files.stamps", floatfacts stampsSeen: this
    // dialog's own editor, or any save of a PR.md it reads). A save: the rules again, so the picker's
    // "In use" and Generate's tooltip say so at once. Its close: the keyboard back to the field it was in
    // (Herdr gives it to this dialog's frame, where Esc would close it without asking), and again 150 ms
    // later in case Herdr moved it after, unless another editor was asked for meanwhile. Sent on to Files
    // (to: "files"): this dialog closes too, so Files is seen, only when nothing typed or picked would be
    // lost (prdrafter rulesToFiles); else it stays as it was and says where the file is. Every 100 ms (a
    // read of shared state; a file read only on a save), so an Esc right after the editor closed finds the field.
    cx.timer.every(100, (cx) => {
      const paths = [this.rules?.global?.path, this.rules?.ws?.path].filter(Boolean);
      const { seen, hits } = stampsSeen(shared(FLOAT_STAMPS), this.rulesSeen, { owner: this.rulesOwner, wants: (p) => paths.includes(p) });
      this.rulesSeen = seen;
      if (!hits.length) return;
      if (hits.some((h) => h.saved)) cx.spawn(async (cx) => { this.rules = await this.readRules(); cx.notify(); });
      const closed = hits.filter((h) => h.mine && h.event === "close").pop();
      if (closed) {
        this.rulesOpen = false;
        if (closed.to === "files" && rulesToFiles({ changed: this.changed(), busy: Boolean(this.busy), generating: Boolean(this.gen) }) === "close") { this.close(); return; }
        if (closed.to === "files") this.rulesNote = `${closed.path.replace(home(), "~")} is open in Files beside the terminal, under this dialog.`;
        this.takeKeyboard();
        cx.timer.after(150, () => { if (!this.rulesOpen && !this.rulesOpening) this.takeKeyboard(); });
      }
      cx.notify();
    });
  }

  // The branch's commits (for the title and description), the base's recent subjects and the
  // workspace's "conventionalCommits" (for the check). A field typed into meanwhile is kept.
  async read(cx) {
    const p = props() ?? {};
    const git = (args) => exec("git", [...READ, ...args], { cwd: p.root, on: p.on ?? null, timeout: 30000 }).catch(() => ({ code: 1, stdout: "" }));
    const range = p.baseRef ? [`${p.baseRef}..HEAD`] : ["-n", "1", "HEAD"];
    const [log, recent, ws] = await Promise.all([
      git(["log", "-n", "50", "--no-merges", "--format=%x1e%s%x1f%b", ...range]),
      p.baseRef ? git(["log", "-n", "20", "--format=%s", p.baseRef]) : Promise.resolve({ code: 1, stdout: "" }),
      PLAIN.test(String(p.workspace ?? "")) ? readTextFile(`${home()}/.herdr/workspaces/${p.workspace}/workspace.jsonc`).catch(() => null) : Promise.resolve(null),
    ]);
    const commits = log.code === 0 ? parseLog(log.stdout) : [];
    const setting = conventionalSetting(ws);
    const subjects = recent.code === 0 ? recent.stdout.split("\n") : [];
    const on = conventionalOn({ setting, subjects });
    // The repo's own types count too ("deps: …" where it writes that).
    this.cc = { on, by: setting === null ? "repo" : "workspace", types: typesIn(subjects) };
    this.decisionsOut = decisionsKeptOut(ws);
    this.commits = commits;
    // Specs passes its own title and body (startFields): they win over the commits'.
    const fill = startFields({ title: p.title, body: p.body }, prefill({ commits, branch: p.branch, conventional: on }),
      { on, ok: (title) => isConventionalTitle(title, this.cc.types) });
    if (!this.titleInput.value()) { this.titleInput.set_value(fill.title); this.at.title = fill.title; }
    if (!this.bodyInput.value()) { this.bodyInput.set_value(fill.body); this.at.body = fill.body; }
    this.reading = false;
    cx.notify();
  }

  // Something typed or picked that Create PR hasn't used.
  changed() {
    return this.titleInput.value() !== this.at.title || this.bodyInput.value() !== this.at.body || this.baseInput.value() !== this.at.base || this.draft;
  }

  unask() { this.escAsked = false; }

  // The keyboard to this dialog: the root (Esc, ⌘W and ⌘Enter reach it), then the field it was in
  // (the title when none), or the root alone in Preview, as setMode does.
  takeKeyboard() {
    this.handle.focus();
    if (this.mode !== "preview") (this.lastField ?? this.titleInput).focus();
  }

  // Esc and the × (via "esc" or "x"): at once when nothing typed would be lost, else the first asks
  // and the second closes. Nothing while it pushes or creates: it closes by itself when that's done.
  guardedClose(cx, via) {
    if (this.busy) return;
    if (this.changed() && !this.escAsked) { this.escAsked = via; cx.notify(); return; }
    this.close();
  }

  // Every way the dialog closes but a created pull request (Esc, ×, Cancel): Generate's answer, if
  // it comes, goes nowhere, and codex's schema file goes.
  close() {
    this.genJob++;
    this.cleanup();
    closeOverlay(props()?.overlay);
  }

  // codex's schema files still there (a close while codex works cancels the step that deletes them).
  // Also run from Changes' close(), so it goes however the dialog went.
  cleanup() {
    const all = [...this.schemaPaths].filter(schemaFileOk);
    this.schemaPaths.clear();
    return Promise.all(all.map((path) => exec("rm", ["-f", "--", path], { timeout: 5000 }).catch(() => {})));
  }

  // Undo shows while the title and description are still what Generate wrote: once either is edited,
  // Undo would drop that edit too, so it goes.
  canUndo() {
    const g = this.generated;
    return Boolean(this.undo && g && !this.gen) && this.titleInput.value() === g.title && this.bodyInput.value() === g.body;
  }

  // Write | Preview. The box isn't drawn in Preview, so the root takes the keyboard (Esc, ⌘W and
  // ⌘Enter still reach it); back in Write, the box has it again.
  setMode(mode, cx) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.unask();
    if (mode === "preview") this.handle.focus();
    else this.bodyInput.focus();
    cx.notify();
  }

  // The drafting CLIs Herdr knows to be installed (agy for Herdr's "antigravity"), null while unknown.
  installed() {
    const all = agentsSeen ?? shared("new-menu.agents")?.[""] ?? null;
    if (!Array.isArray(all) || !all.length) return null;
    return all.filter((a) => a?.installed && Array.isArray(a.run)).map((a) => (a.key === "antigravity" ? "agy" : a.key)).filter((k) => PR_DRAFTER_ORDER.includes(k));
  }

  // Who writes it and how: the picker's "pr", else Settings > Automations' Drafter, else Auto.
  generator() {
    return prGenerator(this.prSet, drafterSetting(shared("workspaces.settings"), this.settingsText));
  }

  // The CLIs Generate tries, in turn (prdrafter.js pickPrDrafters).
  drafters(g = this.generator()) {
    return pickPrDrafters(g.agent, this.installed() ?? []);
  }

  // The workspace's name as the sidebar shows it, else its id.
  wsName(id) {
    const d = (shared("workspaces.defs") ?? []).find((x) => x && x.id === id);
    return (typeof d?.name === "string" && d.name.trim()) || id;
  }

  // ~/.herdr/PR.md, the workspace's PR.md and the repo's pull request template (the first of
  // TEMPLATE_PATHS with something in it once its comments are out), all read only; the template on
  // the checkout's machine.
  async readRules() {
    const p = props() ?? {};
    const ws = PLAIN.test(String(p.workspace ?? "")) ? p.workspace : null;
    const read = (f, on = null) => readTextFile(f, on ? { on } : undefined).catch(() => null);
    const gPath = `${home()}/.herdr/PR.md`, wPath = ws ? `${home()}/.herdr/workspaces/${ws}/PR.md` : null;
    const [g, w] = await Promise.all([read(gPath), wPath ? read(wPath) : Promise.resolve(null)]);
    let template = null;
    if (p.root) {
      for (const rel of TEMPLATE_PATHS) {
        const t = await read(`${p.root}/${rel}`, p.on ?? null);
        if (t != null && hasRuleText(t)) { template = { path: rel, text: t, has: true }; break; }
      }
    }
    // has: whether it says anything once its comments are out, worked out here once, not per draw.
    return { global: { path: gPath, root: `${home()}/.herdr`, text: g, has: hasRuleText(g) },
      ws: ws ? { id: ws, name: this.wsName(ws), path: wPath, root: `${home()}/.herdr/workspaces/${ws}`, text: w, has: hasRuleText(w) } : null, template };
  }

  // Which of them Generate follows, in words ("" for none).
  rulesLine() {
    const r = this.rules;
    return r ? rulesSummary({ hasGlobal: r.global.has, hasWorkspace: Boolean(r.ws?.has), workspace: r.ws?.name, templatePath: r.template?.path }) : "";
  }

  // --- The picker beside Generate ---

  openPop(cx) {
    if (this.popOpen) { this.closePop(cx); return; }
    this.popOpen = true;
    this.popError = null; this.unask();
    const g = this.generator();
    if (g.agent !== "auto") this.lookModels(g.agent, cx);
    // The files may have changed since the dialog opened (a PR.md made from here, in a terminal).
    cx.spawn(async (cx) => { this.rules = await this.readRules(); cx.notify(); });
    cx.notify();
  }

  // Every way it closes: ▾ again, a press outside, Esc, a pick that leaves. The model box gives the
  // keyboard back to the box that had it (only while it still has it).
  closePop(cx) {
    if (!this.popOpen) return;
    this.popOpen = false;
    this.modelIn.set_value("");
    if (this.modelFocused) { this.modelFocused = false; (this.lastField ?? this.titleInput).focus(); }
    cx?.notify();
  }

  // A CLI's models: what it listed before at once, then asked of it again when that's older than a
  // day (knobs.js listModels, through the login shell, as Hand off does). Once per dialog.
  lookModels(cli, cx) {
    if (!KNOBS[cli]?.list || this.looked.has(cli)) return;
    this.looked.add(cli);
    const io = { exec, readTextFile, writeTextFile, home };
    cx.spawn(async (cx) => {
      this.listed[cli] = await listModels(io, cli).catch(() => this.listed[cli] ?? []);
      cx.notify();
    });
  }

  // The models to offer for a CLI: its own (claude's aliases), Codex's config, what it listed, and
  // the one picked.
  modelsFor(cli, current) {
    const k = KNOBS[cli];
    if (!k) return [];
    return [...new Set([...k.models, ...(cli === "codex" ? this.codexModels : []), ...(this.listed[cli] ?? []), ...(current ? [current] : [])])];
  }

  // A pick: shown at once, saved to "pr" in ~/.herdr/settings.jsonc. Picks close together are
  // written one after the other, the newest last, each only over the text it read (a few tries
  // when the file changed meanwhile). A file this can't change keeps the pick for this dialog only.
  pick(next, cx) {
    this.prSet = { agent: next.agent ?? null, model: next.model ?? null, effort: next.effort ?? null };
    this.popError = null;
    this.saveWanted = true;
    cx.notify();
    if (this.saving) return;
    this.saving = true;
    cx.spawn(async (cx) => {
      const file = `${home()}/.herdr/settings.jsonc`;
      try {
        while (this.saveWanted) {
          this.saveWanted = false;
          const want = { ...this.prSet };
          for (let i = 0; ; i++) {
            const old = await readTextFile(file).catch(() => null);
            const out = withPrSetting(old, want);
            if (out == null) {
              this.popError = parsePrSetting(old).error
                ? "~/.herdr/settings.jsonc isn't valid JSONC, so the pick holds for this dialog only. Fix the file to keep it."
                : "~/.herdr/settings.jsonc has a \"pr\" this can't change safely, so the pick holds for this dialog only. Change it in the file.";
              break;
            }
            if (out === old) break;
            try { await writeTextFile(file, out, old); this.settingsText = out; break; }
            catch (e) { if (i >= 2) { this.popError = `Couldn't save the pick: ${message(e)}`; break; } }
          }
        }
      } finally {
        this.saving = false;
        cx.notify();
      }
    });
  }

  pickAgent(agent, cx) {
    const g = this.generator();
    // Already the one shown, and not only because the Drafter says so: nothing to write.
    if (g.agent === agent && g.from !== "drafter") return;
    // Another agent's model or effort never carries over.
    this.pick({ agent, model: null, effort: null }, cx);
    this.modelIn.set_value("");
    if (agent !== "auto") this.lookModels(agent, cx);
  }

  pickModel(model, cx) {
    const g = this.generator();
    if (g.agent === "auto") return;
    this.pick({ agent: g.agent, model, effort: g.effort }, cx);
  }

  pickEffort(effort, cx) {
    const g = this.generator();
    if (g.agent === "auto") return;
    this.pick({ agent: g.agent, model: g.model, effort }, cx);
  }

  // What Enter in the model box picks: a listed model named exactly as typed, else the first listed
  // one with the typed text in its name (the box is also the long list's filter), else the text as
  // typed (the agents take names they don't list). Null when nothing's typed.
  typedPick(g = this.generator()) {
    const typed = this.modelIn.value().trim();
    if (!typed || g.agent === "auto") return null;
    const models = this.modelsFor(g.agent, g.model), low = typed.toLowerCase();
    return models.find((m) => m === typed) ?? models.find((m) => m.toLowerCase().includes(low)) ?? typed;
  }

  typedModel(cx) {
    const pick = this.typedPick();
    if (!pick) return;
    if (!okModel(pick)) { this.popError = `“${pick.slice(0, 40)}” isn't a model name: letters, digits and . _ : / @ + - only.`; cx.notify(); return; }
    this.pickModel(pick, cx);
    this.modelIn.set_value("");
  }

  // Edit (or Create) a PR.md: the picker closes and the file opens in Files' one-file editor stacked over
  // this dialog (floatfile.js); a new one is made from its starter comment, the cursor under it. This
  // dialog stays as typed; the editor's save and close reach it through its stamps (the timer in init).
  // One at a time: a press while one is on its way or open does nothing (prdrafter rulesPressOk; after
  // STAMP_KEEP an open one whose close stamp never came lets the press through).
  editRules(which, cx) {
    const r = which === "ws" ? this.rules?.ws : this.rules?.global;
    if (!r || !rulesPressOk({ busy: Boolean(this.busy), opening: this.rulesOpening, open: this.rulesOpen, openAt: this.rulesOpenAt, now: Date.now(), keep: STAMP_KEEP })) return;
    const spec = prRulesSpec(which, { home: home(), workspace: r.id ?? null, name: r.name ?? "" });
    if (!spec) return;
    this.closePop(cx);
    this.rulesNote = null;
    this.rulesOpening = true;
    cx.spawn(async (cx) => {
      try { this.rulesOpen = Boolean(await openFloating(spec.path, { kind: "dialog", starter: spec.starter, owner: this.rulesOwner })); this.rulesOpenAt = Date.now(); }
      finally { this.rulesOpening = false; cx.notify(); }
    });
  }

  // Generate: a press starts it, a press while it runs stops it (any late answer is dropped).
  generate(cx) {
    if (this.busy || this.reading) return;
    if (this.gen) { this.genJob++; this.gen = null; cx.notify(); return; }
    const job = ++this.genJob;
    const before = { note: this.genNote };
    const g = this.generator(); // a pick made while it runs counts from the next Generate
    this.gen = { cli: this.drafters(g)[0] };
    this.error = null; this.genNote = null; this.unask();
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const prompt = await this.prPrompt();
        if (job !== this.genJob) return;
        const errors = [];
        let pr = null, used = null;
        for (const cli of this.drafters(g)) {
          if (job !== this.genJob) return; // stopped: no next CLI
          this.gen = { cli };
          cx.notify(); // the busy line names the one asked now
          try { pr = await this.askDrafter(cli, prompt, g.agent === cli ? g : {}); used = cli; break; }
          catch (e) { errors.push({ cli, error: e }); }
        }
        if (job !== this.genJob) return;
        if (!pr) { this.error = allFailed(errors); this.genNote = before.note; return; }
        // What was there just now, typed meanwhile included, is what Undo puts back.
        this.undo = { title: this.titleInput.value(), body: this.bodyInput.value() };
        this.titleInput.set_value(pr.title);
        this.bodyInput.set_value(pr.body);
        this.generated = { title: this.titleInput.value(), body: this.bodyInput.value() };
        this.mdSeq++;
        this.genNote = `Drafted with ${used === g.agent ? generatorSummary(g) : PR_DRAFTER_NAMES[used] ?? used}`;
        this.error = null;
      } catch (e) {
        if (job === this.genJob) { this.error = message(e); this.genNote = before.note; }
      } finally {
        if (job === this.genJob) { this.gen = null; cx.notify(); }
      }
    });
  }

  // Undo: the title and description as they were before Generate filled them.
  undoGenerate(cx) {
    if (!this.canUndo() || this.busy) return;
    this.titleInput.set_value(this.undo.title);
    this.bodyInput.set_value(this.undo.body);
    this.mdSeq++;
    this.undo = null; this.generated = null; this.genNote = null; this.error = null;
    cx.notify();
  }

  // What the drafter is told: the commits (as read, or again when the base was changed), git diff
  // --stat and the diff, all read only, on the checkout's machine.
  async prPrompt() {
    const p = props() ?? {};
    const git = (args, timeout = 30000) => exec("git", [...READ, ...args], { cwd: p.root, on: p.on ?? null, timeout }).catch((e) => ({ code: 1, stdout: "", stderr: message(e) }));
    const base = this.baseInput.value().trim() || p.base || "";
    let ref = p.baseRef || null;
    if (base && base !== p.base) {
      if (!okBranch(base)) throw new Error(`“${base}” isn't a branch name.`);
      ref = null;
      for (const r of [`origin/${base}`, base]) {
        const v = await git(["rev-parse", "--verify", "--quiet", `${r}^{commit}`]);
        if (v.code === 0) { ref = r; break; }
      }
      if (!ref) throw new Error(`There's no branch “${base}” to compare with, here or on origin.`);
    }
    if (!ref) throw new Error("There's no base branch to compare with.");
    const range = `${ref}..HEAD`;
    const [log, stat, diff, rules] = await Promise.all([
      ref === p.baseRef && this.commits ? Promise.resolve(null) : git(["log", "-n", "50", "--no-merges", "--format=%x1e%s%x1f%b", range]),
      git(["diff", "--no-color", "--stat", range]),
      git(diffArgs(ref), 60000),
      this.readRules(), // as they are now: a PR.md may have been edited since the dialog opened
    ]);
    this.rules = rules;
    const commits = log === null ? this.commits : log.code === 0 ? parseLog(log.stdout) : [];
    if (!commits.length && stat.code === 0 && !stat.stdout.trim()) throw new Error(`This branch has nothing that isn't in ${base || ref} yet.`);
    return buildPrPrompt({ branch: p.branch, base, conventional: Boolean(this.cc?.on), types: this.cc?.types ?? [], commits,
      stat: stat.code === 0 ? stat.stdout : "", diff: diff.code === 0 ? diff.stdout : "", budget: promptBudget(window()?.platform),
      globalRules: rules.global.text ?? "", workspaceRules: rules.ws?.text ?? "", workspace: rules.ws?.id ?? "", repoTemplate: rules.template?.text ?? "", templatePath: rules.template?.path ?? "", decisionsOut: Boolean(this.decisionsOut) });
  }

  // One CLI's answer, run on this computer (never `on`), in /tmp as Automations' drafter runs. Its
  // program as Herdr knows it, else where your shell finds it. codex reads the answer's shape from a
  // file of its own in the temp folder, deleted after. knobs: { model, effort } picked for this CLI.
  async askDrafter(cli, prompt, knobs = {}) {
    const known = (agentsSeen ?? []).find((a) => a.key === cli);
    const prog = Array.isArray(known?.run) ? String(known.run[0] ?? "") : "";
    const bin = prog.split("/").pop() === cli && prog.includes("/") ? prog : await programBin(cli);
    let schemaPath = "";
    try {
      if (cli === "codex") {
        const w = await exec("sh", ["-c", SCHEMA_FILE_SH, "sh", JSON.stringify(PR_SCHEMA)], { timeout: 10000 }).catch((e) => ({ code: 1, stdout: "", stderr: message(e) }));
        const path = String(w.stdout ?? "").trim();
        if (w.code !== 0 || !schemaFileOk(path)) throw new Error(`couldn't write the answer's shape for codex (${String(w.stderr ?? "").trim()})`);
        schemaPath = path;
        this.schemaPaths.add(path);
      }
      const c = buildPrDraftCommand(cli, { prompt, schemaPath, bin, model: knobs.model ?? null, effort: knobs.effort ?? null });
      const r = await exec(c.bin, c.args, { cwd: "/tmp", timeout: PR_DRAFT_TIMEOUT })
        .catch((e) => (/no such file|not found|os error 2/i.test(message(e)) ? { code: 127, stdout: "", stderr: `${cli} isn't installed where Herdr or your shell can find it` } : Promise.reject(e)));
      return parsePrDraftOutput(cli, r);
    } finally {
      if (schemaFileOk(schemaPath)) { this.schemaPaths.delete(schemaPath); exec("rm", ["-f", "--", schemaPath], { timeout: 10000 }).catch(() => {}); }
    }
  }

  // Create PR: push the branch to origin, then gh pr create. Every value goes to git and gh as an
  // argument of its own (no shell), the description in its flag.
  create(cx) {
    if (this.busy || this.reading) return;
    // Enter or ⌘Enter while Generate works: say why nothing happens.
    if (this.gen) { this.error = "Wait for Generate to finish, or press it again to stop it."; cx.notify(); return; }
    const p = props() ?? {};
    const title = this.titleInput.value().trim(), body = this.bodyInput.value(), base = this.baseInput.value().trim(), branch = p.branch;
    this.escAsked = false;
    if (!title) { this.error = "A pull request needs a title."; cx.notify(); return; }
    if (!okBranch(base)) { this.error = base ? `“${base}” isn't a branch name.` : "Say which branch it merges into."; cx.notify(); return; }
    if (base === branch) { this.error = "The base has to be another branch than this one."; cx.notify(); return; }
    const push = pushArgs(branch), args = createArgs({ base, branch, title, body, draft: this.draft });
    if (!push || !args) { this.error = `“${branch}” can't be pushed from here.`; cx.notify(); return; }
    this.busy = "push"; this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      const where = { cwd: p.root, on: p.on ?? null };
      try {
        const r = await exec("git", push, { ...where, timeout: PUSH_TIMEOUT }).catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
        if (r.code !== 0) { this.error = prError("push", `${r.stderr}\n${r.stdout}`, { branch, base }).text; return; }
        this.busy = "create";
        cx.notify();
        const g = await exec("gh", args, { ...where, timeout: CREATE_TIMEOUT }).catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
        let made = g.code === 0 ? parsePrUrl(g.stdout) : null, existed = false;
        if (!made) {
          const why = prError("create", `${g.stderr}\n${g.stdout}`, { branch, base });
          if (!why.exists) { this.error = g.code === 0 ? "gh said it opened it, but gave no address. Look on GitHub." : why.text; return; }
          made = parsePrUrl(why.exists);
          existed = true;
        }
        await this.markCard(p.workspace, branch, made.url, p.root, p.on ?? null);
        setShared("workspaces.pr.opened", { at: Date.now(), root: p.root, on: p.on ?? null, branch, url: made.url });
        notify(prToast({ ...made, title, existed }));
        this.busy = null;
        closeOverlay(p.overlay);
      } finally {
        this.busy = null;
        cx.notify();
      }
    });
  }

  // The workspace's card for this checkout gets `pr: <url>` when it names none, so prs.js follows it at
  // once: its `branch:` is the branch and its `worktree:` is this checkout (what a card's Worktree
  // sets), real paths compared, so a card of another repo's branch of the same name is never touched
  // (prs.js finds those by their branch in their own repo). Written only over the text read.
  async markCard(ws, branch, url, root, on) {
    if (!PLAIN.test(String(ws ?? "")) || on) return; // a checkout on another machine has no card here
    const dir = `${home()}/.herdr/workspaces/${ws}/tasks`;
    let names = [];
    try { names = (await fs.readdir(dir)).filter((n) => n.endsWith(".md") && !n.startsWith(".")); } catch { return; }
    const cards = [];
    for (const name of names) {
      const file = `${dir}/${name}`;
      const text = await readTextFile(file).catch(() => null);
      const f = text === null ? null : cardFields(text);
      if (f && !f.pr && f.branch === branch && f.worktree) cards.push({ file, tree: expandHome(f.worktree, home()) });
    }
    if (!cards.length) return;
    // Real paths (macOS's /tmp is /private/tmp; a worktree may be reached through a link).
    const paths = [root, ...cards.map((c) => c.tree)];
    const r = await exec("sh", ["-c", 'for p; do (cd "$p" 2>/dev/null && pwd -P) || echo; done', "sh", ...paths]).catch(() => ({ stdout: "" }));
    const out = String(r.stdout ?? "").split("\n");
    const real = {};
    paths.forEach((p, i) => { if (out[i]) real[p] = out[i]; });
    const trees = [root, real[root]].filter(Boolean);
    for (const c of cards) {
      const old = await readTextFile(c.file).catch(() => null);
      const text = old === null ? null : withPr(old, { branch, url, trees, home: home(), real });
      if (text === null) continue;
      try { await writeTextFile(c.file, text, old); } catch {} // changed meanwhile: prs.js finds it by its branch
    }
  }

  closeX(t, id, action) {
    return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
      .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Close")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => action(cx))
      .child(svg("mods/workspace-chrome/x.svg").size(14));
  }

  render(_cx) {
    const t = theme(), p = props() ?? {};
    const mac = window()?.platform === "macos";
    const section = (text) => div().flex_none().pt(14).pb(6).text_size(11.5).text_color(t.dim).child(text);
    const box = (el) => el.rounded(9).border_1().border_color(t.input).bg(t.background).text_color(t.foreground);
    const busy = Boolean(this.busy);
    // Every label the button can show, laid out unseen inside it: it keeps the widest one's width.
    const labels = ["Create PR", "Pushing…", "Creating PR…"];
    const label = this.busy === "push" ? "Pushing…" : this.busy === "create" ? "Creating PR…" : "Create PR";
    const button = (id, text, primary, on, action, widths = []) => h_flex().id(id).h(32).px(14).flex_none().items_center().justify_center().rounded(8).border_1()
      .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
      .text_size(12.5).font_medium().when(!on, (el) => el.opacity(0.5)).when(on, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)))
      .on_click((_e, cx) => { if (on) action(cx); })
      .child(v_flex().items_center().child(div().child(text))
        .children(widths.filter((w) => w !== text).map((w) => div().h(0).overflow_hidden().invisible().child(w))));
    const title = this.titleInput.value();
    const hint = this.cc?.on && title.trim() && !isConventionalTitle(title, this.cc.types);
    // git log reads 50 at most: the count Changes or Worktrees gave wins when it's more.
    const n = Math.max(this.commits?.length ?? 0, Number(p.ahead) || 0);
    const about = `Pushes ${n ? plural(n, "commit") : "the commits"} of ${p.branch} to origin, then opens the pull request on GitHub.`
      + (Number(p.dirty) > 0 ? ` ${plural(Number(p.dirty), "uncommitted file")} stay${Number(p.dirty) === 1 ? "s" : ""} here.` : "");
    const keyHint = `${mac ? "⌘" : "Ctrl+"}Enter creates it`;
    // Esc, and Cmd/Ctrl+W, reach a dialog as Herdr's actions, never as keys: claimed here.
    // The picker beside Generate, when it's open, closes first.
    const onClose = (_e, cx) => { cx.stop_propagation(); if (this.popOpen) { this.closePop(cx); return; } this.guardedClose(cx, "esc"); };
    return v_flex().id("pr-dialog").track_focus(this.handle).size_full().min_h(0).p(18).bg(t.popover).text_size(13).text_color(t.foreground)
      .on_action("overlay.close", onClose).on_action("tab.close", onClose).on_action("pane.close", onClose)
      .on_mouse_down("left", (_e, cx) => {
        if (this.escAsked) { this.unask(); cx.notify(); }
        // A press on the background with no box holding the keyboard: the root takes it, so Esc and
        // ⌘W reach its claims. 30 ms after the press, so a box pressed has had its focus event first
        // (the boxes' focus and blur events are the only way to know one has the keyboard).
        cx.timer.after(30, () => { if (!this.boxFocused && !this.modelFocused && !this.handle.is_focused()) this.handle.focus(); });
      })
      .on_key_down((e, cx) => {
        // (Esc never arrives here: Herdr sends it as overlay.close, claimed above.) Any other key takes
        // the ask back.
        if (this.escAsked) { this.unask(); cx.notify(); }
        if (e.key === "enter" && !e.is_held && (e.modifiers?.platform || e.modifiers?.control)) { if (!this.popOpen) this.create(cx); cx.stop_propagation(); }
      })
      .child(h_flex().gap(10).items_center()
        .child(div().flex_none().text_size(15).font_semibold().child("Open a pull request"))
        .child(div().id("pr-where").flex_1().min_w(0).truncate().text_size(12).text_color(t.dim)
          .tooltip(`${p.repo ? `${p.repo}: ` : ""}${p.branch} into ${this.baseInput.value() || "…"}`)
          .child(`${p.repo ? `${p.repo} · ` : ""}${p.branch} → ${this.baseInput.value() || "…"}`))
        .child(this.closeX(t, "pr-close", (cx) => this.guardedClose(cx, "x"))))
      .child(section("Title"))
      .child(box(Input.new(this.titleInput).h(36).px(10).text_size(13)))
      .when(Boolean(hint), (el) => el.child(div().pt(6).text_size(11.5).text_color(t.working)
        .child(`${this.cc.by === "workspace" ? "This workspace asks for" : "This repo's commits follow"} Conventional Commits: start the title with a type, like “feat: …” or “fix(api): …”.`)))
      .child(this.descriptionRow(t))
      .child(div().flex_1().min_h(90).child(this.mode === "preview" ? markdownPreview({ t, id: `pr-md-${this.mdSeq}`, scrollId: "pr-preview", text: this.bodyInput.value(), box }) : box(Textarea.new(this.bodyInput).size_full().p(8).text_size(12.5))))
      .child(h_flex().pt(14).gap(18).items_end()
        .child(v_flex().w(220).flex_none()
          .child(div().pb(6).text_size(11.5).text_color(t.dim).child("Base branch"))
          .child(box(Input.new(this.baseInput).h(32).px(10).text_size(12.5))))
        // An on/off, so a tick box (as Start with… and Worktrees draw one), not a chip.
        .child(h_flex().id("pr-draft").h(32).gap(8).items_center().cursor_pointer().text_size(12.5)
          .on_click((_e, cx) => { if (!busy) { this.draft = !this.draft; this.unask(); cx.notify(); } })
          .child(h_flex().size(15).flex_none().rounded(4).border_1().items_center().justify_center()
            .border_color(this.draft ? t.accent : t.input).when(this.draft, (el) => el.bg(t.accent).text_color(t.accent_foreground)
              .child(svg("mods/workspace-chrome/check.svg").size(11))))
          .child("Open as a draft")))
      .child(div().pt(12).text_size(11.5).text_color(t.dim).child(this.reading ? "Reading the branch's commits…" : about))
      .when(Boolean(this.error || this.escAsked), (el) => el.child(div().pt(8).text_size(11.5).text_color(this.escAsked ? t.working : t.blocked).child(this.escAsked ? ASK_AGAIN[this.escAsked] : this.error)))
      .when(Boolean(this.rulesNote) && !this.error && !this.escAsked, (el) => el.child(div().pt(8).text_size(11.5).text_color(t.muted).child(this.rulesNote)))
      .child(h_flex().pt(14).gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(keyHint))
        .child(button("pr-cancel", "Cancel", false, !busy, () => this.close()))
        .child(button("pr-create", label, true, !busy && !this.reading && !this.gen, (cx) => this.create(cx), labels)));
  }

  // The Description row: its label, then what Generate is doing or did (with Undo), Generate | ▾
  // (Files' Open in ▾: one frame, the ▾ half opens the picker), and Write | Preview (Files' Source |
  // Preview).
  descriptionRow(t) {
    const gen = Boolean(this.gen), off = Boolean(this.busy) || this.reading;
    const g = this.generator();
    const first = this.gen?.cli ?? this.drafters(g)[0];
    const name = g.agent !== "auto" ? generatorSummary(g) : PR_DRAFTER_NAMES[first] ?? first;
    const note = gen ? `Drafting with ${this.gen.cli === g.agent ? generatorSummary(g) : PR_DRAFTER_NAMES[first] ?? first}…` : this.genNote;
    const rules = this.rulesLine();
    // Generate keeps the width of "Generating…", so nothing beside it moves.
    const genLabel = gen ? "Generating…" : "Generate";
    const moreOff = off || gen;
    const half = (el) => el.h(26).flex().items_center();
    const trigger = h_flex().flex_none().rounded(7).overflow_hidden().border_1().border_color(this.popOpen ? t.accent : t.input).bg(t.raised).text_size(12)
      .child(half(h_flex().id("pr-generate").px(10).justify_center()).text_color(gen ? t.muted : t.foreground)
        .when(off, (el) => el.opacity(0.5)).when(!off, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)))
        .when(!this.popOpen, (el) => el.tooltip(gen ? "Stop drafting" : `${name} writes the title and description from the branch's commits and changes${rules ? `, following ${rules}` : ""}`))
        .on_click((_e, cx) => { if (!off) this.generate(cx); })
        .child(v_flex().items_center().child(div().child(genLabel))
          .child(div().h(0).overflow_hidden().invisible().child(gen ? "Generate" : "Generating…"))))
      .child(half(div().id("pr-gen-more").w(22).justify_center().border_l(1).border_color(t.input)).text_color(t.muted)
        .when(moreOff, (el) => el.opacity(0.5)).when(!moreOff, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)))
        .when(this.popOpen, (el) => el.bg(t.hover).text_color(t.foreground))
        .when(!this.popOpen, (el) => el.tooltip(`PR generator: ${generatorSummary(g)} · Edit PR rules…`))
        // A press on ▾ while the picker is open is a press outside it, which closed it in the same
        // press: the click that follows mustn't open it again.
        .on_mouse_down("left", () => { this.popSkip = this.popShut > 0 && Date.now() - this.popShut >= 0 && Date.now() - this.popShut < 300; })
        .on_click((_e, cx) => { if (this.popSkip) { this.popSkip = false; return; } if (!moreOff) this.openPop(cx); })
        .child(svg("mods/workspace-chrome/chevron-down.svg").size(12)));
    return h_flex().flex_none().pt(14).pb(6).gap(8).items_center()
      .child(div().flex_none().text_size(11.5).text_color(t.dim).child("Description"))
      .child(div().flex_1().min_w(0).truncate().text_right().text_size(11.5).text_color(t.dim).child(note ?? ""))
      .when(this.canUndo(), (el) => el.child(div().id("pr-undo").h(28).px(6).flex_none().flex().items_center().rounded(6).cursor_pointer()
        .text_size(12).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Put back the title and description from before")
        .on_click((_e, cx) => this.undoGenerate(cx)).child("Undo")))
      .child(Popup.new("pr-gen-popup", trigger).anchor("top_right").when(this.popOpen && !moreOff, (el) => el.content(this.genPicker(t, g))))
      .child(writePreviewToggle({ t, idPrefix: "pr", mode: this.mode, onChange: (mode, cx) => this.setMode(mode, cx),
        tips: { write: "Edit the description", preview: "The description as Markdown, as GitHub shows it" } }));
  }

  // The picker: Agent, then Model and Effort for a named one, then the PR rules. Each pick is saved at
  // once (pick()); the rows for a PR.md open its editor over the dialog (editRules()).
  genPicker(t, g) {
    const section = (text) => div().flex_none().pt(10).pb(5).text_size(11.5).text_color(t.dim).child(text);
    const chip = (id, label, on, action, tip = null) => div().id(id).h(26).px(10).flex_none().flex().items_center().rounded(13).border_1()
      .border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background).text_size(12)
      .text_color(on ? t.foreground : t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_click((_e, cx) => action(cx)).child(label);
    const have = this.installed();
    // The installed ones (all four while that isn't known yet), and the one picked even when it isn't.
    const agents = PR_DRAFTER_ORDER.filter((k) => !have || have.includes(k) || k === g.agent);
    const named = g.agent !== "auto";
    const models = named ? this.modelsFor(g.agent, g.model) : [];
    const typed = this.modelIn.value();
    const { shown, more } = shownModels(models, typed, g.model, MODEL_CHIPS);
    const levels = named ? KNOBS[g.agent]?.effort?.levels ?? [] : [];
    const who = PR_DRAFTER_NAMES[g.agent] ?? g.agent;
    const r = this.rules;
    const rulesRow = (which, f, label) => {
      const exists = f.text != null, has = exists && f.has;
      return h_flex().id(`pr-rules-${which}`).h(28).flex_none().px(8).gap(8).items_center().rounded(6).cursor_pointer().text_size(12.5)
        .hover((s) => s.bg(t.hover))
        .tooltip(tilde(f.path))
        .on_click((_e, cx) => this.editRules(which, cx))
        .child(svg("mods/workspace-chrome/file-text.svg").size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().child(`${exists ? "Edit" : "Create"} ${label} PR rules`))
        .child(div().flex_none().text_size(11).text_color(has ? t.foreground : t.dim).child(has ? "In use" : exists ? "Empty" : "None yet"));
    };
    return v_flex().id("pr-gen-picker").w(360).mt(4).p(12).pt(4).rounded(8).shadow_md().border_1().border_color(t.border).bg(t.popover).text_size(12.5).text_color(t.foreground)
      .on_mouse_down_out((_e, cx) => { this.closePop(cx); this.popShut = Date.now(); })
      .on_scroll_wheel((_e, cx) => cx.stop_propagation())
      .child(section("Agent"))
      .child(h_flex().flex_none().gap(6).flex_wrap()
        .child(chip("pr-agent-auto", "Auto", !named, (cx) => this.pickAgent("auto", cx), "Tries the installed agents in turn, each with its own default model"))
        .children(agents.map((k) => chip(`pr-agent-${k}`, PR_DRAFTER_NAMES[k], g.agent === k, (cx) => this.pickAgent(k, cx)))))
      .when(g.from === "drafter", (el) => el.child(div().pt(6).text_size(11).text_color(t.dim).child("Settings > Automations' Drafter, until you pick here.")))
      .when(named, (el) => el
        .child(section("Model"))
        .child(h_flex().flex_none().gap(6).flex_wrap().items_center()
          .child(chip("pr-model-default", g.agent === "codex" && this.codexModels[0] ? `Default (${this.codexModels[0]})` : g.agent === "claude" ? `Default (${PR_DRAFT_MODEL})` : "Default",
            !g.model, (cx) => this.pickModel(null, cx)))
          .children(shown.map((m) => chip(`pr-model-${m}`, m, g.model === m, (cx) => { this.modelIn.set_value(""); this.pickModel(m, cx); })))
          .child(div().w(models.length > MODEL_CHIPS ? 200 : 130).child(Input.new(this.modelIn).h(26).px(8).rounded(13).border_1()
            .border_color(this.modelFocused ? t.accent : t.input).bg(t.background).text_size(11.5).text_color(t.foreground))))
        .when(more > 0 || Boolean(typed.trim()), (el) => el.child(div().pt(5).text_size(11).text_color(t.dim).truncate()
          .child(typed.trim() ? `Enter picks “${this.typedPick(g) ?? typed.trim()}”${more ? `; ${more} more match` : ""}` : `${more} more from ${who}: type part of a name`)))
        .when(levels.length > 0, (el) => el
          .child(section("Effort"))
          .child(h_flex().flex_none().gap(6).flex_wrap()
            .child(chip("pr-effort-default", "Default", !g.effort, (cx) => this.pickEffort(null, cx)))
            .children(levels.map((l) => chip(`pr-effort-${l}`, l, g.effort === l, (cx) => this.pickEffort(l, cx)))))))
      .when(!named, (el) => el.child(div().pt(6).text_size(11).text_color(t.dim).child("Each agent uses its own default model and effort.")))
      .when(Boolean(this.popError), (el) => el.child(div().pt(8).text_size(11.5).text_color(t.blocked).child(this.popError)))
      .child(div().h(1).flex_none().mt(12).mb(6).bg(t.border))
      .when(!r, (el) => el.child(div().px(8).py(6).text_size(12).text_color(t.dim).child("Looking for PR rules…")))
      .when(Boolean(r?.ws), (el) => el.child(rulesRow("ws", r.ws, r.ws.name)))
      .when(Boolean(r), (el) => el.child(rulesRow("global", r.global, "global")))
      .when(Boolean(r?.template), (el) => el.child(div().px(8).pt(4).text_size(11.5).text_color(t.dim).truncate().child(`Also follows ${r.template.path}`)));
  }
}
