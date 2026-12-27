// A phone's pictures get to the agent with the message or the start they were sent with, all of them or nothing, and the chat
// shows them again: picfacts.js, tell.js message(), start.js, chatunread.js, chatend.js and what chats.js gives of them.
// The agents' lines are as the four wrote them (Claude Code 2.1.354, Codex 0.180.0, Antigravity 1.6.4, Pi 1.6.0), with made-up words.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { ANN, BEN, StandIn, home, keys, mac, number, sha, until } from "./phone-start-world.mjs";
import { takes, withPictures, picturesIn, unpictured } from "../mods/ws-switcher/picfacts.js";
import { message } from "../mods/ws-switcher/phone/tell.js";
import { WHY } from "../mods/ws-switcher/phone/acts.js";
import { PicPut, KEPT } from "../mods/ws-switcher/phone/picput.js";
import { Rows } from "../mods/ws-switcher/phone/chatrows.js";
import { Unread } from "../mods/ws-switcher/phone/chatunread.js";
import { came } from "../mods/ws-switcher/phone/chatend.js";
import { writtenOf } from "../mods/ws-switcher/phone/chatopen.js";
import { record } from "../mods/ws-switcher/phone/sessions.js";
import { Worker } from "../mods/ws-switcher/phone/worker.js";
import { signedBy } from "../mods/ws-switcher/phone/startsig.js";
import { labelsOf } from "../mods/ws-switcher/phonestartfacts.js";
import { clean } from "../mods/ws-history/histfacts.js";

const FOUR = ["claude", "codex", "agy", "pi"], CUE = "Call view_image on each of these files first:";
// macOS' own sips looks at each picture that comes up, so what brings one is for a Mac.
const skip = process.platform === "darwin" ? false : "sips is macOS' own";
const ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });

// --- the text ---

const DIR = "/work/ann/.herdr/phone/pictures", at = (n, kind = "png") => `${DIR}/${ANN.id}/${String(n).padStart(16, "0")}.${kind}`;
test("a text goes in with its pictures behind it and comes back as it was written", () => {
  for (const app of FOUR) for (const text of ["What's wrong here?", "", "- one\n\n  two $HOME `x`\n", "🦊"]) for (const files of [[], [at(1)], [at(1), at(2, "jpg"), at(3), at(4)]]) {
    const whole = withPictures(app, text, files), back = picturesIn(whole, DIR);
    assert.deepEqual([back.text, back.files.map((f) => f.path)], [text, files], `${app} ${JSON.stringify(text)}`);
    if (!files.length) assert.equal(whole, text);
  }
  assert.equal(withPictures("claude", "Look", [at(1), at(2, "jpg")]), `Look\n@${at(1)}\n@${at(2, "jpg")}`);
  assert.deepEqual(["codex", "pi", "agy"].map((app) => withPictures(app, "", [at(1)])), [`${CUE}\n@${at(1)}`, `Call read on each of these files first:\n@${at(1)}`, `@${at(1)}`], "two are told what to do with it");
  assert.deepEqual(picturesIn(`@${at(7)}`, DIR).files, [{ path: at(7), phone: ANN.id, pic: "0000000000000007", kind: "png" }]);
});
test("only a whole line with a name of ours in our own folder is one: what a person types stays text", () => {
  for (const text of [`@/work/ann/shot.png`, `see @${at(1)} there`, at(1), `@${DIR}/x.png`, `@${DIR}/${ANN.id}/../../secret.png`, `@${DIR}/${ANN.id}/0000000000000001.pdf`, `@/tmp${at(1)}`, `@${DIR}2/${ANN.id}/0000000000000001.png`, `@${DIR.replace(".herdr", "xherdr")}/${ANN.id}/0000000000000001.png`, CUE])
    assert.deepEqual(picturesIn(text, DIR), { text, files: [] }, text);
  assert.deepEqual(picturesIn(`one\n@${at(1)} \ntwo\n${CUE}\n@${at(2)}`, DIR).text, "one\ntwo", "two messages that were read as one");
});
test("a title, a cut one, and words that a screen broke: no path of ours is left", () => {
  const whole = `Look at this @${at(1)} @${at(2)}`;
  for (const [text, is] of [[whole, "Look at this"], [`@${at(1)}`, ""], [`Look ${CUE} @${at(1)}`, "Look"], [`Look ${CUE} @${at(1).slice(0, 40)}…`, "Look"], [`Look @${DIR.slice(0, 16)}…`, "Look"], [`Look\n@${at(1).slice(0, 30)}\n${at(1).slice(30)} `, "Look"], ["mail sam@hey.dev", "mail sam@hey.dev"], ["@/work/ann/shot.png", "@/work/ann/shot.png"], ["", ""], [null, null]])
    assert.equal(unpictured(text, DIR), is, String(text));
});
test("a first line or a title that History cut, at every length: the task's own words and nothing else", () => {
  for (const user of ["annlee", "Ann Lee"]) for (const app of FOUR) for (const max of [120, 240]) for (const files of [1, 2]) for (let n = 0; n <= max + 5; n++) {
    const dir = `/Users/${user}/.herdr/phone/pictures`, task = "Look at the kettle, ".repeat(20).slice(0, n).trim();
    const text = clean(withPictures(app, task, Array.from({ length: files }, (_, i) => `${dir}/${ANN.id}/${number()}.${i ? "jpg" : "png"}`)), max), is = unpictured(text, dir);
    if (task.length < max) assert.equal(is.replace(/…$/, ""), task, text); else assert.equal(is, text);
  }
  for (const text of ["Ask them to Call…", "mail sam@…", "see (@/work…", "Look at C", "Compare @/etc/hosts with …", "@/work/ann/shots/one…"]) assert.equal(unpictured(text, DIR), text === "Ask them to Call…" ? "Ask them to" : text, text);
});
test("the four take pictures, by each of their names, and nobody else", () => {
  assert.deepEqual([...FOUR, "claude-code", "antigravity"].map(takes), Array(6).fill(true));
  assert.deepEqual(["opencode", "grok", "", null, undefined, "constructor"].map(takes), Array(6).fill(false));
  const t = (app) => ({ id: "t1", made: 5, live: true, turn: 0, at: 1, title: "", labels: {}, status: { state: "idle", app }, coder: app });
  assert.deepEqual([record(t("codex")).pics, record(t("opencode")).pics, record({ ...t(null), status: null, coder: null }).pics], [true, undefined, undefined]);
});

