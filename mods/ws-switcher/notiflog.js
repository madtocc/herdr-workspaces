// The bell's log, kept by the switcher's sidebar copy: ~/.herdr/notifications.json (what was read or
// dismissed, and the events only a toast said; notif.js has the rules), mirrored in shared
// "workspaces.notifications.store", and the bell's count in "workspaces.notifications.badge".
//
// It takes:
//   workspaces.notifications.act   [{ id, action, item?, items?, target?, group?, at }]: the list
//                                  (ws-notifications) asks: open (go there; an update is read),
//                                  dismiss, markAllRead, clearRead; and allow and reply, which the
//                                  sidebar copy does (main.js bellAllow(), bellReply()) and answers in
//                                  workspaces.notifications.answers
//   workspaces.notifications.push  [{ id, title, body, level, action, at }]: every toast ws-toast showed
// and the background runner's notes (record(), from main.js notes(), before many become one toast).
// Vault's usage notes: every few seconds what's new in ~/.herdr/vault/usage.jsonl (the CLI and the broker
// append a line per use of a secret), each made a quiet Update or not by Settings > Vault's notify
// (vaultfacts.js usageNote; notif.js usageEvent, appendUsage): never a toast, a desktop notification or a
// sound. How far it has read is kept in the log (`usage`), so a restart doesn't replay; the first read
// takes nothing, and none older than a day. Vault or Notifications off: nothing is logged (reading goes on,
// so turning one on again doesn't bring back what came meanwhile).
// Specs' reviews: every few seconds each Specs-on workspace's decisions/reviews.jsonl (herdr-ws-spec review
// appends a line per answer; tellfacts.js has the rules). A Goes against that is still the latest answer for
// its decision and pull request is an Update in the blocked colour (its click shows Specs on that decision:
// workspaces.specs.open, then ws-switcher.show/specs/<workspace>) and part of shared workspaces.specs.alert
// (the Specs pill's and the Decisions tab's red dot); a later Follows for the same decision and pull request
// takes both away. Specs off in Settings > Experimental or for the workspace: no dot, and its entries are hidden
// (kept as they were, read or dismissed, for when it's on again). A reviews.jsonl that can't be read keeps
// what it last said. Notifications off: the dot only.
// A spec criterion's answer there (Build 2) whose latest for its spec, criterion and pull request is differs
// is an Update in the warn colour (its click shows Specs on that spec: workspaces.specs.open { workspace,
// spec }), never part of the red dot; a later met, partly or unchecked takes it away.
// Specs' quotes (Build 2): every QUOTE_LOOK_MS each Specs-on workspace's watched files (the documents its
// proposed and accepted specs quote, and those specs' files) are read and compared with the last time;
// when one changed, when the Specs view changed something (workspaces.specs.changed) or every FULL_MS, the
// specs are read again through herdr-ws-spec (spec list, spec show). A quote newly gone is one Update in
// the warn colour, no red dot ("A line Gift subscriptions quotes is no longer in checkout-prd.md"); the
// log remembers it (`quotes`) until it's found again. Shared workspaces.specs.quotes says how many are gone
// per workspace. tellfacts.js has the rules. A read that fails keeps what the last one said.
// Notifications off in Settings > Features: nothing is logged or written, and the count is 0.
// The first time (no file yet), what's in the list then counts as read: the bell starts caught up.

import { home, readTextFile, writeTextFile, shared, setShared, agents, terminals, spaces, checking, appHome } from "herdr";
import { exec } from "./posix.js";
import {
  NOTIF_FILE, ACT_KEY, PUSH_KEY, STORE_KEY, BADGE_KEY, emptyStore, parseStore, pruneStore, mergeStore, markRead, markAllRead,
  dismissItem, clearRead, takeCloses, appendEvent, forgetEpisodes, classifyToast, buildItems, badgeOf, hasMultiWs, panelHeight, drainQueue,
  newUsage, usageEvent, appendUsage, markRestored, RESTORES_KEY, HANDS_KEY, QUIET_KEY,
} from "./notif.js";
import { parseUsage, usageNote } from "./vaultfacts.js";
import { liveLines } from "./withdrawfacts.js";
import {
  REVIEWS_MS, ALERT_KEY, OPEN_KEY, CHANGED_KEY, parseLines, againstOf, differsOf, alertOf, sameAlert, syncSpecsEvents,
  QUOTE_LOOK_MS, FULL_MS, QUOTES_KEY, fingerprint, underHome, cksumMark, watchedSpecs, goneQuotesOf, watchFilesOf, syncQuoteEvents, quotesShared,
} from "./tellfacts.js";
import { PutAway } from "./putawaywatch.js";
import { bellShown, closes } from "./putawayfacts.js";
import { quietRows } from "./quietfacts.js";

