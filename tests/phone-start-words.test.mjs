// The Mac wraps what a person typed in words of its own when it starts an agent with it (specTask()). A chat, a title and an
// unread message show what was typed, out of each of the four agents' own files, and a person's own words stay theirs.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ANN, StandIn, home, mac, until } from "./phone-start-world.mjs";
import { specTask } from "../mods/ws-switcher/pickfacts.js";
import { typedIn, typedLine } from "../mods/ws-switcher/startwords.js";
import { Rows } from "../mods/ws-switcher/phone/chatrows.js";
import { came } from "../mods/ws-switcher/phone/chatend.js";
import { writtenOf } from "../mods/ws-switcher/phone/chatopen.js";
import { clean } from "../mods/ws-history/histfacts.js";
import { handoffPrompt, secondOpinionPrompt } from "../mods/ws-history/menufacts.js";

const repo = { kind: "repo", repo: "shop", path: "/srv/ann/.herdr/worktrees/shop/spec-gift-cards", branch: "spec/gift-cards", base: "main", fresh: true };
const out = { kind: "out", dir: "~/work/acme/.herdr/specs" };
const framed = (text, more = {}) => specTask({ workspace: "acme", wsName: "Acme", text, where: repo, ...more });
const IDEA = "Gift cards for the shop";
const IDEAS = [
  IDEA,
  "Gift cards\n\n> a quoted line\n>> and one more\n\n- with a list\n\n\nand three empty lines",
  "one\r\ntwo\r\n\r\nthree",
  "Say \"hi\" to $(whoami) and `ls` > /dev/null, with a Documents: word and Where: the repo in it",
  "gift ".repeat(12000).trim(), // 60 KB
];

test("a task as specTask() makes it gives the idea back, word for word, wherever it's shaped", () => {
  for (const idea of IDEAS) {
    for (const more of [{}, { where: out }, { where: { ...repo, fresh: false, file: "specs/gift-cards/spec.md" } }, { documents: ["brief.md", "notes of May.md"], docsDir: "~/work/acme/docs" }, { wsName: "my.app v2.0 (old)" }, { inRepoFlag: true }]) {
      assert.equal(typedIn(framed(idea, more)), idea, JSON.stringify([idea.slice(0, 40), more]));
      // As a program may keep it that turns each new line into two signs.
      const crlf = framed(idea, more).replace(/\r?\n/g, "\r\n");
      assert.equal(typedIn(crlf), idea.replace(/\r?\n/g, "\r\n"), "CRLF");
    }
    assert.equal(typedIn(framed(`  \n${idea}\n \n`)), idea, "only its blank ends are gone, as specTask() takes them");
  }
});

test("only at the very start, and only the whole frame: a person's own words stay as they are", () => {
  const task = framed(IDEA), head = task.slice(0, task.indexOf("\n"));
  for (const [what, text] of [
    ["quoted in the middle of a message", `Why does my agent get this?\n\n${task}`],
    ["a space in front", ` ${task}`],
    ["the first sentence alone", head],
    ["the sentence and the quote, with nothing of the Mac's behind", `${head}\n\n> ${IDEA}`],
    ["a paragraph of the person's own behind the quote", `${head}\n\n> ${IDEA}\n\nPlease be quick.`],
    ["no empty line before the Mac's paragraph", `${head}\n\n> ${IDEA}\nWhere: the repo shop.`],
    ["no quote at all", `${head}\n\n${IDEA}\n\nWhere: the repo shop.`],
    ["another sentence", `Shape this feature into a spec with the spec skill, please:\n\n> ${IDEA}\n\nWhere: the repo shop.`],
    ["words behind the first sentence", `${head} And hurry.\n\n> ${IDEA}\n\nWhere: the repo shop.`],
    ["nothing", ""],
  ]) assert.equal(typedIn(text), null, what);
  assert.equal(typedIn(undefined), null);
  assert.equal(typedLine("Shape this feature into a spec with the spec skill, for me"), null);
  assert.equal(typedLine(`Look at this: ${clean(framed(IDEA), 400)}`), null);
  assert.equal(typedLine(null), null);
});

