// Merging a pull request from a phone, without Herdr's window: what the worker does of it. The job is prmergejob.js.
//
//   pr_merge { ws, repo, number, act, text, sig }   text: actsigned.js `merge`, over what pr_look showed
//     { is: "in", result: "merged", already?, into?, cards, held? } | { is: "in", result: "queued", auto? } | { is: "no", why, … } | running | unsure
//
// What was signed has to be what GitHub says at that moment (prs.js look()), and the job names that very commit to GitHub. After a merge the cards
// that name it go on, by the rule the window has (prmergedfacts.js), in every workspace that's on for phones: cardowed.js. One that's in a queue, or of which
// nobody could tell how it ended, is waited for: the next reading that finds it merged (prs.js saw()) does the same, and its press says so from then on.

import fs from "node:fs";
import { boardOf, expandPath, folderPath, field, split } from "../boardplan.js";
import { prRef } from "../mergefacts.js";
import { cardAfterMerge, foldersOf, holdAt, holdOf } from "../prmergedfacts.js";
import { prUnits, sliceRows } from "../slicetable.js";
import { LOOK_QUERY } from "../prreadfacts.js";
import { GIT_SH } from "../syncfacts.js";
import { MERGE, elsewhere, factsOf } from "./prmergejob.js";
import { readJson, writeJson } from "./longjob.js";
import { itemOf } from "./prs.js";
import { gh, read, toolEnv } from "./tools.js";

const WHAT = "pr-merge";
const JUST = 900000; // ms: an end that's older is no news at a start
const no = (why, more) => ({ is: "no", why, ...more });
const textOf = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
const real = (f) => { try { return fs.realpathSync.native(f); } catch { return f; } };

export class PrMerge {
  constructor({ reads, does, longs, remotes, pulls, cardOwed, home, dir, log = () => {} }) {
    Object.assign(this, { reads, does, longs, remotes, pulls, cardOwed, home, dir, log, waits: new Map() });
    const cards = (this.cards = (x) => this.cardOwed.settle(null, { ws: x.ws, dir: longs.at(x) }, this.how()));
    pulls.saw = (repo, open, over) => { for (const [item, x] of this.waits) if (open ? itemOf(repo, x.by.number) === item && !open.includes(x.by.number) : itemOf(repo, over) === item) this.follow(item, x).catch((e) => log("a merge that's waited for:", String(e?.message ?? e))); };
    longs.kind(WHAT, {
      ...MERGE,
      tells: async (e, x) => { if (e.result !== "merged") return {}; const n = await cards(x); return { cards: n?.cards ?? [], ...(n?.held && { held: n.held }) }; },
      nows: async (e, x) => (e.why === "changed" && x.by?.repo ? { now: await this.shown(x) } : {}),
      ended: async (e, { ws, entry: x }) => {
        if (e.result === "merged") await cards(x);
        if (!x.by?.repo) return;
        if (e.result === "queued" || e.is === "unsure") this.waits.set(x.by.keys[0].slice(3), x);
        if (Date.now() - x.at < JUST) this.pulls.changed(ws, await this.remotes.find(ws, x.by.repo), x.by.number);
      },
    });
    reads.gate.add("pr_merge", "one", (phone, a, _line, [def]) => (def.error ? reads.files.broken(def) : this.merge(phone, def.id, a)), null, false, null, true);
  }
  // What pr_look says of it now, or null when that can't be said.
  async shown({ ws, phone, by }) { try { const l = await this.pulls.look({ id: phone }, ws, { repo: by.repo, number: by.number }); return l.trouble ? null : l; } catch { return null; } }