// --- a message ---

// An agent with an empty line for messages, as its screen has it. A path or a name behind an @ at the end of the line opens a
// list, and then Enter only picks from that: all four do so.
const COLS = 100, RULE = "─".repeat(COLS), BLUE = `\x1b[34m${RULE}\x1b[39m`;
const DRAWS = { claude: (t) => [["⏺ Hi", "", RULE, `❯ ${t}`, RULE, "  ? for shortcuts"], 3, 2], codex: (t) => [["", "", `› ${t}`, "", "  GPT-6 Luna low · ~/acme"], 2, 2], agy: (t) => [["", RULE, `> ${t}`, RULE, "  auto · Gemini Helium · low"], 2, 2], pi: (t) => [["", BLUE, `${t}\x1b[7m \x1b[27m`, BLUE, "~/acme", "0.0%/1.1M (auto)"], 2, 0] };
function agent(app, { looks = () => {} } = {}) {
  const v = { line: "", typed: [], got: [], q: null, why: null, state: "idle", lives: true, looked: 0 };
  const is = () => ({ live: v.lives, pid: process.pid, made: live.made, front: process.pid, size: [COLS, 12], submit: null, gap: 60, report: { state: v.state }, turn: 0 });
  const shown = () => (v.line ? "words" : ""), look = async () => { looks(v, ++v.looked); return { q: v.q, name: v.q ? "question" : null, face: "", words: "", text: `${app} ${shown()} ${v.q}`, rows: [], count: 0, came: 0, reports: 0, keys: 0, turns: 0, at: Date.now(), is: is() }; };
  const T = { write(b) {
    const s = String(b);
    v.typed.push(s);
    if (s !== "\r") v.line += s.replace(/^\x1b\[200~|\x1b\[201~$/g, ""); // eslint-disable-line no-control-regex
    else if (!/(^|\s)@\S*$/.test(v.line)) { v.got.push(v.line); v.line = ""; }
    return true;
  } };
  const live = {
    agent: app, session: "t1", made: 5, pid: process.pid, named: null, over: false, changed: false, talk: null, phone: ANN, line: { over: false }, marks: new Map([[1, { at: Date.now() }]]),
    all: { gate: { may: () => true }, refuses: () => null, now: Date.now, typing: () => ({ ok: true }) }, anew: () => false, still: () => true,
    sure: async () => {}, typist: async () => T, front: { look: async () => ({ agent: app, group: process.pid }) }, asked: { look }, wire: { get: async () => is() }, allowed: () => true, whyNot: () => v.why,
    stand: async () => ({ is: is(), front: { agent: app, group: process.pid }, now: await look() }),
    snapshot: async () => { const [rows, row, col] = (DRAWS[app] ?? DRAWS.claude)(shown()); return Buffer.from(`\x18\x1b[!p\x1b[?2004h\x1b[H${rows.join("\r\n")}\x1b[${row + 1};${col + 1 + shown().length}H\x1b[?9001h`); },
  };
  return { v, live, say: (text, pics, get, more) => message(live, { mark: 1, text, pics, ...more }, { done: () => {}, get }) };
}
const HERE = { a: { file: at(1) }, b: { file: at(2, "jpg") }, c: { file: at(3) }, d: { file: at(4) } }, get = (p) => HERE[p] ?? null;

describe("a message", { concurrency: 8 }, () => {
  for (const app of FOUR) test(`${app}: the pictures are a part of the one text, and what's behind the last @ keeps Enter from picking in a list`, async () => {
    for (const [text, pics] of [["What's wrong here?", ["a"]], ["", ["b"]], ["All four", ["a", "b", "c", "d"]], ["None", []], ["None", null], ["see @notes", null]]) {
      const { v, say } = agent(app), whole = withPictures(app, text, (pics ?? []).map((p) => HERE[p].file));
      assert.deepEqual(await say(text, pics, get), { is: "in" }, text);
      assert.deepEqual([v.typed.length, v.got], [2, [pics?.length || text.includes("@") ? `${whole} ` : whole]]);
      assert.equal(picturesIn(v.got[0], DIR).files.length, pics?.length ?? 0);
    }
  });
  test("one that isn't whole, or isn't this phone's: nothing is typed, and which ones", async () => {
    const { v, say } = agent("claude");
    assert.deepEqual(await say("Look", ["a", "x", "c", "y"], get), { is: "not-in", why: "pictures", pics: ["x", "y"] });
    assert.deepEqual(await say("", [], get), { is: "not-in", why: "refused" }, "no words and no pictures");
    assert.deepEqual([v.typed, v.line], [[], ""]);
  });
  test("one that goes while the screen is read: nothing is typed", async () => {
    let there = true;
    const { v, say } = agent("claude", { looks: () => { there = false; } });
    assert.deepEqual(await say("Look", ["a", "b"], (p) => (p === "b" && !there ? null : get(p))), { is: "not-in", why: "pictures", pics: ["b"] });
    assert.deepEqual(v.typed, []);
  });
  test("an agent that can't take any", async () => {
    for (const app of ["opencode", null]) { const { v, say } = agent(app); assert.deepEqual([await say("Look", ["a"], get), v.typed], [{ is: "not-in", why: "no-pictures" }, []]); }
  });
  test("the session ended, asks something, or holds another conversation between the look and the typing: not in", async () => {
    for (const [set, why] of [[(v) => { v.why = WHY.program; }, "program"], [(v) => { v.q = { id: "q" }; }, "question"], [(v) => { v.why = WHY.conversation; }, "conversation"]]) {
      const { v, say } = agent("claude", { looks: set });
      assert.deepEqual([await say("Look", ["a"], get), v.typed], [{ is: "not-in", why }, []]);
    }
  });
  test("a question opens behind the text, before Enter: it stands there and isn't sent", async () => {
    const { v, say } = agent("claude", { looks: (v) => { if (v.line) v.q = { id: "q" }; } });
    assert.deepEqual([await say("Look", ["a"], get), v.typed.length, v.got], [{ is: "stands", why: "question" }, 1, []]);
  });
});

// --- with pictures on the disk ---

const DAY = 24 * 3600000;

const chunk = (kind, data = Buffer.alloc(0)) => { const b = Buffer.concat([Buffer.from(kind, "latin1"), data]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(data.length); c.writeUInt32BE(zlib.crc32 ? zlib.crc32(b) : crc(b)); return Buffer.concat([n, b, c]); };
function crc(b) { let c = ~0; for (const x of b) { c ^= x; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; }
function png(w, h, shade) {
  const head = Buffer.alloc(13), rows = Buffer.alloc((w * 3 + 1) * h, shade);
  for (let y = 0; y < h; y++) rows[y * (w * 3 + 1)] = 0;
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(rows)), chunk("IEND")]);
}
// before({ h, sends }): what lies in the home before the Mac's part looks: a conversation written later is only seen 10 seconds on.
async function world({ before = async () => {}, ...o } = {}) {
  const h = home(), clock = { on: 0 }, pictures = new PicPut({ dir: `${h}/.herdr/phone/pictures`, now: () => Date.now() + clock.on });
  let shade = 10;
  const sends = async ({ phone = ANN, ws = "acme", half = false } = {}) => {
    const b = png(40, 30, shade++), pic = number(), said = { pic, kind: "png", size: b.length, sum: sha(b), at: 0, data: (half ? b.subarray(0, 50) : b).toString("base64") };
    assert.equal((await pictures.put(phone.id, ws, said)).whole, !half);
    return { pic, sum: said.sum, b, file: `${h}/.herdr/phone/pictures/${phone.id}/${pic}.png` };
  };
  const was = await before({ h, sends }), e = await new StandIn(`${h}/e.sock`).open(), m = mac(h, o), l = m.line();
  m.start.pictures = m.reads.chats.pictures = pictures;
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }), () => e.close(), () => m.stop());
  return { h, e, m, l, clock, pictures, sends, was };
}
const sums = (all) => all.map((p) => p.sum).join(","), ids = (all) => all.map((p) => p.pic);

