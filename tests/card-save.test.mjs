// Save in a card's dialog after the file changed under it: a phone's step under ## To try (and an agent's Slices row)
// isn't written over. The dialog tests run on drive.mjs's stand-in home, in memory: nothing real is touched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bodyToSave } from "../mods/ws-board/slicefacts.js";
import { withToTry, withFailed, withoutFailed } from "../mods/ws-board/inboxfacts.js";
import { open } from "../scripts/drive.mjs";

const DAY = "2026-12-27";
const PICS = ["~/.herdr/phone/pictures/a/1.jpg", "~/.herdr/phone/pictures/a/2.jpg"];
const STEPS = "## To try\n\n- [ ] Open the page\n- [ ] Pull the list down\n  - on the small phone too";
const CARD = `Sign-in page.\n\n${STEPS}\n\n## Notes\n\nNone yet.`; // a body, as the dialog holds it
const TICKED = withToTry(CARD, 0, true);
const FAILED = withFailed(CARD, 1, { day: DAY, said: "it stays empty", pics: PICS });
const word = (s) => s.replace("Sign-in page.", "The sign-in page.");
const save = (opened, edited, current) => bodyToSave({ opened, edited, current });
// Where a section is taken or put at the very end, empty lines may stay there: the card is written without them.
const written = (...a) => { const r = save(...a); return r.body === undefined ? r : { body: r.body.trimEnd() }; };

test("a step the phone ticked, said didn't work, or took back stays when the Notes are saved", () => {
  for (const [name, opened, current] of [["ticked", CARD, TICKED], ["didn't work", CARD, FAILED], ["taken back", FAILED, withoutFailed(FAILED, 1)], ["ticked over", FAILED, withToTry(FAILED, 1, true)]]) {
    assert.notEqual(current, opened, name);
    assert.deepEqual(save(opened, word(opened), current), { body: word(current) }, name);
  }
});

test("the section where it ends the card, and one the file holds twice", () => {
  const last = `Sign-in page.\n\n${STEPS}`;
  assert.deepEqual(save(last, word(last), withToTry(last, 0, true)), { body: word(withToTry(last, 0, true)) });
  const twice = `${CARD}\n\n## To try\n- [ ] Once more`;
  assert.deepEqual(save(twice, word(twice), withToTry(twice, 2, true)), { body: word(withToTry(twice, 2, true)) });
  const [head, notes] = [CARD.slice(0, CARD.indexOf("## Notes")), CARD.slice(CARD.indexOf("## Notes"))];
  assert.deepEqual(save(CARD, word(CARD), twice), { body: word(`${head}## To try\n- [ ] Once more\n\n${notes}`) }, "a second one added: with the first");
  assert.deepEqual(written(twice, word(twice), CARD), { body: word(CARD) }, "the second one gone");
});

test("a section added or gone meanwhile", () => {
  const without = "Sign-in page.\n\n## Notes\n\nNone yet.";
  assert.deepEqual(save(without, word(without), CARD), { body: word(CARD) }, "added, before the heading the file has behind it");
  const plain = "Sign-in page.";
  assert.deepEqual(save(plain, word(plain), `${plain}\n\n${STEPS}`), { body: word(`${plain}\n\n${STEPS}`) }, "added at the end");
  assert.deepEqual(save(CARD, word(CARD), without), { body: word(without) }, "gone");
  assert.deepEqual(written(`${plain}\n\n${STEPS}`, word(`${plain}\n\n${STEPS}`), plain), { body: word(plain) }, "gone from the end");
});

test("headings the person renamed", () => {
  const renamed = (s) => s.replace("## Notes", "## Details");
  assert.deepEqual(save(CARD, renamed(CARD), TICKED), { body: renamed(TICKED) }, "the one behind the steps: they're the file's");
  const other = CARD.replace("## To try", "## To check");
  assert.deepEqual(save(CARD, other, CARD), { body: other }, "the steps' own, the file as it was: the person's");
  assert.deepEqual(save(CARD, other, TICKED), { error: "totry" }, "the steps' own, a tick meanwhile");
});

test("steps changed here and in the file: nothing is written", () => {
  const mine = CARD.replace("Open the page", "Open the sign-in page");
  assert.deepEqual(save(CARD, mine, TICKED), { error: "totry" });
  assert.deepEqual(save(CARD, mine, FAILED), { error: "totry" });
  assert.deepEqual(save(CARD, CARD.replace(`${STEPS}\n\n`, ""), TICKED), { error: "totry" }, "taken out here");
  assert.deepEqual(save(CARD, mine, CARD), { body: mine }, "the file's didn't change");
  assert.deepEqual(save(CARD, TICKED, TICKED), { body: TICKED }, "the same change on both sides");
});

