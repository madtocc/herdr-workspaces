// What a phone makes on a made-up Mac (phone/makes.js), for phone-makes.test.mjs and phone-notes.test.mjs: maker(home) is the Mac's part.
// Run as a program it's one that ends in the middle of making a card, or one of those that make cards at the same moment:
//
//   end <home> <point> <call's args as JSON>   before: nothing is written down; begun: that is; linked: the file is there; in: that's written down
//   phones <home> <how many> <phone>...        so many cards from each of these phones, at once
//   runner <home> <how many>                   as an automation makes a card, by the background runner's writer
//   specs <home> <spec>...                     herdr-ws-spec spec cards, for each
import fs from "node:fs";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mac, number, ANN, BEN } from "./phone-start-world.mjs";
import { Writing } from "../mods/ws-switcher/phone/writing.js";
import { CardPut } from "../mods/ws-switcher/phone/cardput.js";
import { Did } from "../mods/ws-switcher/phone/did.js";

const PHONES = { ann: ANN, ben: BEN };
// refuses: what a phone hears instead, by its id. rows: what goes to Settings > Phone, as did.js was told.
export function maker(h, { now = Date.now } = {}) {
  const m = mac(h, { now }), refused = new Map(), rows = [], did = new Did({ file: `${h}/.herdr/phone/did.json`, homes: m.reads.homes, now });
  const refuses = (id) => refused.get(id) ?? null, { board } = did;
  did.board = (x) => { rows.push(x); board.call(did, x); };
  const writing = new Writing({ reads: m.reads, put: new CardPut({ reads: m.reads, refuses }), starts: m.starts, did, refuses, phones: () => m.phones, file: `${h}/.herdr/phone/makes.jsonl`, now, log: (...a) => m.logs.push(a.join(" ")) });
  writing.start();
  const line = m.line(), stop = m.stop.bind(m);
  return Object.assign(m, { its: line, writing, makes: writing.makes, presses: writing.makes.presses, refused, rows, did, asks1: (call, args, phone) => m.ask(line, call, args, phone), stop: async () => { did.stop(); await stop(); } });
}
export const child = (...args) => new Promise((done) => execFile(process.execPath, [fileURLToPath(import.meta.url), ...args.map(String)], { timeout: 280000, maxBuffer: 1e8 }, (e, out, err) => done({ killed: e?.signal === "SIGKILL", ok: !e, out: String(out), err: String(err) })));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , how, h, ...rest] = process.argv, dir = `${h}/.herdr/workspaces/acme/tasks`, body = (who, i) => `Text of ${who} ${i}.\n\n- it stays`;
  if (how === "end") {
    const m = maker(h), [point, call, args] = rest, end = () => process.kill(process.pid, "SIGKILL"), { presses } = m, begin = presses.begin.bind(presses), write = presses.write.bind(presses), link = fs.linkSync;
    if (point === "before") presses.begin = end;
    if (point === "begun") presses.begin = (...x) => { begin(...x); end(); };
    if (point === "linked") fs.linkSync = (...x) => { link(...x); end(); };
    if (point === "in") presses.write = (o) => { write(o); if (o.state === "in") end(); };
    await m.asks1(call, JSON.parse(args));
    process.exit(7); // it should have ended
  }
  // Those that make cards beside each other begin at the same moment, and take a breath of 0 to 6 ms between two.
  const nap = (ms) => new Promise((r) => setTimeout(r, ms)), together = async () => { fs.writeFileSync(`${h}/ready-${how}`, ""); while (!["phones", "runner", "specs"].every((x) => fs.existsSync(`${h}/ready-${x}`))) await nap(1); }, breath = () => nap(Math.random() * 6);
  if (how === "phones") {
    const [n, ...who] = rest, m = maker(h), all = [];
    await m.asks1("card_picks");
    await together();
    // Each phone has a line of its own, and sends its next one when the last has its answer.
    await Promise.all(who.map(async (w) => {
      const line = m.line();
      for (let i = 0; i < Number(n); i++, await breath()) { 
        // Beaten 20 times in a row it says busy, and the app then sends the very same call again.
        const a = { act: number(), title: `${w} ${i}`, text: body(w, i) };
        let r, busy = -1;
        do { r = await m.ask(line, "card_new", a, PHONES[w]); busy++; } while (r.why === "busy");
        all.push({ who: w, i, busy, ...r });
      }
    }));
    process.stdout.write(JSON.stringify(all));
    await m.stop();
  }
  if (how === "runner") {
    const { writeTextFile } = await import("../mods/ws-switcher/runner/herdr.js"), { withFields, parentOf } = await import("../mods/ws-switcher/cardfields.js"), { nextIdFrom } = await import("../mods/ws-switcher/idfacts.js");
    let again = 0;
    await together();
    for (let i = 0; i < Number(rest[0]); i++, await breath()) for (;;) {
      const names = fs.readdirSync(dir), id = nextIdFrom(names, "ACM", names.filter((n) => n.endsWith(".md") && !n.startsWith(".")).map((n) => parentOf(fs.readFileSync(`${dir}/${n}`, "utf8"))));
      try { await writeTextFile(`${dir}/${id}.md`, withFields("---\n---\n", { id, title: `runner ${i}`, status: "backlog" }, body("runner", i)), null); break; } catch (e) { if (!/changed$/.test(e.message)) throw e; again++; }
    }
    process.stdout.write(String(again));
  }
  if (how === "specs") {
    const bin = fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-spec", import.meta.url)), env = { HOME: h, PATH: process.env.PATH, HC_SESSION: "none" };
    await together();
    for (const s of rest) await new Promise((done, bad) => execFile(process.execPath, [bin, "spec", "cards", s, "--workspace", "acme", "--json"], { env, cwd: h }, (e, out, err) => (e || !/"cardMade": *true/.test(out) ? bad(new Error(`${s}: ${out}${err}`)) : done())));
  }
}