// The Mac's last sentence ends the message. A person who pasted such a task and wrote behind it sent more than the idea, and
// a row that showed the idea alone would hide what the agent was told.
test("only when the message ends as specTask() ends: with anything behind it, all of it is shown", () => {
  for (const more of [{}, { where: out }, { where: { ...repo, fresh: false, file: "docs/specs/gift/spec.md" } }, { documents: ["brief.md"], docsDir: "~/work/acme/docs" }, { inRepoFlag: true }]) {
    const task = framed(IDEA, more);
    assert.ok(task.endsWith("` and stop: I accept it in Specs."), "specTask() ends as startwords.js knows it: they change together");
    assert.equal(typedIn(`${task}\n`), IDEA, "a new line behind it is nobody's words");
    assert.equal(typedIn(`${task.replace(/\n/g, "\r\n")}\r\n`), IDEA);
    for (const own of ["\n\nThis is what I sent yesterday. Do NOT start it.", "\nAnd stop at the first question", " Please."]) assert.equal(typedIn(task + own), null, own);
  }
  const head = framed(IDEA).split("\n")[0];
  assert.equal(typedIn(`${head}\n\n> ${IDEA}\n\nDocuments: none yet, I'll write them`), null);
});

test("with a person's words between the Mac's paragraphs, all of it is shown", () => {
  for (const more of [{}, { where: out }, { documents: ["brief.md"], docsDir: "~/work/acme/docs" }, { inRepoFlag: true }]) {
    const task = framed(IDEA, more), in_ = (before, own) => task.replace(before, () => `\n\n${own}${before}`);
    for (const [what, text] of [
      ["a paragraph in front of the last", in_("\n\nStart it", "MINE")],
      ["a paragraph in front of Where", in_("\n\nWhere:", "MINE")],
      ["two tasks in one message", `${task}\n\n${framed("The second idea", more)}`],
      ["words behind that end as the Mac's do", `${task}\n\nYou wrote \`x\` and stop: I accept it in Specs.`],
      ["a line under the last paragraph that ends as the Mac's do", `${task}\nYou wrote \`x\` and stop: I accept it in Specs.`],
    ]) {
      assert.equal(typedIn(text), null, `${what}: ${JSON.stringify(more)}`);
      assert.equal(typedIn(text.replace(/\n/g, "\r\n")), null, `${what}, CRLF`);
    }
  }
});