test("no section, or nothing changed under the dialog: what was typed, byte for byte", () => {
  const plain = "Words.\n\n## Notes\n\nA list:\n- [ ] not a step  \n\n";
  assert.deepEqual(save(plain, `${plain}More.  \n\n`, plain), { body: `${plain}More.  \n\n` });
  for (const edited of [word(CARD), `${word(CARD)}\n\n\n`, word(CARD).replace(/\n/g, "\r\n")]) assert.deepEqual(save(CARD, edited, CARD), { body: edited });
  assert.deepEqual(save(CARD, word(CARD), `${CARD}\n`), { body: word(CARD) });
});

test("CRLF", () => {
  const crlf = (s) => s.replace(/\n/g, "\r\n");
  assert.deepEqual(save(crlf(CARD), word(crlf(CARD)), crlf(FAILED)), { body: word(crlf(FAILED)) });
  assert.deepEqual(save(crlf(CARD), word(CARD), crlf(FAILED)), { body: word(FAILED) }, "a text box that keeps no \\r");
  assert.deepEqual(save(crlf("Words.\n\nTwo."), crlf("More words.\n\nTwo."), crlf(`Words.\n\nTwo.\n\n${STEPS}`)), { body: crlf(`More words.\n\nTwo.\n\n${STEPS}`) }, "added");
});

test("the Slices table and the steps at once", () => {
  const table = (status) => `## Slices\n\n| Slice | Title | Status |\n| --- | --- | --- |\n| S1 | Schema | ${status} |`;
  const card = (status, rest = CARD) => rest.replace("## To try", `${table(status)}\n\n## To try`);
  assert.deepEqual(save(card("todo"), word(card("todo")), card("doing", FAILED)), { body: word(card("doing", FAILED)) }, "both the file's");
  const last = (status, steps = STEPS) => `Sign-in page.\n\n${steps}\n\n${table(status)}`;
  const ticked = withToTry(STEPS, 0, true);
  assert.deepEqual(written(last("todo"), word(last("todo")), last("doing", ticked)), { body: word(last("doing", ticked)) }, "the table behind the steps");
  const myRow = card("todo").replace("Schema", "The schema");
  assert.deepEqual(save(card("todo"), myRow, card("todo", TICKED)), { body: card("todo", TICKED).replace("Schema", "The schema") }, "my table, the file's tick");
  const myStep = card("todo").replace("Open the page", "Open it");
  assert.deepEqual(save(card("todo"), myStep, card("doing")), { body: card("doing").replace("Open the page", "Open it") }, "my step, the file's row");
  assert.deepEqual(save(card("todo"), myStep, card("doing", TICKED)), { error: "totry" });
  assert.deepEqual(save(card("todo"), myRow, card("doing", TICKED)), { error: "slices" });
});

const FILE = "~/.herdr/workspaces/acme/tasks/acm-12.md";
const HEAD = "---\nid: ACM-12\ntitle: Sign-in page\nstatus: review\n---\n";
const file = (body) => `${HEAD}\n${body}\n`;
// The card's dialog opened on `opened`; then the file is written as `now`, the Notes typed as `typed`, and Save pressed.
async function saved(opened, now, typed) {
  const screen = await open("ws-board", { state: { keep: true, files: { [FILE]: file(opened) } } });
  await screen.press("card-ACM-12");
  await screen.step("the phone writes", () => screen.host.files.write(screen.host.full(FILE), file(now)));
  await screen.type("bodyInput", typed);
  await screen.press("task-save");
  return screen;
}

test("the dialog: the phone's step is kept with the person's words", async (t) => {
  const screen = await saved(CARD, FAILED, word(CARD));
  t.diagnostic(`HOME (in memory): ${screen.host.home}`);
  assert.equal(screen.file(FILE), file(word(FAILED)));
  assert.ok(!screen.controls.some((c) => c.id === "task-save"), "closed");
});

test("the dialog: steps changed here and on the phone, so it stays open with what was typed", async () => {
  const mine = CARD.replace("Open the page", "Open the sign-in page");
  const screen = await saved(CARD, TICKED, mine);
  assert.equal(screen.file(FILE), file(TICKED));
  assert.match(screen.text, /Couldn't save: ACM-12's To try steps changed while it was open: reopen it/);
  assert.ok(screen.control("task-save"));
  assert.match(screen.control("bodyInput").words, /Open the sign-in page/);
});