describe("a start", { concurrency: 6 }, () => {
  test("its first message brings them, in the order of the text's sums, and stands in the chat as it was written", { skip }, async () => {
    const { e, m, l, sends } = await world(), two = [await sends(), await sends()], task = "What's wrong here?\n";
    const list = await m.ask(l, "starts");
    assert.deepEqual(list.who.map((w) => [w.who, w.pics]), [["agent claude", true], ["agent pi", true], ["agent opencode", false], ["own other", false], ["own reviewer", true]].filter(([w]) => list.who.some((x) => x.who === w)));
    const a = await m.asks(l, "agent claude", { task, pics: sums(two) }), r = await m.ask(l, "start", { ...a, pics: ids(two) });
    assert.equal(r.is, "in");
    assert.equal(fs.readFileSync(`${m.dir}/tasks/${ANN.id}-${a.n}`, "utf8"), `${task}\n@${two[0].file}\n@${two[1].file}`);
    assert.deepEqual(m.went.map(([, , x]) => [x.n, x.text, x.pics]), [[a.n, task, ids(two)]]);
    // Only pictures, and once more under the same number.
    const b = await m.asks(l, "agent claude", { pics: two[1].sum }), only = { ...b, pics: [two[1].pic] };
    assert.equal((await m.ask(l, "start", only)).is, "in");
    assert.equal(fs.readFileSync(`${m.dir}/tasks/${ANN.id}-${b.n}`, "utf8"), `@${two[1].file}`);
    fs.rmSync(two[1].file);
    assert.deepEqual([(await m.ask(l, "start", only)).is, e.runs.length], ["in", 2], "what's in stays in, whatever became of the picture");
  });
  test("one that isn't whole, isn't this phone's, this workspace's or the one of the text: nothing starts, and the number stays free", { skip }, async () => {
    const { e, m, l, sends } = await world(), good = await sends(), other = await sends(), half = await sends({ half: true }), bens = await sends({ phone: BEN }), shops = await sends({ ws: "shop" });
    const tries = async (named, sent, who = "agent claude") => { const a = await m.asks(l, who, { task: "Look", pics: sums(named) }); return { a, r: await m.ask(l, "start", { ...a, pics: sent && ids(sent) }) }; };
    for (const bad of [half, bens, shops, { pic: number(), sum: sha("x") }]) assert.deepEqual((await tries([good, bad], [good, bad])).r, { is: "no", why: "pictures", pics: [bad.pic] });
    assert.deepEqual((await tries([good, other], [other, good])).r, { is: "no", why: "pictures", pics: [other.pic, good.pic] }, "the order of the text");
    assert.deepEqual((await tries([good], [other])).r, { is: "no", why: "pictures", pics: [other.pic] });
    assert.deepEqual([(await tries([good])).r, (await tries([good, other], [good])).r], Array(2).fill({ is: "no", why: "pictures" }));
    assert.equal((await m.ask(l, "start", { ...await m.asks(l), pics: [good.pic] })).why, "text", "one that the text has no sum of");
    assert.deepEqual([e.runs.length, m.file(), m.tasks()], [0, "", []]);
    // The rest comes up, and the same start goes in.
    const { a, r } = await tries([good, half], [good, half]);
    assert.equal(r.why, "pictures");
    const b = png(40, 30, 12);
    assert.equal(sha(b), half.sum);
    fs.mkdirSync(path.dirname(half.file), { recursive: true });
    assert.equal((await m.start.pictures.put(ANN.id, "acme", { pic: half.pic, kind: "png", size: b.length, sum: half.sum, at: 50, data: b.subarray(50).toString("base64") })).whole, true);
    assert.deepEqual([(await m.ask(l, "start", { ...a, pics: ids([good, half]) })).is, e.runs.length], ["in", 1]);
  });
  test("it goes 30 days after the start it was sent with, not after it came up; one that didn't start leaves it as it was", { skip }, async () => {
    const { m, l, clock, pictures, sends } = await world(), p = await sends(), q = await sends(), there = (x) => Boolean(pictures.get(ANN.id, "acme", x.pic));
    clock.on = 20 * DAY;
    assert.equal((await m.ask(l, "start", { ...await m.asks(l, "agent claude", { pics: p.sum }), pics: [p.pic] })).is, "in");
    assert.equal((await m.ask(l, "start", { ...await m.asks(l, "agent claude", { pics: q.sum, model: "none" }), pics: [q.pic] })).why, "changed");
    clock.on = 49 * DAY;
    assert.deepEqual([there(p), there(q)], [true, false]);
    clock.on = 51 * DAY;
    assert.equal(there(p), false);
  });
  test("one that goes right before the run; an agent that can't take any", { skip }, async () => {
    const { e, m, l, sends } = await world(), p = await sends(), known = m.reads.engine.known.bind(m.reads.engine);
    m.reads.engine.known = () => { fs.rmSync(p.file, { force: true }); return known(); };
    const r = await m.ask(l, "start", { ...await m.asks(l, "agent claude", { pics: p.sum }), pics: [p.pic] });
    assert.deepEqual([r.is, r.why, r.pics, e.runs.length, m.tasks()], ["no", "pictures", [p.pic], 0, []]);
    const q = await sends();
    m.start.verify = () => null;
    assert.deepEqual([(await m.ask(l, "start", { ...await m.asks(l, "agent opencode", { pics: q.sum }), pics: [q.pic], sig: "x" })).why, e.runs.length], ["changed", 0]);
  });
});

