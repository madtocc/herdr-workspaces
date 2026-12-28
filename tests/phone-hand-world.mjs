// What the tests of a check by hand from a phone stand on: a made-up home with a spec, its card and its reviews, two phones with keys of
// their own, the real herdr-ws-spec, and stand-ins for hc, trash and gio that note that they were started. Nothing here passes the person's
// flag, so what Specs' own press writes is written down in the tests by hand.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ANN, BEN, MAC, keys, number } from "./phone-start-world.mjs";

export const MOD = process.env.HAND_MOD ?? fileURLToPath(new URL("../mods/ws-switcher", import.meta.url)); // another copy of the mod, to see what a test notices
export const CLI = `${MOD}/bin/herdr-ws-spec`;
export const S = await import(`${MOD}/signfacts.js`), F = await import(`${MOD}/specfacts.js`);
export { ANN, BEN };
export const ITEM = "acme/gift-subscriptions", TITLE = "Gift subscriptions", LEFT = ["the mail on a real phone", "a birthday far away"];
export const put = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof t === "string" ? t : JSON.stringify(t)); };
export const day = (ms = Date.now()) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const WORDS = ["Given a gift, when it's paid, then it's kept. (P1)", "Given a card, when it's shown, then it has a name. (P1)", "A gift arrives by mail on the day that was picked. (P1)", "The price is shown before paying. (P2)"];

export const specText = ({ words = WORDS, status = "accepted", front = "" } = {}) => `---\ntitle: ${TITLE}\nstatus: ${status}\nproposed_by: claude t7\n${front}decisions: []\ndocuments: []\n---\n\n# ${TITLE}\n\n## Problem\n\nPeople wait: a café, 日本 and 🦓.\n\n## Acceptance criteria\n\n${words.map((w, i) => `${i + 1}. ${w}\n`).join("")}\n## Failure cases to check\n\n- The mail comes back.\n- The day is over.\n\n## Slices\n\n| Slice | What it delivers | Repo | Depends on | Criteria |\n|---|---|---|---|---|\n| S1 | the gift | app | | 1, 2 |\n| S2 | the mail | app | S1 | 3 |\n\n## Open questions\n\nNone.\n`;
export const cardText = ({ status = "review", terminal = "t1", tab = "tb1", parent = "ACM-1", s2 = "review", agent = "claude" } = {}) => `---\nid: ACM-9\ntitle: ${TITLE}\nstatus: ${status}\nspec: ${ITEM}\n${agent ? `agent: ${agent}\n` : ""}${terminal ? `terminal: ${terminal}\n` : ""}${tab ? `tab: ${tab}\n` : ""}${parent ? `parent: ${parent}\n` : ""}---\nGifts.\n\n## Slices\n\n| Slice | Title | Repo | Status | Branch | PR | Terminal | Started |\n|---|---|---|---|---|---|---|---|\n| S1 | the gift | app | done | feat/gifts | | | |\n| S2 | the mail \\| by post | app | ${s2} | feat/gifts | | | |\n\n## Notes\n\n- built\n\n## Later\n\n- more\n`;
// As a reviewer's answer stands in reviews.jsonl.
export const answer = (criterion, o = {}) => ({ spec: ITEM, criterion, verdict: "met", said: "It holds.", pr: null, branch: "feat/gifts", card: "ACM-9", by: "reviewer", program: "claude", terminal: "t5", seen: "code", at: "2026-12-20T10:00:00Z", ...o });

// fn for each, a few side by side, each with a home of its own.
export async function each(list, fn, most = 4) { const left = [...list.entries()]; await Promise.all(Array.from({ length: most }, async () => { for (let x; (x = left.shift());) await fn(x[1], x[0]); })); }

