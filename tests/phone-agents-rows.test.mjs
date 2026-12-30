// Settings > Phone, "What phones did": every press on the assistant's tasks, on always-on agents, on what they found and in their
// chats, made for real in a made-up home, and the line that comes of it.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { world, row, finding, number, BEN } from "./phone-tasks-world.mjs";
import { AlwaysChat } from "../mods/ws-switcher/phone/alwayschat.js";
import { Looked } from "../mods/ws-switcher/phone/looked.js";
import { didView, kept, thingWords } from "../mods/ws-settings/phonelists.js";

const src = (f) => fs.readFileSync(new URL(`../mods/ws-switcher/phone/${f}`, import.meta.url), "utf8");
const listIn = (f, name) => JSON.parse(new RegExp(`const ${name} = (\\[[^\\]]*\\])`).exec(src(f))[1].replace("...NEW,", ""));

test("each press has its line, with which phone and in which workspace, and nothing that was written, found or drafted", async () => {
  const reply = { key: "mail/m-t-3", text: "DRAFT hello", edited: null, newer: null };
  const w = await world({
    rows: [row("t-1", { title: "Send Acme the invoice" }), row("t-2", { title: `Answer robin@example.com about https://example.com/x and ghp_${"a1".repeat(18)}` }), row("t-3", { state: "needs", why: "reply", kind: "reply", title: "Answer Robin", ws: null }), row("t-4", { title: "x".repeat(90) })],
    bodies: { "t-3": { reply } }, findings: [finding("f-1", { title: "FOUND red" }), finding("f-2", { title: "FOUND blue" })],
  });
  try {
    const m = w.start(), file = `${w.h}/.herdr/phone/looked.json`;
    m.reads.gate.looked = new Looked({ file, homes: m.reads.homes });
    new AlwaysChat({ reads: m.reads, does: m.does, tasks: m.tasks, home: w.h });
    w.runner(true);
    const task = (id, args, phone) => m.do({ task: id, rev: w.task(id).rev, ...args }, phone), is = async (p, want = "in") => { const r = await p; assert.equal(r.is, want, JSON.stringify(r)); return r; };
    await is(task("t-1", { do: "done" }, BEN));
    await is(task("t-1", { do: "back" }));
    await is(task("t-2", { do: "away" }));
    await is(task("t-2", { do: "undo" }));
    await is(task("t-3", { do: "place", ws: "acme" }));
    await is(task("t-3", { do: "reply", key: reply.key, text: "DRAFT hello Robin", was: reply.text }));
    await is(task("t-4", { do: "done" }));
    await is(m.always({ do: "handled", finding: "f-1", rev: w.report().findings["f-1"].updated }));
    await is(m.always({ do: "snooze", finding: "f-2", rev: w.report().findings["f-2"].updated, until: Date.now() + 5 * 3600e3 }));
    await is(m.always({ do: "pause" }));
    await is(m.always({ do: "resume" }));
    const { turn } = await is(m.ask("always_say", { ws: "docs", agent: "helper", gen: "g1", act: number(), text: "CHAT how is it going?" }));
    await is(m.ask("always_unsay", { ws: "docs", agent: "helper", act: number(), turn: turn?.id ?? turn }));
    // These are none: a look, and what was refused.
    await is(m.always({ do: "seen", findings: ["f-1"] }));
    await task("t-1", { do: "done", rev: 1 });
    const text = fs.readFileSync(file, "utf8"), rows = didView([], { things: kept(text).things, now: Date.now(), most: 100 }).days.flatMap((d) => d.rows).reverse();
    assert.deepEqual(rows.map((r) => r.what), ["Marked a task done: Send Acme the invoice", "Put a done task back: Send Acme the invoice",
      "Put a task away: Answer ••• about ••• and [secret removed]", "Brought a task back: Answer ••• about ••• and [secret removed]", "Put a task in Acme: Answer Robin", "Changed a draft: Answer Robin",
      `Marked a task done: ${"x".repeat(59)}…`, "Marked something Watcher found as handled", "Snoozed something Watcher found", "Paused Watcher", "Resumed Watcher", "Wrote to Helper", "Cancelled a message to Helper"]);
    assert.equal(new Set(rows.map((r) => r.phone)).size, 2, "which phone");
    assert.ok(rows.every((r) => r.place && r.phone), JSON.stringify(rows[0]));
    for (const f of [text, m.file()]) for (const no of ["DRAFT", "CHAT", "FOUND", "robin@", "https://", "a1a1", w.h]) assert.ok(!f.includes(no), no);
  } finally { await w.close(); }
});

test("every kind of press this version knows is kept, and has words, also when nobody can tell whether it came through", () => {
  const runs = listIn("presses.js", "RUNS"), things = listIn("looked.js", "THINGS"), its = runs.filter((w) => /^(task|found|agent|chat)-|^auto$|^read$/.test(w));
  assert.ok(its.length > 14);
  for (const what of its) {
    assert.ok(things.includes(what), `${what} isn't kept`);
    if (what === "auto" || what === "read") continue; // by how, below
    const said = thingWords({ what, on: "Name", how: "Shop" }), may = thingWords({ what, on: "Name", how: "Shop", unsure: true });
    assert.ok(said?.includes("Name"), `${what} has no words`);
    assert.match(may, /^May have (marked|put|brought|changed|snoozed|asked|written|cancelled|paused|resumed|started|answered|stopped) /);
  }
  for (const how of ["run", "run-text"]) assert.match(thingWords({ what: "auto", on: "daily-review", how }), /^Ran daily-review/);
});