// --- a start that's signed, and a message, through the whole of the Mac's part ---

test("a signed start: the sums that were signed are those of the pictures that go in, looked at right before the run", { skip }, async () => {
  const { e, m, l, pictures, sends } = await world(), k = keys(), stands = m.start.stands.bind(m.start), sig = (a) => crypto.sign("sha256", Buffer.from(a.text, "base64"), k.privateKey).toString("base64");
  fs.writeFileSync(`${m.h}/.herdr/workspaces/acme/agents/quick.md`, "---\ncommand: claude --dangerously-skip-permissions\n---\n");
  m.phones.splice(0, 1, { ...ANN, signKey: k.signKey });
  m.start.verify = signedBy(m.start.book);
  const good = await sends(), other = await sends(), signed = async (pics) => { const a = await m.asks(l, "own quick", { task: "Look", pics: sums(pics) }); return { ...a, pics: ids(pics), sig: sig(a) }; };
  const a = await signed([good]), none = () => assert.deepEqual([e.runs.length, m.tasks()], [0, []]);
  assert.deepEqual(await m.ask(l, "start", { ...a, sig: undefined }), { is: "no", why: "signature" });
  assert.deepEqual(await m.ask(l, "start", { ...a, pics: [other.pic] }), { is: "no", why: "pictures", pics: [other.pic] }, "another one beside the text");
  assert.deepEqual(await m.ask(l, "start", { ...await m.asks(l, "own quick", { task: "Look", pics: other.sum, n: a.n }), pics: [other.pic], sig: a.sig }), { is: "no", why: "signature" }, "another one in the text");
  assert.equal(m.file(), "", "its number is still free");
  none();
  assert.equal((await m.ask(l, "start", a)).is, "in");
  await until(() => !m.start.runs.size);
  // Other bytes come under the same name, as many as before, behind the last look at anything else.
  const b = await signed([other, good]), swapped = Buffer.from(good.b);
  swapped[swapped.length - 1] ^= 1;
  m.start.stands = async (at) => { const r = await stands(at); fs.writeFileSync(good.file, swapped); return r; };
  const r = await m.ask(l, "start", b);
  assert.deepEqual([r.is, r.why, r.pics, e.runs.length], ["no", "pictures", [good.pic], 1]);
  assert.deepEqual((await pictures.has(ANN.id, "acme", { pics: ids([other, good]) })).pics.map((p) => p.whole), [true, false], "so the phone sends it again");
});