// A workspace whose specs couldn't be read (herdr-ws-spec failed) is asked again after this long.
export const QUOTE_FAIL_MS = 3 * 60e3;

// A toast waits this long for the switcher (a hidden sidebar unloads it) before it's dropped.
export const PUSH_TTL = 10 * 60e3;

const on = () => shared("workspaces.settings")?.features?.notifications !== false;
const vaultOn = () => shared("workspaces.settings")?.features?.vault !== false;
const specsOn = () => { const s = shared("workspaces.settings"); return !s || s.experimental?.specs === true; }; // Settings > Experimental
// Settings > Vault's notify: off, protected (the default) or always.
const usageLevel = () => shared("workspaces.settings")?.vault?.notify ?? "protected";
export const USAGE_EVERY = 3000; // how often usage.jsonl is looked at

export class NotifLog {
  // open(target, cx): goes to an item's thing (main.js openNotification()); act(ask, cx): an Allow, a
  // Reply or a Hand to agent from the list (main.js bellAct()). role(): { lead, multi } (windows.js):
  // with other Herdr windows open (multi), each logs the toasts it showed, only the one that leads reads
  // usage, reviews and quotes into the file, and each takes what the others wrote (reread()).
  constructor(open, act = null, role = null) {
    this.open = open;
    this.act = act;
    this.role = role ?? (() => ({ lead: true, multi: false }));
    this.rereadAt = 0;
    this.rereadBusy = false;
    this.store = emptyStore();
    this.text = undefined;  // the file as last read or written (null: not there)
    this.loaded = false;
    this.fresh = false;     // no file at the first read: what's listed then starts read
    this.waiting = [];      // events from before the file was read
    this.live = {};         // item id -> when it was first listed (what has no time of its own)
    this.dirty = false;
    this.writing = false;
    const now = Date.now();
    // What the list asked before this copy started was for an earlier one (an old "open" mustn't
    // happen late). Toasts shown before it started are taken (at most PUSH_TTL old; appendEvent
    // drops one already logged).
    this.actSeen = drainQueue(shared(ACT_KEY), [], now).seen;
    this.pushSeen = [];
    this.said = null;       // the store and badge as last published (text)
    this.usageAt = 0;       // when usage.jsonl was last looked at, and its text then
    this.usageText = undefined;
    this.usageBusy = false;
    this.reviewsAt = 0;     // when the workspaces' reviews.jsonl were last looked at, and their text then
    this.reviewsText = undefined;
    this.reviewsBusy = false;
    this.reviewsLast = {};  // workspace -> its reviews.jsonl as last read (a failed read keeps it)
    this.quotesAt = 0;      // when the quote watch last looked
    this.quotesBusy = false;
    this.quotesChanged = shared(CHANGED_KEY)?.at ?? null; // workspaces.specs.changed as last seen
    this.quoteWs = {};      // workspace -> { files: { path: fingerprint | null }, fullAt, gone: [gone quote] }
    this.specTitles = {};   // workspace -> { spec id: title }, from the last spec list (a differs entry's words)
    this.quoteFail = {};    // workspace -> when its last full read failed
    // What's put away in Needs you (~/.herdr/needs-you.jsonl): the bell leaves those rows out.
    this.away = new PutAway({ home, readTextFile, exec, shared, setShared, specCli: () => `${appHome()}/mods/ws-switcher/bin/herdr-ws-spec` });
  }

  // herdr-ws-spec's JSON answer, or null when it couldn't run or didn't answer in JSON.
  async specJson(args) {
    try {
      const r = await exec(`${appHome()}/mods/ws-switcher/bin/herdr-ws-spec`, [...args, "--json"], { timeout: 30000 });
      if (r?.code !== 0 && r?.code !== 1) return null;
      return JSON.parse(String(r.stdout ?? ""));
    } catch { return null; }
  }

