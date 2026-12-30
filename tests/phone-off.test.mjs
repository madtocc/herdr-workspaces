// Which workspaces are off for phones, as whoever does what a phone asked reads it (phone/phoneoff.js): the same as the part for
// phones has it (book.js), whatever the two files say, and every one off when they can't be read.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { Book } from "../mods/ws-switcher/phone/book.js";
import { offNow } from "../mods/ws-switcher/phone/phoneoff.js";

const exec = (cmd, args, o = {}) => new Promise((r) => execFile(cmd, args, o, (e, stdout, stderr) => r({ code: e ? e.code || 1 : 0, stdout, stderr })));
const IDS = ["acme", "blog", "Café"];
function made(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "phone-off-")), dir = `${home}/.herdr/phone`;
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  for (const id of IDS) { fs.mkdirSync(`${home}/.herdr/workspaces/${id}`, { recursive: true }); fs.writeFileSync(`${home}/.herdr/workspaces/${id}/workspace.jsonc`, JSON.stringify({ name: id, root: `${home}/work/${id}` })); }
  return { home, dir };
}
// What the files say, and what's off then.
const CASES = [
  ["no file at all", null, null, []],
  ["one is off", '{"v":1,"off":["blog"]}', null, ["blog"]],
  ["its id in other letters", JSON.stringify({ off: ["ACME", "cafe\u0301"] }), null, ["acme", "Café"]],
  ["none is named, and none was off", '{"awake":true}', '{"off":[],"marks":{}}', []],
  ["none is named, but some were off", '{"awake":true}', '{"off":["blog"],"marks":{}}', IDS],
  ["options.json is gone after a switch", null, '{"off":[],"marks":{}}', IDS],
  ["options.json isn't whole", '{"off":["bl', null, IDS],
  ["off isn't a list of ids", '{"off":[1]}', null, IDS],
  ["switched.json isn't whole, options.json is", '{"off":["blog"]}', "{", ["blog"]],
  ["switched.json isn't whole and options.json names none", "{}", "{", IDS],
];
for (const [name, options, switched, off] of CASES) test(`${name}: both read the same`, async (t) => {
  const { home, dir } = made(t);
  if (options !== null || switched !== null) fs.mkdirSync(dir, { recursive: true });
  if (options !== null) fs.writeFileSync(`${dir}/options.json`, options);
  if (switched !== null) fs.writeFileSync(`${dir}/switched.json`, switched);
  const isOff = await offNow(home, exec);
  assert.deepEqual(IDS.filter(isOff), off);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const b = new Book(dir).options().off;
  assert.deepEqual(b ? IDS.filter((id) => [...b].some((x) => x.normalize("NFC").toLowerCase() === id.normalize("NFC").toLowerCase())) : IDS, off);
});
test("a file that's there and can't be read leaves every one off", async (t) => {
  const { home, dir } = made(t);
  fs.mkdirSync(`${dir}/options.json`, { recursive: true });
  assert.deepEqual(IDS.filter(await offNow(home, exec)), IDS);
  fs.rmdirSync(`${dir}/options.json`);
  fs.symlinkSync("/nowhere/at/all", `${dir}/options.json`);
  assert.deepEqual(IDS.filter(await offNow(home, exec)), IDS);
  assert.deepEqual(IDS.filter(await offNow(home, async () => { throw new Error("no"); })), IDS);
});
