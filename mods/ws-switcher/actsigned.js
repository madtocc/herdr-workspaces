// What a phone signs when it runs or allows an automation, allows an agent's one-time read, or starts an agent on a task of the
// assistant's, byte by byte. signfacts.js has the
// form of an answer to a spec or a decision, changefacts.js of a change, startsigned.js of a start; this is the only place that
// knows this one. The phone makes the same bytes from what it shows.
//
//   herdr-phone act 1             what it's for, and the version
//   do allow                      allow (an automation's check and script), read (an agent's one-time read), run (with words of the person's own), task (Start on a task),
//                                 listen (make a spec's episode), button (allow a run button's command and run it), and of a pull request or a worktree: merge, ready, open, remove
//                                 listen (make a spec's episode), of a pull request or a worktree: merge, ready, open, remove,
//                                 and file (a changed file that tells agents what to do, or its text from before)
//   ws acme                       the workspace
//   item own daily-review         the automation: own <name>, or every <name> for one that every workspace has. read: the request, rq-…
//                                 task: helper g1 t-mjr0a1-2 6, the assistant's id, its gen, the task and its rev
//                                 listen: the spec's id, acme/order-emails
//                                 merge, ready: github.com/acme/shop#12, in small letters; open: without the number; remove: the worktree's key
//                                 button: its id in commands.json
//                                 file: the place's key and the path in it, k3f9a1c2d4e5 docs/agents.md
//   seen <64 hex>                 what the page showed, as this Mac gave it; handed back unread
//   check <64 hex>                allow: the sum of the check's text as it was shown, or -
//   script <64 hex>               allow: of the script's text as it was shown, or -; never both -
//   account c-…                   read: the connected account that was picked
//   limit 5                       read: how much of it at most, 1 to 20
//   text <64 hex>                 run: the sum of the words that go with it
//   place blog r7t1c5n9zb4e       task: the workspace, and the key of the folder it starts in
//   who own codex                 task: the preset, own <name> or every <name>
//   sum <64 hex>                  task: of that preset
//   asks never                    task: whether it asks before it acts, as it was shown: yes, never or unknown
//   branch own                    task: own, a card and a branch of its own, or -
//   uses <64 hex>                 task: the sum of the ids of the connectors that are on (usesSum), - for none, or unknown
//   told <64 hex>                 task: of what the agent is told, as it stood there
//   about <64 hex>                listen: the sum of the line about where the script goes, as it was shown
//   place r7t1c5n9zb4e            open: the key of the checkout it's opened from
//   branch feat/cart              open: its branch. remove: the worktree's, or - for none
//   head <40 to 64 hex>           merge, ready, open, remove: the commit that was shown
//   into main                     merge, open: the branch it goes into
//   method squash                 merge: squash, merge or rebase
//   title, body <64 hex>          open: the sums of both texts
//   lost <64 hex>                 remove: the sum of what goes with it, as it was shown
//   command <64 hex>              button: the sum of its command as it was shown. Then place: the key of the folder it runs in, or -
//   to <64 hex>                   file: the sum of the text it gets
//   back 0123456789abcdef         file: the press whose text goes, for Put it back, or -
//   mac AAAAC3Nz…                 this Mac's own SSH key, the word the phone has from its code
//   phone p0123456789             its id on this Mac's list
//   at 1766480580000              when, in milliseconds by this Mac's clock
//   n 0123456789abcdef            the press's own number, its `act`: used once
//
// A sum is SHA-256 in 64 small hex digits. UTF-8, each line ended by one LF, in this order and nothing else: of the lines from
// check to back only the word's own. Whatever isn't written exactly so isn't a message.

import { LONGEST, NUMBER, unbase64, partsSum } from "./signfacts.js";
import { okBranch } from "./prcreatefacts.js";