test("the rest of the text changed in the file and here: refused; the same on both sides, or only here, isn't", () => {
  const body = "Buy milk.\n\n## To try\n\n- [ ] Look\n\n## Slices\n\n| Slice | Status |\n|---|---|\n| S1 | todo |\n\n## Notes\n\n- one", phone = body.replace("Buy milk.", "Buy milk.\n\nThree lines from the phone.");
  assert.deepEqual(save(body, body.replace("milk", "milk and eggs"), phone), { error: "text" });
  assert.deepEqual(save("Buy milk.", "Buy eggs.", "Buy bread."), { error: "text" });
  assert.deepEqual(save(body, phone, phone), { body: phone });
  assert.deepEqual(save(body, phone, body), { body: phone });
  // Line ends and empty lines don't count.
  assert.deepEqual(written(body, body.replace("milk", "eggs"), `${body.replace("milk.\n", "milk.\n\n")}\n`.replace(/\n/g, "\r\n")), { body: body.replace("milk", "eggs") });
  // Only a step or a row edited here: the file's text stays, with them in it.
  assert.deepEqual(written(body, body.replace("- [ ] Look", "- [ ] Look twice"), phone), { body: phone.replace("- [ ] Look", "- [ ] Look twice") });
  assert.deepEqual(written(body, body.replace("S1 | todo", "S1 | done"), phone), { body: phone.replace("S1 | todo", "S1 | done") });
  assert.deepEqual(written(body, body.replace("- [ ] Look", "- [ ] Look twice").replace("S1 | todo", "S1 | done"), phone), { body: phone.replace("- [ ] Look", "- [ ] Look twice").replace("S1 | todo", "S1 | done") });
  assert.deepEqual(save(body, body.replace("- [ ] Look", "- [ ] Look twice"), phone.replace("[ ] Look", "[x] Look")), { error: "totry" });
});

test("text changed here and in the file in two places that don't touch: both are kept", () => {
  const body = `Buy milk.\n\nThen bread.\n\n${STEPS}\n\n## Notes\n\n- one`, mine = body.replace("milk", "eggs");
  // An agent logs under ## Notes, ticks a step and is done with its slice meanwhile.
  assert.deepEqual(save(body, mine, `${body}\n- two`), { body: `${mine}\n- two` });
  assert.deepEqual(save(body, mine, `${body.replace("[ ] Open", "[x] Open")}\n- two\n`), { body: `${mine.replace("[ ] Open", "[x] Open")}\n- two` });
  assert.deepEqual(save(body, `${body}\n- mine`, body.replace("milk", "eggs")), { body: `${mine}\n- mine` });
  assert.deepEqual(save(body, body.replace("- one", "- one and more"), `New first line.\n\n${body}`), { body: `New first line.\n\n${body.replace("- one", "- one and more")}` });
  // They touch: the same line, the next one, only an empty line between, both at the end.
  assert.deepEqual(save(body, mine, body.replace("milk", "bread")), { error: "text" });
  assert.deepEqual(save(body, mine, body.replace("Then bread", "Then rolls")), { error: "text" });
  assert.deepEqual(save(body, `${body}\n- mine`, `${body}\n- two`), { error: "text" });
  // Nothing of either side goes missing, whatever is changed: a line made anew, taken out, or put in.
  let n = 0, kept = 0;
  const next = (max) => (n = (n * 1103515245 + 12345) % 2147483648) % max;
  const turn = (lines, who) => { const at = next(lines.length), way = next(3), out = [...lines]; out.splice(at, way === 0 ? 0 : 1, ...(way === 2 ? [] : [`${who} ${n}`])); return { out, gone: way === 0 ? null : lines[at] }; };
  for (let i = 0; i < 20000; i++) {
    const lines = Array.from({ length: 3 + next(8) }, (_, k) => (next(4) ? `line ${k}` : "")), a = turn(lines, "mine"), b = turn(lines, "theirs"), r = save(lines.join("\n").trim(), a.out.join("\n").trim(), b.out.join("\n").trim());
    if (r.error) continue;
    const has = r.body.split("\n");
    for (const l of [...a.out, ...b.out].filter((l) => /^(mine|theirs)/.test(l))) assert.ok(has.includes(l), JSON.stringify([lines, a.out, b.out, r]));
    for (const l of lines.filter((l) => l.trim() && l !== a.gone && l !== b.gone)) assert.equal(has.filter((x) => x === l).length, 1, JSON.stringify([lines, a.out, b.out, r]));
    if (a.gone?.trim() && b.gone?.trim() && a.gone !== b.gone) for (const g of [a.gone, b.gone]) assert.ok(!has.includes(g), JSON.stringify([lines, a.out, b.out, r]));
    kept++;
  }
  assert.ok(kept > 3000, String(kept));
});

test("the dialog: its text changed here and in the file, so it stays open with what was typed", async () => {
  const theirs = CARD.replace("Sign-in page.", "Sign-in page, from the phone."), screen = await saved(CARD, theirs, word(CARD));
  assert.equal(screen.file(FILE), file(theirs));
  assert.match(screen.text, /Couldn't save: ACM-12's text changed while it was open: reopen it/);
  assert.match(screen.control("bodyInput").words, /The sign-in page/);
});