export function world({ card = {}, spec = {} } = {}) {
  const h = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "hand-"))), ws = `${h}/.herdr/workspaces/acme`, d = `${ws}/decisions`, phone = `${h}/.herdr/phone`, bin = `${h}/bin`;
  const w = { h, ws, bin, phone, file: `${ws}/specs/gift-subscriptions/spec.md`, card: `${ws}/tasks/ACM-9.md`, parent: `${ws}/tasks/ACM-1.md`, keys: { [ANN.id]: keys(), [BEN.id]: keys() } };
  put(`${ws}/workspace.jsonc`, { name: "Acme", root: `${h}/work/acme`, decisions: {} });
  fs.mkdirSync(`${h}/work/acme`, { recursive: true });
  put(`${h}/.herdr/settings.jsonc`, { experimental: { specs: true } });
  for (const n of ["hc", "trash", "gio"]) { put(`${bin}/${n}`, `#!/bin/sh\necho "${n} $*" >> "${h}/called"\nexit 1\n`); fs.chmodSync(`${bin}/${n}`, 0o755); }
  w.phones = (more = {}) => put(`${phone}/phones.json`, { v: 1, phones: [ANN, BEN].map((p) => ({ id: p.id, name: p.name, kind: "iphone", lineKey: "x", signKey: w.keys[p.id].signKey, added: 1, confirmed: 1, last: null, removed: null, how: null, told: null, seen: null, ...more[p.id] })) });
  w.phones();
  put(`${phone}/hostkey`, `ssh-ed25519 ${MAC} root@mac\n`);
  put(w.file, specText(spec));
  put(w.card, cardText(card));
  put(w.parent, "---\nid: ACM-1\ntitle: Shop\nstatus: review\n---\nAll of it.\n");
  w.text = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
  w.lines = (f) => (w.text(`${d}/${f}`) ?? "").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  w.reviews = (...l) => put(`${d}/reviews.jsonl`, l.map((x) => `${JSON.stringify(x)}\n`).join(""));
  w.adds = (l) => fs.appendFileSync(`${d}/reviews.jsonl`, `${JSON.stringify(l)}\n`);
  w.reviews(answer(1), answer(3, { except: LEFT }), { spec: ITEM, failure: 1, verdict: "met", said: "Seen.", except: ["the mail server"], by: "reviewer", at: "2026-12-20T10:00:00Z" });
  // The environment of a test isn't the command's: no terminal's address, no hc that's real.
  w.env = (more = {}) => ({ HOME: h, PATH: `${bin}:/usr/bin:/bin`, ...more });
  w.run = (args, { input = "", env = {} } = {}) => { const r = spawnSync(process.execPath, [CLI, "--workspace", "acme", ...args, "--json"], { cwd: h, env: w.env(env), input, encoding: "utf8" }); let j = null; try { j = JSON.parse(r.stdout); } catch {} return { code: r.status, signal: r.signal, j, err: r.stderr, out: r.stdout }; };
  w.start = (args, { input = "", env = {} } = {}) => new Promise((done) => { const c = spawn(process.execPath, [CLI, "--workspace", "acme", ...args, "--json"], { cwd: h, env: w.env(env) }); let o = ""; c.stdout.on("data", (b) => { o += b; }); c.stdin.on("error", () => {}); c.stdin.end(input); c.on("close", (code, signal) => { let j = null; try { j = JSON.parse(o); } catch {} done({ code, signal, j }); }); });
  // What waits, as a phone is shown it; here from the files, in the page's test from `hands`.
  w.waits = (n) => { const text = F.parseSpec(w.text(w.file)).criteria.find((c) => c.n === n)?.text ?? "", left = F.exceptOf({ except: F.criterionTrail(F.specHistory(w.lines("reviews.jsonl"), ITEM), n).checkByHand }); return { n, text, left, sum: S.checkSum({ n, text, left }) }; };
  w.press = ({ do: doing = "holds", n = 3, check = w.waits(n), said, phone: p = ANN.id, ...more } = {}) => {
    const parts = { do: doing, of: "spec", ws: "acme", item: ITEM, mac: MAC, phone: p, at: Date.now(), n: number(), check: { n: check.n, sum: check.sum }, ...(doing === "fails" && { said: said ?? "the mail has no name in it" }), ...more }, b = S.messageOf(parts);
    return { n: parts.n, phone: p, text: b.toString("base64"), sig: crypto.sign("sha256", b, w.keys[p].privateKey).toString("base64") };
  };
  w.signed = ({ text, sig }, o = {}) => w.run(["signed", "--at", w.file], { input: JSON.stringify({ text, sig }), ...o });
  w.signs = ({ text, sig }, o = {}) => w.start(["signed", "--at", w.file], { input: JSON.stringify({ text, sig }), ...o });
  w.did = (p) => w.run(["signed", "--did", p.n, "--phone", p.phone]).j;
  // All that an answer may write to, with the times and numbers that differ from one run to the next taken out.
  w.left = () => Object.fromEntries([w.file, w.card, w.parent, `${d}/reviews.jsonl`, `${d}/told.jsonl`].map((f) => [path.basename(f), w.text(f)?.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "TIME").replace(/"n":"[0-9a-f]{16}"/g, '"n":"N"') ?? null]));
  w.notes = () => ((w.text(w.card) ?? "").match(/^- .*doesn't hold.*$/gm) ?? []);
  w.called = () => (w.text(`${h}/called`) ?? "").split("\n").filter((l) => l && !/^hc get /.test(l));
  // Killed at step, or let go: its answer to nobody.
  w.dies = (args, step, input = "") => w.start(args, { input, env: { HERDR_WS_DIE_AT: step } });
  w.end = () => fs.rmSync(h, { recursive: true, force: true });
  return w;
}