test("a message with pictures: own ones go in and stand in unread, another phone's or workspace's don't", { skip }, async () => {
  const clock = { on: 0 }, h = home(), e = await new StandIn(`${h}/e.sock`).open(), dir = `${h}/.herdr/phone`;
  fs.writeFileSync(`${dir}/phones.json`, JSON.stringify({ v: 1, phones: [ANN, BEN].map((p) => ({ ...p, kind: "iphone", lineKey: p.id, added: 1, confirmed: 1, last: null, removed: null, how: null, told: null, seen: null })) }));
  fs.writeFileSync(`${dir}/switch`, "on\n");
  const t = e.add({ cwd: `${h}/work/acme`, labels: labelsOf({ ws: "acme", phone: ANN.id, act: number(), name: "Claude Code", space: "sp1", tab: "tb1" }) });
  const w = new Worker({ dir, keysFile: `${h}/keys`, settingsFile: `${h}/settings.jsonc`, user: "sam", hostKey: () => "", around: async () => ({}), socket: () => `${h}/e.sock`, pictures: { now: () => Date.now() + clock.on } });
  w.refuse = () => null; // the switch of the experiment is another test's
  const l = { over: false, ends: [], said: [], onEnd(f) { this.ends.push(f); }, say(o) { this.said.push(o); return true; }, put(b) { return this.say(JSON.parse(b.subarray(5))); }, cut() {}, end() { this.over = true; for (const f of this.ends.splice(0)) f(); } };
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }), () => e.close(), () => w.stop(), () => l.end());
  w.reads.come(l);
  const { v, live } = agent("claude"), at = { session: t.address, made: t.created_ms };
  Object.assign(live, at, { hears: () => {} });
  const conv = "claude:10000000-0000-4000-8000-000000000001";
  w.reads.chatlive.who = async () => ({ conv, sure: true });
  l.stood = new Map([[`${at.session} ${at.made}`, live]]);
  let id = 0, shade = 90;
  const sends = async (phone = ANN, ws = "acme") => { const b = png(40, 30, shade++), pic = number(); assert.equal((await w.pictures.put(phone.id, ws, { pic, kind: "png", size: b.length, sum: sha(b), at: 0, data: b.toString("base64") })).whole, true); return { pic, file: `${dir}/pictures/${phone.id}/${pic}.png` }; };
  const says = async (text, pics) => { const n = ++id; await w.gate.run(ANN, { call: "message", id: n, ...at, conv, n: number(), mark: 1, text, pics }, l); const r = l.said.find((o) => o.re === n); return r.error ?? r.ok; };
  const own = await sends(), two = await sends(), bens = await sends(BEN), shops = await sends(ANN, "shop");
  for (const [bad, sent] of [[[bens.pic], [bens.pic]], [[shops.pic], [own.pic, shops.pic]], [[bens.pic, shops.pic], [bens.pic, own.pic, shops.pic]]]) assert.deepEqual(await says("Look", sent), { is: "not-in", why: "pictures", pics: bad });
  for (const bad of ["x", [own.pic, own.pic], [own.file], ["../secret"], Array.from({ length: 5 }, number)]) assert.equal(await says("Look", bad), "failed");
  assert.deepEqual(v.typed, []);
  clock.on = 20 * DAY;
  assert.deepEqual([await says("Look", [own.pic, two.pic]), await says("", [two.pic])], [{ is: "in" }, { is: "in" }]);
  assert.deepEqual(v.got, [`Look\n@${own.file}\n@${two.file} `, `@${two.file} `]);
  assert.deepEqual(w.reads.chatlive.unread.given(ANN, { conv, sessions: [{ id: at.session, made: at.made }] }, { rows: [] }).unread.map((x) => [x.text, x.pics]), [["Look", 2], ["", 1]]);
  // The app shows its button for pictures by this. The agent says itself that it's before its first message.
  fs.mkdirSync(`${h}/.claude/sessions`, { recursive: true });
  fs.writeFileSync(`${h}/.claude/sessions/${t.foreground.pid}.json`, JSON.stringify({ pid: t.foreground.pid, sessionId: "10000000-0000-4000-8000-000000000001", cwd: t.cwd, startedAt: Date.now() }));
  const looks = async () => { const n = ++id; await w.gate.run(ANN, { call: "chat", id: n, ...at }, l); return l.said.find((o) => o.re === n).ok?.live; };
  assert.equal((await until(looks)).pics, true);
  // 30 days from then on, and not from when it came up.
  clock.on = 49 * DAY;
  assert.deepEqual([own.pic, shops.pic].map((pic, i) => Boolean(w.pictures.get(ANN.id, ["acme", "shop"][i], pic))), [true, false]);
  clock.on = 51 * DAY;
  assert.equal(w.pictures.get(ANN.id, "acme", own.pic), null);
});