const FIRST = "herdr-phone act 1";
const SUM = /^[0-9a-f]{64}$/;
const decode = (b) => { try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(b); } catch { return null; } };
// Half a character (one of a pair of UTF-16 units alone) has no bytes of its own: it would come back as another one.
const line = (v, most) => v.length > 0 && v.length <= most && !/[\p{Cc}\p{Cs}]/u.test(v);
const sum = (v) => SUM.test(v), sumOrNone = (v) => v === "-" || SUM.test(v);
// An automation is a file of its name, so the name is never a path.
const automation = (v) => { const name = /^(?:own|every) (.+)$/u.exec(v)?.[1]; return Boolean(name) && line(name, 250) && !name.includes("/") && !name.startsWith("."); };
const place = (v) => /^[a-z0-9]{1,40}$/.test(v), head = (v) => /^[0-9a-f]{40,64}$/.test(v), branch = (v) => okBranch(v) && line(v, 250);
const repo = (v) => /^[a-z0-9][a-z0-9.-]*(\/[a-z0-9_.-]+){2}$/.test(v) && line(v, 250), pull = (v) => { const [, r, n] = /^([^#]+)#([1-9]\d{0,9})$/.exec(v) ?? []; return Boolean(n) && repo(r); };
// Of each word: whether an item can be its one, the lines of its own in their order, and what they have to be together.
const DOES = {
  allow: { item: automation, own: { check: sumOrNone, script: sumOrNone }, fits: (p) => p.check !== "-" || p.script !== "-" },
  read: { item: (v) => /^rq-[a-z0-9]{8,20}$/.test(v), own: { account: (v) => /^c-[a-z0-9]{1,40}$/.test(v), limit: (v) => /^([1-9]|1\d|20)$/.test(v) } },
  run: { item: automation, own: { text: sum } },
  button: { item: (v) => line(v, 200), own: { command: sum, place: (v) => v === "-" || /^[a-z0-9]{1,40}$/.test(v) } },
  listen: { item: (v) => /^[^/\s]+\/[^/\s]+$/.test(v) && line(v, 250), own: { about: sum } },
  task: { item: (v) => { const w = v.split(" "); return w.length === 4 && w.every((x) => line(x, 250)) && /^(0|[1-9]\d*)$/.test(w[3]); }, own: {
    place: (v) => /^[^ ]+ [a-z0-9]{1,40}$/.test(v) && line(v, 250), who: (v) => /^(own|every) ./u.test(v) && line(v, 300), sum, asks: (v) => /^(yes|never|unknown)$/.test(v), branch: (v) => v === "own" || v === "-", uses: (v) => sumOrNone(v) || v === "unknown", told: sum } },
  merge: { item: pull, own: { head, into: branch, method: (v) => /^(squash|merge|rebase)$/.test(v) } },
  ready: { item: pull, own: { head } },
  open: { item: repo, own: { place, branch, head, into: branch, title: sum, body: sum } },
  file: { item: (v) => { const i = v.indexOf(" "), path = v.slice(i + 1); return i > 0 && place(v.slice(0, i)) && line(path, 1000) && !/^[/~]/.test(path) && !path.split("/").includes(".."); }, own: { to: sum, back: (v) => v === "-" || NUMBER.test(v) } },
  remove: { item: place, own: { branch: (v) => v === "-" || branch(v), head, lost: sum } },
};
// The `uses` of these connectors, by their ids.
export const usesSum = (ids) => (ids.length ? partsSum([...new Set(ids)].sort()) : "-");
const fieldsOf = (its) => ["do", "ws", "item", "seen", ...Object.keys(its.own), "mac", "phone", "at", "n"];
const ofWord = (word) => (typeof word === "string" && Object.hasOwn(DOES, word) ? DOES[word] : null);

// The bytes of a message, or null when its parts don't make one: { do, ws, item, seen, mac, phone, at, n } and the word's own
// lines; `at` and `limit` are numbers, the others strings as they stand in the message.
export function messageOf(parts) {
  const its = ofWord(parts?.do);
  if (!its) return null;
  const p = { ...parts }, fields = fieldsOf(its);
  if ("limit" in its.own) { if (typeof p.limit !== "number") return null; p.limit = String(p.limit); }
  if (fields.some((k) => k !== "at" && typeof p[k] !== "string")) return null;
  if (!line(p.ws, 200) || !its.item(p.item) || !SUM.test(p.seen) || !Object.entries(its.own).every(([k, ok]) => ok(p[k])) || its.fits?.(p) === false) return null;
  if (p.mac.length > 400 || unbase64(p.mac) === null) return null;
  if (!/^p[0-9a-f]{10}$/.test(p.phone) || !Number.isSafeInteger(p.at) || p.at <= 0 || !NUMBER.test(p.n)) return null;
  const b = Buffer.from(`${[FIRST, ...fields.map((k) => `${k} ${p[k]}`)].join("\n")}\n`, "utf8");
  return b.length <= LONGEST ? b : null;
}

// A message's parts, or null: only of bytes that its parts make again, each one.
export function partsOf(bytes) {
  const b = Buffer.from(bytes ?? ""), s = b.length <= LONGEST ? decode(b) : null;
  if (!s?.endsWith("\n")) return null;
  const lines = s.slice(0, -1).split("\n"), p = {};
  if (lines.shift() !== FIRST || !lines[0]?.startsWith("do ")) return null;
  const its = ofWord(lines[0].slice(3)), fields = its ? fieldsOf(its) : [];
  if (!its || lines.length !== fields.length) return null;
  for (const [i, k] of fields.entries()) {
    if (!lines[i].startsWith(`${k} `)) return null;
    p[k] = lines[i].slice(k.length + 1);
  }
  p.at = Number(p.at);
  if ("limit" in p) p.limit = Number(p.limit);
  return messageOf(p)?.equals(b) ? p : null;
}

// Whether it's a message of a version this one doesn't know: then one of the two has to be updated.
export function otherVersion(bytes) {
  const first = Buffer.from(bytes ?? "").subarray(0, 80).toString("latin1").split("\n")[0];
  return first !== FIRST && /^herdr-phone [a-z]+ \d+$/.test(first);
}