// A spec that Herdr's window started with documents names their folder, and that folder may itself hold " Documents", as
// iCloud Drive's does: a line that's cut inside that word has not begun another paragraph there.
test("a title never shows a piece of the documents' folder, wherever it's cut", () => {
  for (const docsDir of ["~/Library/Mobile Documents/com~apple~CloudDocs/acme/docs", "~/My Documents/acme/docs", "~/Notes (old)/My Documents/docs"]) {
    for (const idea of [IDEA, "x".repeat(87), "See the notes (in ~/.herdr) first"]) {
      const whole = framed(idea, { documents: ["brief.md"], docsDir });
      for (let max = 80; max <= whole.length; max++) {
        const line = clean(whole, max), title = (typedLine(line) ?? line).replace(/…$/, ""), is = idea.startsWith(title) ? "" : title.replace(idea, ""); // beyond the idea
        assert.ok(!/\(in |Library|Mobile|My Doc|Notes \(old/.test(is), `${max}: ${JSON.stringify(is)}`);
      }
    }
  }
  // An idea with a bracket that never closes doesn't hide where the Mac's own paragraph begins.
  const open = "Fix the path (in ~/app";
  for (let max = 200; max <= 400; max++) assert.ok(!/\.herdr|spec\/gift|\/srv/.test(typedLine(clean(framed(open), max))), `${max}`);
});

// Ideas whose own words read like a paragraph of the Mac's.
const LIKE = [
  "Add a Documents: line to the order page, so a customer sees which papers come with the parcel, and can load each of them as a file from there",
  "The footer says Where: the repo and that's wrong. It should say where the shop is, with its street, its town and the hours it's open on each day",
  "The footer says Where: out of the repos, and that's wrong. It should say where the shop is, with its street, its town and the hours it's open",
  "Say that they should Start it with `herdr-ws-spec spec new and then a title, which the page shows to everybody who comes by, at any hour",
];
const PLACES = [{}, { where: out }, { where: { ...repo, fresh: false, file: "docs/specs/gift/spec.md" } }, { documents: ["brief.md"], docsDir: "~/work/acme/docs" }];

test("a cut title keeps the idea's own words that read like the Mac's paragraphs", () => {
  for (const idea of LIKE) for (const more of PLACES) {
    const whole = framed(idea, more), at = (max) => clean(whole, max), stood = (line) => line.slice(line.indexOf(": > ") + 4);
    assert.equal(typedLine(at(240)), stood(at(240)), "as History keeps it");
    // Every cut well behind the words that read like the Mac's, up to the idea's end.
    const from = whole.indexOf(idea) + idea.search(/Documents:|Where:|Start it/) + 70;
    for (let max = from; max < whole.indexOf(idea) + idea.length; max++) assert.equal(typedLine(at(max)).replace(/…$/, "").trimEnd(), stood(at(max)).replace(/…$/, "").trimEnd(), `${max}: ${idea.slice(0, 30)}`);
    assert.equal(typedLine(at(9999)), idea, "and whole");
  }
});

test("the idea ends at the Mac's paragraph, the last one, also when the idea holds a whole task of its own", () => {
  const inner = framed("an inner idea", { where: { ...repo, path: "~/inner", branch: "spec/inner" } });
  assert.equal(typedLine(clean(framed(inner), 9999)), clean(inner, 9999).replace(/(^| )>(?= |$)/g, "$1").replace(/ +/g, " "));
});

// Names may hold blanks, commas and dots. Wherever the line is cut, no folder and no branch.
test("no folder or branch at any cut, whatever the repo, the workspace and the documents are called", () => {
  const odd = [{ where: { ...repo, repo: "my shop, v2. old" } }, { where: { ...repo, repo: "my shop", fresh: false } }, { where: out, wsName: "Acme v2. The new one" },
    { documents: ["notes of May, final.md".replace(",", ""), "brief.md"], docsDir: "~/work/acme/docs" }, { documents: ["README"], docsDir: "~/work/acme/docs" }];
  for (const more of odd) for (const idea of [IDEA, ...LIKE]) {
    const whole = framed(idea, more);
    for (let max = 60; max <= whole.length; max++) {
      const line = clean(whole, max), is = typedLine(line) ?? line;
      assert.ok(!/\/srv|\.herdr|spec\/gift|spec-gift|work\/acme/.test(is), `${max}: ${JSON.stringify(is)}`);
    }
  }
});

// History keeps a first message on one line and cuts it. Whatever the length, nothing of the Mac's words behind the idea, and
// above all not the worktree's folder or branch.
test("a title, cut at every length: the idea, or its beginning, and nothing of what the Mac put behind it", () => {
  const ideas = [IDEA, "Gift cards\n\n- one\n- two", "x".repeat(20), "Gift cards that run out a year after they were bought, with a mail a week before"];
  const places = [{}, { where: out }, { documents: ["brief.md"], docsDir: "~/work/acme/docs" }];
  for (const idea of ideas) {
    for (const more of places) {
      const whole = framed(idea, more), line = idea.replace(/\s+/g, " ");
      for (let max = 80; max <= clean(whole, 9999).length + 1; max++) {
        const is = typedLine(clean(whole, max));
        if (is === null) { assert.ok(max < 130, `${max}: not seen as the frame`); continue; }
        const bare = is.replace(/…$/, "").trimEnd();
        // The first letters of a paragraph that was cut can't be told from the idea's own: six of them may stay.
        const spare = bare.length > line.length ? bare.slice(line.length) : "";
        assert.ok(line.startsWith(bare.slice(0, line.length)) && spare.length <= 7, `${max}: ${JSON.stringify(is)}`);
        assert.ok(!/worktree|spec\/|\/srv|\.herdr|herdr-ws|Start it|Documents:/.test(is), `${max}: ${JSON.stringify(is)}`);
        if (max > line.length + 200) assert.equal(is, line, `${max}`);
      }
    }
  }
  assert.equal(typedLine(clean(framed("Add a Documents: section to the help, please"), 2000)), "Add a Documents: section to the help, please");
});

// --- another agent's work, handed on ---

const FIRST = { name: "Kitchen (Claude Code): the list", program: "Claude Code", address: "t1b", file: "/srv/ann/My Projects/x/1.jsonl", cwd: "/srv/ann/My Projects/shop" };
const FRAMES = { "a hand-off": handoffPrompt, "a second opinion": secondOpinionPrompt };
const NOTHING = {
  "a hand-off": "Inspect the referenced session above as context, summarize where things stand, and wait for my next instruction.",
  "a second opinion": "What to double-check: its recent work. Find what it changed or decided and why, and check that against the code.",
};
for (const [name, frame] of Object.entries(FRAMES)) {
  test(`${name} to another agent gives back what was typed, whatever's known of the first one, and the Mac's one sentence where nothing was`, () => {
    const typed = [...IDEAS.filter((t) => !t.includes("\r")), "- Working folder: mine\n\n- Transcript: too", "What to double-check:\nall\n\nChallenge its assumptions. Then stop.", handoffPrompt(FIRST, "one"), secondOpinionPrompt(FIRST, "two"), framed(IDEA)];
    for (const drop of [[], ["address"], ["file"], ["cwd"], ["address", "file"], ["file", "cwd"], ["address", "file", "cwd"]]) {
      const of = Object.fromEntries(Object.entries(FIRST).filter(([k]) => !drop.includes(k)));
      for (const t of typed) {
        assert.equal(typedIn(frame(of, `  ${t}\n`)), t, `${drop}: ${t.slice(0, 50)}`);
        assert.equal(typedIn(frame(of, t).replace(/\n/g, "\r\n")).replace(/\r/g, ""), t, "CRLF");
      }
      assert.equal(typedIn(frame(of, " \n")), NOTHING[name]);
    }
  });
  test(`${name}: only from its very start, and a message that isn't the whole frame keeps its words`, () => {
    const whole = frame(FIRST, "Look at it");
    for (const t of [`Look: ${whole}`, `\n${whole}`, whole.replace("- Agent: ", "- Agents: "), whole.split("\n")[0], whole.split("\n").slice(0, 3).join("\n")]) assert.equal(typedIn(t), null, t.slice(0, 60));
  });
  test(`${name}: a title shows no path, wherever it's cut, and nothing of the first agent`, () => {
    const whole = frame(FIRST, "Look at it");
    for (let max = 120; max <= 1600; max += 7) assert.ok(/^(Context from another agent in Herdr|You're giving a second opinion on another agent's work in Herdr)…$/.test(typedLine(clean(whole, max))), `${max}`);
    assert.equal(typedLine(clean(`Look: ${whole}`, 240)), null);
  });
}
test("a second opinion: what to do when its report is refused, and one from before that sentence reads as it did", () => {
  const whole = secondOpinionPrompt(FIRST, "Look at it"), lines = whole.split("\n"), at = lines.findIndex((l) => l.startsWith("hc send t1b "));
  assert.match(lines[at + 1], /refused.*nothing was sent.*never --force.*send it again/);
  assert.equal(lines[at + 2], "Then stop: don't wait for an answer.");
  const old = lines.filter((_, i) => i !== at + 1).join("\n");
  assert.deepEqual([typedIn(whole), typedIn(old)], ["Look at it", "Look at it"]);
  assert.ok(!secondOpinionPrompt({ ...FIRST, address: null }, "x").includes("--force"), "nobody to send to");
});
test("a second opinion with a person's words behind the Mac's: all of it is shown", () => {
  const whole = secondOpinionPrompt(FIRST, "Look at it");
  for (const t of [`${whole}\n\nNot now.`, `${whole} Not now.`, whole.replace("\n\nWhen you're done", "\n\nBe quick.\n\nWhen you're done")]) assert.equal(typedIn(t), null, t.slice(-60));
});

// --- the four agents' own files ---

const AT = Date.parse("2026-12-29T10:00:00.000Z"), T = new Date(AT).toISOString();
const claude = (content) => ({ parentUuid: null, isSidechain: false, type: "user", message: { role: "user", content }, uuid: "1bd7bf88-93eb-4e14-ad01-4dc3e40356a7", timestamp: T, userType: "external", entrypoint: "cli", sessionId: "016c4ec5-e9d4-481c-9bb4-55ee552fe17d", version: "2.1.358" });
const SAVED = {
  claude: (text) => [claude(text)],
  "claude, as pasted": (text) => [claude(`\n\n<pasted_content id="c183">\n${text}\n</pasted_content id="c183">\n`)],
  codex: (text) => [{ timestamp: T, ordinal: 12, type: "response_item", payload: { type: "message", id: "msg_01", role: "user", content: [{ type: "input_text", text }] } },
    { timestamp: T, ordinal: 13, type: "event_msg", payload: { type: "item_completed", thread_id: "01a2b537-2470-7af0-9fb6-9dbde0b82bf2", turn_id: "01a2b537-26ef-70f3-ae41-aee74ea39a1d", item: { type: "UserMessage", id: "01a2b537-29df-7753-a0b5-b974b4869f6b", content: [{ type: "text", text, text_elements: [] }] }, started_at_ms: AT, completed_at_ms: AT } }],
  agy: (text) => [{ step_index: 0, source: "USER_EXPLICIT", type: "USER_INPUT", status: "DONE", created_at: T, content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: ${T}.\n</ADDITIONAL_METADATA>` }],
  pi: (text) => [{ type: "message", id: "7382d7cd", parentId: "c32b7318", timestamp: T, message: { role: "user", content: [{ type: "text", text }], timestamp: AT } }],
};
async function read(app, text) {
  const of = app.split(",")[0], reads = await import(`../mods/ws-switcher/phone/chat${of}.js`), more = of === "claude" || of === "codex" ? await import(`../mods/ws-switcher/phone/chat${of}open.js`) : {};
  const a = { ...reads, ...more }, reader = a.newReader({ by: null, folder: null }), rows = new Rows({ tree: app === "pi" }), at = new Map();
  let pos = 0;
  for (const o of SAVED[app](text)) { const b = Buffer.from(JSON.stringify(o)); at.set(pos, b); rows.add(reader.eventsOf(a.kindOf(b), b, pos) ?? []); pos += b.length + 1; }
  return { rows, c: { rows, agent: a, file: { bytes: async (from) => at.get(from), lineAt: async (p) => at.get(p.pos ?? p) } } };
}

for (const app of Object.keys(SAVED)) {
  test(`${app}: its own file shows the idea alone, and the unread message finds its row`, async () => {
    for (const idea of [IDEA, "Gift cards\n\n- one\n- two"]) {
      const { rows } = await read(app, framed(idea)), [me, ...rest] = rows.rows;
      assert.deepEqual([me.k, me.text, me.more, rest], ["me", idea, 0, []]);
      assert.ok(!/spec skill|worktree|spec\/gift/.test(JSON.stringify(rows.rows)), "none of the Mac's words in a row");
      assert.deepEqual(came(rows, [{ n: "p.1", text: idea, more: 0, at: AT }]), { "p.1": me.id });
    }
    const long = "gift ".repeat(12000).trim(), { rows, c } = await read(app, framed(long)), me = rows.rows[0];
    assert.deepEqual([me.k, me.more + me.text.length, me.text.startsWith("gift gift")], ["me", long.length, true]);
    assert.equal(await writtenOf(c, rows.found(me.id)), long, "the whole of a long one too");
    const own = `${framed(IDEA)}\n\nAnd this is mine.`.replace(/^/, "Look: "), other = (await read(app, own)).rows.rows[0];
    assert.equal(other.text, own, "a person's own message keeps the words");
    const behind = `${framed(IDEA)}\n\nThis is what I sent yesterday. Do NOT start it.`, all = (await read(app, behind)).rows.rows[0];
    assert.equal(all.text, behind, "also with words of their own behind a pasted task");
  });
}

for (const [name, frame] of Object.entries(FRAMES)) for (const app of Object.keys(SAVED)) {
  test(`${app}, ${name}: its own file shows what was typed, the unread message finds its row, and no path is in a row`, async () => {
    for (const typed of [IDEA, "Gift cards\n\n- one\n- two", ""]) {
      const { rows } = await read(app, frame(FIRST, typed)), [me, ...rest] = rows.rows;
      assert.deepEqual([me.k, me.text, me.more, rest], ["me", typed || NOTHING[name], 0, []]);
      assert.ok(!/srv|My Projects|hc read|t1b/.test(JSON.stringify(rows.rows)));
      if (typed) assert.deepEqual(came(rows, [{ n: "p.1", text: ` ${typed}\n`, more: 0, at: AT }]), { "p.1": me.id });
    }
    const long = "gift ".repeat(12000).trim(), { rows, c } = await read(app, frame(FIRST, long)), me = rows.rows[0];
    assert.equal(await writtenOf(c, rows.found(me.id)), long, "the whole of a long one too");
  });
}

test("Claude's own queue shows the idea while the message waits", () => {
  const rows = new Rows({});
  rows.add([{ e: "queue", op: "enqueue", text: framed(IDEA), pos: 0, i: 0, at: AT }]);
  assert.deepEqual(rows.unread.map((u) => u.text), [IDEA]);
});

// --- History and the chat's title, out of a real file ---

test("History's title and first words, and the chat's title, are the idea; no folder of a worktree is in them", { skip: process.platform !== "darwin" && "a Mac's" }, async () => {
  const h = home(), engine = await new StandIn(`${h}/e.sock`).open(), id = "10000000-0000-4000-8000-000000000001", cwd = `${h}/work/acme`;
  const file = `${h}/.claude/projects/${cwd.replace(/[^A-Za-z0-9]/g, "-")}/${id}.jsonl`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const idea = "Gift cards that run out after a year", task = framed(idea, { where: { ...repo, path: `${h}/.herdr/worktrees/shop/spec-gift-cards` } });
  fs.writeFileSync(file, `${JSON.stringify({ ...claude(task), cwd, sessionId: id, timestamp: new Date(Date.now() - 2000).toISOString() })}\n`);
  const m = mac(h, { chat: "real" }), l = m.line();
  try {
    const chat = await until(async () => { const c = await m.ask(l, "chat", { conv: `claude:${id}`, ws: undefined }); return c.rows?.some((r) => r.k === "me") ? c : null; }, 8000);
    assert.equal(chat.title, idea);
    assert.equal(chat.rows.find((r) => r.k === "me").text, idea);
    let said = null;
    const list = await until(async () => { said = await m.ask(l, "history", { ws: undefined }, ANN); return said.list?.length ? said : null; }, 8000).catch((e) => { throw new Error(`${e.message}: ${JSON.stringify(said)}`); });
    assert.equal(list.list[0].title, idea);
    assert.ok(!/worktrees|spec\/gift-cards|Shape this/.test(JSON.stringify(list.list) + JSON.stringify(chat)), "nothing of the Mac's words");
  } finally { l.end(); m.reads.stop(); await engine.close(); fs.rmSync(h, { recursive: true, force: true }); }
});