// --- seen again ---

const T = "2026-12-27T01:54:05.000Z", AT = Date.parse(T);
const SAVED = {
  claude: (text) => [{ parentUuid: null, isSidechain: false, promptId: "56046ac7-52c8-43d7-a178-eebee06c0c77", type: "user", message: { role: "user", content: text.includes("\n@") && text.length > 300 ? `\n\n<pasted_content id="c183">\n${text} \n</pasted_content id="c183">\n` : text }, uuid: "1bd7bf88-93eb-4e14-ad01-4dc3e40356a7", timestamp: T, permissionMode: "auto", origin: { kind: "human" }, promptSource: "typed", userType: "external", entrypoint: "cli", sessionId: "016c4ec5-e9d4-481c-9bb4-55ee552fe17d", version: "2.1.354" },
    // The picture that it attached by itself stands in a line of its own.
    { parentUuid: "1bd7bf88-93eb-4e14-ad01-4dc3e40356a7", isSidechain: false, attachment: { type: "file", filename: at(1), content: { type: "image", file: { base64: png(4, 4, 9).toString("base64"), type: "image/png", originalSize: 90, dimensions: { originalWidth: 4, originalHeight: 4 } } }, displayPath: "0000000000000001.png" }, type: "attachment", uuid: "683caa54-0b07-424c-8cb7-f16923fbd728", timestamp: T, renderedRole: "user", userType: "external", sessionId: "016c4ec5-e9d4-481c-9bb4-55ee552fe17d", version: "2.1.354" }],
  codex: (text) => [{ timestamp: T, ordinal: 12, type: "response_item", payload: { type: "message", id: "msg_01", role: "user", content: [{ type: "input_text", text }] } },
    { timestamp: T, ordinal: 13, type: "event_msg", payload: { type: "item_completed", thread_id: "01a2b537-2470-7af0-9fb6-9dbde0b82bf2", turn_id: "01a2b537-26ef-70f3-ae41-aee74ea39a1d", item: { type: "UserMessage", id: "01a2b537-29df-7753-a0b5-b974b4869f6b", content: [{ type: "text", text, text_elements: [] }] }, started_at_ms: AT, completed_at_ms: AT } }],
  agy: (text) => [{ step_index: 0, source: "USER_EXPLICIT", type: "USER_INPUT", status: "DONE", created_at: "2026-12-27T01:54:05Z", content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: 2026-12-26T22:54:05-03:00.\n</ADDITIONAL_METADATA>` }],
  pi: (text) => [{ type: "message", id: "7382d7cd", parentId: "c32b7318", timestamp: T, message: { role: "user", content: [{ type: "text", text }], timestamp: AT } }],
};
async function rowsOf(app, lines, dir = DIR) {
  const a = await import(`../mods/ws-switcher/phone/chat${app}.js`), reader = a.newReader({ by: null, folder: null }), rows = new Rows({ tree: app === "pi", pictured: dir }), at = new Map();
  let pos = 0;
  for (const o of lines) { const b = Buffer.from(JSON.stringify(o)); at.set(pos, b); rows.add(reader.eventsOf(a.kindOf(b), b, pos) ?? []); pos += b.length + 1; }
  return { rows, a, at, reader };
}
for (const app of FOUR) test(`${app}: its own file gives the text back as it was written, each picture once, and the number of the phone`, async () => {
  for (const [text, files] of [["What's wrong here?", [at(1)]], ["", [at(1)]], ["All of them: \"these\"\n\n- four", [at(1), at(2, "jpg"), at(3), at(4)]], ["Mine: @/work/ann/shot.png", []]]) {
    const { rows, reader } = await rowsOf(app, SAVED[app](withPictures(app, text, files))), pics = files.map((f) => path.basename(f).slice(0, 16));
    const [me, ...rest] = rows.rows;
    assert.deepEqual([me.k, me.text, me.pics.map((p) => p.kind), rest, reader.odd], ["me", text, files.map((f) => (f.endsWith("png") ? "png" : "jpeg")), [], 0]);
    assert.ok(!JSON.stringify(rows.rows).includes(DIR) && new Set(me.pics.map((p) => p.pic)).size === files.length);
    assert.equal(rows.lies.get(me.id)?.length ?? 0, files.length);
    // By its pictures when it has no words, and never by having none.
    const went = [{ n: "p.1", text, more: 0, at: AT, ...(pics.length && { pics }) }, { n: "p.2", text: "", more: 0, at: AT, pics: ["ffffffffffffffff"] }];
    assert.deepEqual(came(rows, went), { "p.1": me.id });
  }
});
test("the rest of a long text has no path of ours; two messages read as one are each found by their pictures", async () => {
  const long = "word ".repeat(6000).trim(), { rows, a, at: lines } = await rowsOf("pi", SAVED.pi(withPictures("pi", long, [at(1)]))), x = rows.found(rows.rows[0].id);
  const c = { rows, agent: a, file: { bytes: async (from) => lines.get(from), lineAt: async (p) => lines.get(p.pos ?? p) } };
  assert.equal(rows.rows[0].more, long.length - rows.rows[0].text.length);
  assert.equal(await writtenOf(c, x).catch((e) => e), long);
  const both = await rowsOf("codex", SAVED.codex(`${withPictures("codex", "", [at(1)])}\n${withPictures("codex", "", [at(2)])}`)), id = both.rows.rows[0].id;
  assert.deepEqual(came(both.rows, [1, 2].map((n) => ({ n: `p.${n}`, text: "", more: 0, at: AT, pics: [String(n).padStart(16, "0")] }))), { "p.1": id, "p.2": id });
});
test("until the agent has read it the message stands in unread, as written, with the number of its pictures; also one without a word", () => {
  const t = { live: true, made: 5, turn: 0, status: null }, u = new Unread({ engine: { state: "running", terminals: new Map([["t1", t]]) } }), of = { conv: null, sessions: [{ id: "t1", made: 5 }] };
  u.went(ANN, { id: "t1", made: 5 }, { n: "a", text: "", at: 1, pics: ["0000000000000001", "0000000000000002"] });
  u.went(ANN, { id: "t1", made: 5 }, { n: "b", text: "", at: 2, pics: [] });
  assert.deepEqual(u.given(ANN, of, { rows: [] }).unread.map((x) => [x.n, x.text, x.pics]), [["a", "", 2]]);
  assert.deepEqual(u.sent(of).map((x) => x.pics), [["0000000000000001", "0000000000000002"]]);
});

describe("in the chat", { concurrency: 4 }, () => {
  // A conversation of Claude Code in a workspace's folder. Its times are a little before the pictures': Antigravity cuts them to the second.
  function talk(h, texts) {
    const id = "10000000-0000-4000-8000-000000000001", cwd = `${h}/work/acme`, file = `${h}/.claude/projects/${cwd.replace(/[^A-Za-z0-9]/g, "-")}/${id}.jsonl`;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, texts.map((text, i) => `${JSON.stringify({ ...SAVED.claude(text)[0], uuid: `1bd7bf88-93eb-4e14-ad01-4dc3e40356a${i}`, parentUuid: i ? `1bd7bf88-93eb-4e14-ad01-4dc3e40356a${i - 1}` : null, cwd, sessionId: id, timestamp: new Date(Date.now() - 2000 + i).toISOString() })}\n`).join(""));
    return `claude:${id}`;
  }
  const has = async (w, conv, phone = ANN) => until(async () => { const c = await w.m.ask(w.l, "chat", { conv, ws: undefined }, phone); return c.rows?.some((r) => r.k === "me") ? c : null; }, 8000);
  const opens = async (w, conv, pic, phone = ANN) => { try { const p = await w.m.reads.chats.picture({ conv, pic }, null, phone); try { return { b: await p.read(0, 1 << 20), check: await p.check(), head: p.head }; } finally { await p.close(); } } catch (e) { return e.word ?? String(e); } };
  test("its pictures open through the chat, for whoever may see it; a path that isn't ours never does; after 30 days, or once its workspace is off, it's gone", { skip }, async () => {
    const w = await world({ chat: "real", before: async ({ h, sends }) => {
      const p = await sends(), off = await sends({ ws: "shop" }), mine = `${h}/work/acme/mine.png`;
      fs.writeFileSync(mine, png(4, 4, 1));
      return { p, off, mine, conv: talk(h, [withPictures("claude", "Look", [p.file]), `@${mine}`, withPictures("claude", "", [off.file])]) };
    } }), { p, off, mine, conv } = w.was;
    const chat = async () => (await has(w, conv)).rows.filter((r) => r.k === "me"), [one, own, other] = await chat();
    assert.deepEqual([one.text, one.pics.map(({ pic: _p, ...x }) => x), own.text, own.pics], ["Look", [{ kind: "png", w: 40, h: 30, size: p.b.length }], `@${mine}`, []]);
    const got = await opens(w, conv, one.pics[0].pic);
    assert.deepEqual([got.b?.equals(p.b), got.check, got.head?.width], [true, null, 40], String(got));
    assert.equal((await opens(w, conv, one.pics[0].pic, BEN)).b?.equals(p.b), true, "another phone of this Mac may see the chat, and what's in it");
    const [pos] = own.id.split("-");
    for (const made of [`${pos}-p0`, `${pos}-0`, "0-p1", "0-p", p.pic, p.file]) assert.equal(await opens(w, conv, made), "not_there", made);
    // Of a workspace that's on, it's seen. Once that is off, no phone does, though the chat is another one's.
    assert.equal((await opens(w, conv, other.pics[0].pic)).b?.equals(off.b), true);
    const held = await w.m.reads.chats.picture({ conv, pic: other.pics[0].pic }, null, ANN);
    fs.writeFileSync(`${w.h}/off.json`, JSON.stringify(["shop"]));
    await until(() => !w.m.reads.gate.look().on.some((d) => d.id === "shop"));
    assert.deepEqual([await opens(w, conv, other.pics[0].pic), await held.check()], ["not_there", "not_there"]);
    await held.close();
    assert.deepEqual((await chat())[2].pics.map(({ pic: _p, ...x }) => x), [{ kind: "png", w: null, h: null, size: null, gone: true }]);
    assert.equal((await opens(w, conv, one.pics[0].pic)).b?.equals(p.b), true);
    w.clock.on = KEPT + 1000;
    assert.deepEqual([(await chat())[0].pics[0].gone, await opens(w, conv, one.pics[0].pic)], [true, "not_there"], "too old, and not tidied away yet");
    w.clock.on = 0;
    assert.equal((await chat())[0].pics[0].gone, undefined);
    fs.rmSync(p.file);
    assert.deepEqual([(await chat())[0].pics[0].gone, (await chat())[0].text, await opens(w, conv, one.pics[0].pic)], [true, "Look", "not_there"]);
  });
});