  // A workspace's specs read in full: the quotes gone in its proposed and accepted specs, and the files to
  // watch. null when the CLI couldn't say (the last read's answer stands).
  async readSpecs(ws) {
    const list = await this.specJson(["spec", "list", "--workspace", ws]);
    if (!list || typeof list !== "object") return null;
    if (list.on === false || !Array.isArray(list.specs)) return list.on === false ? { gone: [], files: {}, titles: {} } : null;
    const titles = {};
    for (const sp of list.specs) if (sp && typeof sp.id === "string") titles[sp.id] = typeof sp.title === "string" ? sp.title : "";
    const gone = [], paths = new Set();
    for (const sp of watchedSpecs(list)) {
      const show = await this.specJson(["spec", "show", sp.id, ...(typeof sp.file === "string" && sp.file ? ["--at", sp.file] : []), "--workspace", ws]);
      if (!show || typeof show !== "object" || show.ok === false) return null;
      gone.push(...goneQuotesOf({ ...show, status: show.status ?? sp.status, id: show.id ?? sp.id, title: show.title ?? sp.title }));
      for (const f of watchFilesOf({ ...show, file: show.file ?? sp.file })) paths.add(f);
    }
    const files = {};
    for (const f of paths) files[f] = await this.fileMark(f);
    return { gone, files, titles };
  }

  // What a watched file holds now, as a fingerprint (null: it can't be read, or isn't there). A mod's
  // readTextFile only reads under home: a quoted repo file elsewhere gets cksum's answer instead
  // (through sh, so Git's sh does it on Windows), or its gone quote would wait for the 10-minute read.
  async fileMark(f) {
    if (underHome(f, home())) {
      const t = await readTextFile(f).catch(() => null);
      return t == null ? null : `${t.length}:${fingerprint(t)}`;
    }
    const r = await exec("sh", ["-c", 'cksum < "$1" 2>/dev/null', "sh", String(f)], { timeout: 10000 }).catch(() => null);
    return cksumMark(r);
  }