  async merge(phone, ws, { repo: key, number, act, text, sig }) {
    return this.does.once({ phone, ws, what: WHAT, act, asked: [key, number, text ?? null, sig ?? null] }, async (run) => {
      const repo = await this.remotes.find(ws, key), { p, why } = this.does.signed(run, { text, sig }, "merge"), item = itemOf(repo, number), keys = MERGE.keys({ item });
      if (!p) return no(why);
      if (p.item !== item) return no("text");
      const busy = this.longs.busy(keys[0], phone.id);
      if (busy) return no("running", { now: busy });
      const here = await this.here(key), ref = { key: item, host: repo.host, repo: repo.repo, number };
      const now = await this.pulls.look(phone, ws, { repo: key, number, method: p.method });
      if (now.trouble) return no(now.trouble.why, { ...now.trouble });
      if (now.seen !== p.seen || now.head !== p.head || now.into !== p.into || !now.can || !now.methods.includes(p.method)) return no("changed", { now });
      return this.longs.go(run, {
        ws, keys, job: { ref, head: p.head, base: p.into, method: p.method, rows: this.rows(item, now.branch), ...here },
        look: { what: WHAT, on: `${repo.name} #${number} · ${now.branch}`.slice(0, 120), how: now.queue ? "queue" : p.method }, by: { repo: key, number, head: p.head, into: p.into },
      });
    });
  }
  // One that's waited for isn't open any more. Merged with another commit isn't this press's doing, but its cards go on all the same.
  async follow(item, x) {
    if (x.follows) return;
    x.follows = true;
    try {
      const repo = await this.remotes.find(x.ws, x.by.repo), { number } = x.by, r = await this.pulls.ask(repo, number, LOOK_QUERY), end = readJson(`${this.longs.at(x)}/end.json`);
      if (!r.node || r.node.state === "OPEN") return;
      if (r.node.state === "MERGED" && end) {
        const { headRefOid: head, headRefName: branch, isCrossRepository: fork } = r.node, ref = { key: item, host: repo.host, repo: repo.repo, number }, env = toolEnv(this.home, this.dir);
        const facts = await factsOf({ ref, head, branch, fork, rows: this.rows(item, branch), ...(await this.here(x.by.repo)) }, (args) => gh(args, { home: this.home, dir: this.dir }), (cwd, args) => read("/bin/sh", ["-c", GIT_SH, "git", ...args], { env, cwd }));
        const { stands: _was, auto: _auto, ...rest } = end, into = x.by.into && elsewhere(r.node, x.by.into);
        writeJson(`${this.longs.at(x)}/end.json`, { ...(head === x.by.head ? { ...rest, is: "in", result: "merged", ...(into && { into }) } : end), card: "owed", facts });
        await this.cards(x);
        this.reads.gate.nudge("code", x.ws);
      }
      this.waits.delete(item);
    } finally { x.follows = false; }
  }
  // The repo's folders in every workspace that's on: { clones, of: checkout -> clone }.
  async here(key) {
    const clones = new Set(), of = {};
    for (const { id, error } of this.reads.gate.look().on) if (!error) {
      const it = (await this.remotes.of(id)).repos.find((r) => r.key === key), heads = it?.places.filter((p) => p.kind !== "tree") ?? [];
      for (const h of heads) { const at = real(h.at); clones.add(at); of[at] = at; for (const t of it.places) if (t.of === h.key) of[real(t.at)] = at; }
    }
    return { clones: [...clones], of };
  }
  // Whether a card with rows may be about it: only then its branch's other pull requests and later commits are asked for.
  rows(item, branch) {
    const now = this.reads.gate.look();
    return now.on.some((d) => !d.error && this.reads.cards.of(d, now).some(({ card }) => card.rows?.length && prUnits({ file: "", pr: card.pr, branch: card.branch, folder: card.folder, rows: card.rows }).some((u) => prRef(u.pr)?.key === item || /^#?\d+$/.test(u.pr ?? "") || u.branch === branch)));
  }

  // --- its cards ---

  how() {
    return {
      all: true, change: (text, def, _name, end) => this.after(text, this.reads.homes.asWindow(def), end.facts),
      says: (text, name) => { const { head } = split(text), status = String(field(head, "status") ?? "").toLowerCase(); return this.last === status ? { id: field(head, "id") || name, title: field(head, "title") || name, to: status } : null; },
    };
  }
  after(text, def, { key, branch, fork, merged, onBranch, local, of }) {
    const { head } = split(text), f = (k) => field(head, k), rows = sliceRows(text), board = boardOf(def), held = [], home = f("folder") || def.root || "";
    this.last = board.columns.at(-1);
    let its = false, out = text;
    for (const u of prUnits({ file: "", pr: f("pr"), branch: f("branch"), folder: home, rows: rows?.length ? rows : null })) {
      const at = foldersOf({ repo: u.repo, worktree: f("worktree"), folder: f("folder") }, def, { path: (p) => folderPath(def, p, this.home), expand: (p) => expandPath(p, this.home) }) ?? [];
      const clone = of[real(at.length > 1 && !fs.existsSync(at[0]) ? at[1] : at[0] ?? "")] ?? null, link = prRef(u.pr), onIt = Boolean(clone) && !fork && u.branch === branch;
      // By its link, by its number in that repo, or by its branch there: a plain card only while it names no pull request, a table's rows are looked at one by one.
      if (!(link ? link.key === key : u.pr ? Boolean(clone) && Number(String(u.pr).replace("#", "")) === merged.number : onIt) && !(rows?.length && onIt)) continue;
      its = true;
      const r = cardAfterMerge(out, { unit: { repo: u.repo, branch, pr: merged.url, home }, merged, facts: { onBranch, local: local[clone] ?? {} }, board, hold: rows?.length ? this.hold(def, f("spec")) : null });
      out = r.text;
      held.push(...r.held.map((h) => ({ slice: h.slice, why: h.why })));
    }
    return its ? { text: out, ...(held.length && { held }) } : null;
  }
  hold(def, spec) {
    const at = holdAt({ spec, def, wsPath: def.dir, home: this.home, cfg: textOf(`${def.dir}/workspace.jsonc`), settings: textOf(`${this.home}/.herdr/settings.jsonc`) });
    return at.file ? holdOf(textOf(at.file)) : at;
  }
}