  // The quote watch (every QUOTE_LOOK_MS, and at once when the Specs view says it changed something).
  quotes(now = Date.now()) {
    if (!this.loaded || this.quotesBusy || checking()) return;
    const ch = shared(CHANGED_KEY) ?? null;
    const asked = (ch?.at ?? null) !== this.quotesChanged;
    if (!asked && now - this.quotesAt < QUOTE_LOOK_MS) return;
    this.quotesChanged = ch?.at ?? null;
    this.quotesAt = now;
    this.quotesBusy = true;
    (async () => {
      try {
        const defs = specsOn() ? (shared("workspaces.defs") ?? []).filter((d) => d && !d.error && d.specs === true && typeof d.id === "string") : [];
        const goneByWs = {};
        for (const d of defs) {
          const st = this.quoteWs[d.id] ?? null;
          const failed = this.quoteFail[d.id] ?? 0;
          let due = (!st && Date.now() - failed >= QUOTE_FAIL_MS) || (st && Date.now() - st.fullAt >= FULL_MS) || (asked && (!ch?.workspace || ch.workspace === d.id));
          if (!due && st) for (const [f, mark] of Object.entries(st.files)) if ((await this.fileMark(f)) !== mark) { due = true; break; }
          if (due) {
            const r = await this.readSpecs(d.id);
            if (r) { this.quoteWs[d.id] = { files: r.files, fullAt: Date.now(), gone: r.gone }; this.specTitles[d.id] = r.titles; delete this.quoteFail[d.id]; }
            else {
              // The CLI couldn't say: what the last read said stands, and it's asked again in a few minutes.
              this.quoteFail[d.id] = Date.now();
              if (st) st.fullAt = Date.now() - FULL_MS + QUOTE_FAIL_MS;
            }
          }
          if (this.quoteWs[d.id]) goneByWs[d.id] = this.quoteWs[d.id].gone;
        }
        for (const ws of Object.keys(this.quoteWs)) if (!defs.some((d) => d.id === ws)) delete this.quoteWs[ws];
        const q = quotesShared(goneByWs, Date.now());
        const old = shared(QUOTES_KEY) ?? null;
        const strip = (o) => JSON.stringify(Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, v?.gone])));
        if (old == null || strip(q) !== strip(old)) setShared(QUOTES_KEY, q);
        // With the bell off the gone quotes are still recorded, silently, so turning it on later
        // doesn't announce the ones that went meanwhile as new.
        const s = syncQuoteEvents(this.store, goneByWs, Date.now(), on());
        if (s !== this.store) { this.store = s; this.save(); this.publish(); }
      } catch (e) { console.log(`ws-switcher: couldn't look at Specs' quotes: ${e?.message ?? e}`); }
      finally { this.quotesBusy = false; }
    })();
  }

  // Each Specs-on workspace's reviews: the bell's Goes against entries and the red dot (every REVIEWS_MS).
  reviews(now = Date.now()) {
    if (!this.loaded || this.reviewsBusy || checking() || now - this.reviewsAt < REVIEWS_MS) return;
    this.reviewsAt = now;
    this.reviewsBusy = true;
    (async () => {
      try {
        const defs = specsOn() ? (shared("workspaces.defs") ?? []).filter((d) => d && !d.error && d.specs === true) : [];
        const texts = {};
        for (const d of defs) {
          const text = await readTextFile(`${d.dir}/decisions/reviews.jsonl`).catch(() => null);
          if (text != null) this.reviewsLast[d.id] = text;
          texts[d.id] = this.reviewsLast[d.id] ?? "";
        }
        const key = JSON.stringify(texts);
        const t = Date.now();
        const byWs = {}, bell = {};
        for (const [ws, text] of Object.entries(texts)) {
          const lines = liveLines(parseLines(text)); // a deleted spec's answers left with it
          byWs[ws] = againstOf(lines);
          bell[ws] = [...byWs[ws], ...differsOf(lines)]; // a criterion's differs: the bell only, never the dot
        }
        if (key !== this.reviewsText || !shared(ALERT_KEY)) {
          this.reviewsText = key;
          const alert = alertOf(byWs, t);
          if (!sameAlert(alert, shared(ALERT_KEY))) setShared(ALERT_KEY, alert);
        }
        // Run every look, not only on a change: an entry the 7 days took out of the log stays out.
        const s = on() ? syncSpecsEvents(this.store, bell, t, this.specTitles) : this.store;
        if (s !== this.store) { this.store = s; this.save(); this.publish(); }
      } catch (e) { console.log(`ws-switcher: couldn't read Specs' reviews: ${e?.message ?? e}`); }
      finally { this.reviewsBusy = false; }
    })();
  }

  usageFile() { return `${home()}/.herdr/vault/usage.jsonl`; }

  // What's new in usage.jsonl, as quiet Updates (at most every USAGE_EVERY).
  usage(now = Date.now()) {
    if (!this.loaded || this.usageBusy || checking() || now - this.usageAt < USAGE_EVERY) return;
    this.usageAt = now;
    this.usageBusy = true;
    (async () => {
      try {
        const text = await readTextFile(this.usageFile()).catch(() => null);
        if (text === this.usageText && this.store.usage) return;
        this.usageText = text;
        const t = Date.now();
        const { fresh, cursor } = newUsage(parseUsage(text ?? ""), this.store.usage ?? null, t);
        let s = { ...this.store, usage: cursor };
        if (on() && vaultOn()) for (const e of fresh) s = appendUsage(s, usageEvent(e, usageNote(e, usageLevel())), t);
        if (JSON.stringify(cursor) === JSON.stringify(this.store.usage ?? null) && s.events === this.store.events) return;
        this.store = s;
        this.save();
        this.publish();
      } catch (e) { console.log(`ws-switcher: couldn't read Vault's usage: ${e?.message ?? e}`); }
      finally { this.usageBusy = false; }
    })();
  }

  file() { return `${home()}/${NOTIF_FILE}`; }

  async load() {
    const text = await readTextFile(this.file()).catch(() => null);
    this.text = text;
    this.fresh = text == null;
    let s = pruneStore(parseStore(text), Date.now());
    for (const ev of this.waiting) s = appendEvent(s, ev, Date.now());
    this.waiting = [];
    this.store = s;
    this.loaded = true;
  }

  // A toast or a runner's note: logged when it's one worth keeping.
  record(toast) {
    if (!on()) return;
    const ev = classifyToast(toast);
    if (!ev) return;
    if (!this.loaded) { this.waiting.push(ev); return; }
    const next = appendEvent(this.store, ev, Date.now());
    if (next !== this.store) { this.store = next; this.save(); }
  }

  // The list as live state and the log give it now, without what's put away.
  items(now = Date.now()) {
    return bellShown(buildItems({
      agents: agents(), terminals: terminals(), spaces: spaces(),
      defs: shared("workspaces.defs") ?? [], assigned: shared("workspaces.assigned") ?? {},
      runs: shared("workspaces.automation.runs") ?? [], automations: shared("workspaces.automations") ?? {},
      prs: shared("workspaces.prs") ?? null, hands: shared(HANDS_KEY) ?? null, store: { ...this.store, live: this.live }, restores: shared(RESTORES_KEY) ?? null,
      features: { ...(shared("workspaces.settings")?.features ?? {}), specs: specsOn() }, always: shared("workspaces.always") ?? null, quiet: shared(QUIET_KEY) ?? [], looked: this.away.state?.seen ?? null, now,
    }), this.away.state);
  }

  // The helpers that have gone quiet with nobody left to tell, as herdr-ws-quiet's last look left them: each window reads
  // them, so a row goes a moment after its helper went on.
  readQuiet(now) {
    if (checking() || this.quietBusy || Math.abs(now - (this.quietAt ?? 0)) < 2000) return;
    this.quietBusy = true;
    this.quietAt = now;
    readTextFile(`${home()}/.herdr/runner/quiet.json`).catch(() => null).then((text) => {
      const rows = shared("workspaces.settings")?.quietHelpers === false ? [] : quietRows(text, now);
      if (JSON.stringify(rows) !== JSON.stringify(shared(QUIET_KEY) ?? [])) setShared(QUIET_KEY, rows);
      this.quietBusy = false;
    });
  }

  // Every 100 ms: the list's asks and the toasts shown since.
  drain(cx) {
    if (!this.loaded) return;
    const now = Date.now();
    let s = this.store;
    const acts = drainQueue(shared(ACT_KEY), this.actSeen, now);
    this.actSeen = acts.seen;
    for (const a of acts.run) {
      const ids = Array.isArray(a.items) ? a.items.filter((x) => typeof x === "string") : [];
      if (a.action === "open") {
        if (a.group === "updates" && typeof a.item === "string") s = markRead(s, a.item, now);
        // A Goes against: Specs opens on that decision (the view takes the key).
        // A differs or a quote gone: on that spec (Build 2 CONTRACT, { workspace, spec, at }).
        const sp = a.target?.specs;
        if (sp && typeof sp.workspace === "string" && typeof sp.spec === "string") setShared(OPEN_KEY, { workspace: sp.workspace, spec: sp.spec, at: now });
        else if (sp && typeof sp.workspace === "string" && typeof sp.id === "string") setShared(OPEN_KEY, { workspace: sp.workspace, id: sp.id, at: now });
        try { this.open(a.target ?? null, cx); } catch (e) { console.log(`ws-switcher: couldn't open a notification: ${e?.message ?? e}`); }
      } else if (a.action === "markRead" && typeof a.item === "string") s = markRead(s, a.item, now);
      else if (a.action === "markAllRead") s = markAllRead(s, ids, now);
      else if (a.action === "dismiss" && typeof a.item === "string") s = dismissItem(s, a.item, now);
      else if (a.action === "clearRead") s = clearRead(s, ids, now);
      else if ((a.action === "allow" || a.action === "reply" || a.action === "hand") && this.act) {
        try { this.act(a, cx); } catch (e) { console.log(`ws-switcher: couldn't do the bell's ${a.action}: ${e?.message ?? e}`); }
      }
    }
    const pushed = drainQueue(shared(PUSH_KEY), this.pushSeen, now, PUSH_TTL);
    this.pushSeen = pushed.seen;
    // Every window logs the toasts it showed (a failed window open, its own Delete or Investigate is shown
    // only there); one that every window showed is logged once, when the logs merge (mergeStore()).
    if (on()) for (const p of pushed.run) { const ev = classifyToast(p); if (ev) s = appendEvent(s, ev, now); }
    if (s !== this.store) { this.store = s; this.save(); this.publish(); }
  }

  // Every 500 ms: what's listed now (first-seen times), the mirror and the count.
  tick() {
    if (!this.loaded) return;
    const now = Date.now();
    if (this.leads()) {
      this.usage(now);
      this.reviews(now);
      this.quotes(now);
    }
    if (this.role().multi) this.reread(now);
    if (!checking()) this.away.tick(now, this.leads());
    this.readQuiet(now);
    const off = !on();
    // What a phone closed (an agent's question, a run) is closed here as well while it's still asked. In every window:
    // one that doesn't lead keeps a mark of its own that was taken, which merging never takes away.
    this.heed(now);
    // What a read or dismissed row was about is over (an agent working again, a run's question
    // answered, a pull request fixed, a waiting agent's tab changed since): its next time is news.
    const fresh = forgetEpisodes(this.store, agents(), {
      terminals: terminals(), runs: shared("workspaces.automation.runs") ?? [], prs: shared("workspaces.prs") ?? null, spaces: spaces(),
    });
    if (fresh !== this.store) { this.store = fresh; this.save(); }
    // An undo ws-agents says is done: marked in the log, so its row still says "Put back" after a restart.
    const restored = markRestored(this.store, shared(RESTORES_KEY) ?? null, now);
    if (restored !== this.store) { this.store = restored; this.save(); }
    let items = off ? [] : this.items(now);
    const live = {};
    for (const it of items) live[it.id] = this.live[it.id] ?? now;
    this.live = live;
    // The first run: what's there already isn't news.
    if (this.fresh && !off) {
      this.fresh = false;
      const old = items.filter((x) => x.group === "updates" && x.unread).map((x) => x.id);
      if (old.length) { this.store = markAllRead(this.store, old, now); items = this.items(now); }
      this.save();
    }
    this.publish(items);
  }

  heed(now) {
    const closed = closes(this.away.state, now);
    if (!Object.keys(closed).length) return;
    const core = new Map(terminals().map((t) => [String(t.address), t]));
    const terminal = (id) => { const t = core.get(id); return t ? { since: typeof t.status_ms === "number" ? t.status_ms : null, turn: t.turn } : null; };
    const took = takeCloses(this.store, closed, { terminal, runs: shared("workspaces.automation.runs") ?? [] });
    if (took !== this.store) { this.store = took; this.save(); }
  }

  // This window reads usage, reviews and quotes (no other window open, or it leads).
  leads() { const r = this.role(); return !r.multi || r.lead; }

  // With other windows open: every 2 s, what they wrote to the file, merged in (the leading window's own
  // quotes win; a window that doesn't lead takes the file's).
  reread(now) {
    if (this.rereadBusy || this.writing || now - this.rereadAt < 2000) return;
    this.rereadAt = now;
    this.rereadBusy = true;
    (async () => {
      try {
        const text = await readTextFile(this.file()).catch(() => null);
        if (text == null || text === this.text || this.writing) return;
        const remote = parseStore(text);
        this.store = this.leads() ? mergeStore(this.store, remote) : mergeStore(remote, this.store);
        this.text = text;
        this.publish();
      } finally { this.rereadBusy = false; }
    })();
  }

  publish(items = null) {
    const off = !on();
    const list = off ? [] : items ?? this.items();
    const b = badgeOf(list);
    const badge = { count: b.count, tone: b.tone, needs: b.needs, unread: b.unread, height: panelHeight(list, { multiWs: hasMultiWs(list, shared("workspaces.active") ?? null) }) };
    const store = { ...this.store, live: this.live };
    const text = JSON.stringify([store, badge]);
    if (text === this.said) return;
    this.said = text;
    if (JSON.stringify(store) !== JSON.stringify(shared(STORE_KEY) ?? null)) setShared(STORE_KEY, store);
    if (JSON.stringify(badge) !== JSON.stringify(shared(BADGE_KEY) ?? null)) setShared(BADGE_KEY, badge);
  }

  // The file: written when the log changes (never during a check, never while Notifications is off).
  // Only when it's still what was last read or written; else the two are merged and tried again.
  save() {
    if (checking() || !on() || !this.loaded) return;
    this.dirty = true;
    if (this.writing) return;
    this.writing = true;
    (async () => {
      try {
        while (this.dirty) {
          this.dirty = false;
          this.store = pruneStore(this.store, Date.now());
          for (let i = 0; i < 3; i++) {
            const text = JSON.stringify(this.store);
            if (text === this.text) break;
            try { await writeTextFile(this.file(), text, this.text ?? null); this.text = text; break; }
            catch {
              const cur = await readTextFile(this.file()).catch(() => null);
              this.text = cur;
              if (cur != null) this.store = mergeStore(this.store, parseStore(cur));
            }
          }
        }
      } catch (e) { console.log(`ws-switcher: couldn't write the notifications log: ${e?.message ?? e}`); }
      this.writing = false;
    })();
  }
}
