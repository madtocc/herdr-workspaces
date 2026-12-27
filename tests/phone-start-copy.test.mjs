// The copy of the package that answers phones (phone/install.js): what's in it, that a change of any of it is seen, and an
// update by an updater from before, whose list has none of what a start needs. A made-up home, and what launchd does by hand.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { START, Updates, install } from "../mods/ws-switcher/phone/install.js";

const MODS = fileURLToPath(new URL("../mods", import.meta.url)), OTHERS = ["ws-history", "ws-new-menu"];
const homes = [];
after(() => { for (const h of homes) fs.rmSync(h, { recursive: true, force: true }); });
async function made() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "copy-"))), dir = `${home}/.herdr/phone`, mod = `${home}/pack/ws-switcher`;
  homes.push(home);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (const m of ["ws-switcher", ...OTHERS]) fs.cpSync(`${MODS}/${m}`, `${home}/pack/${m}`, { recursive: true });
  const { hash } = await install(mod, dir);
  const env = { HOME: home, USER: os.userInfo().username, TMPDIR: home, PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin` };
  fs.writeFileSync(`${dir}/standin.json`, "{}");
  return { home, dir, mod, hash, at: `${dir}/app/${hash}`, run: (...a) => spawnSync(a[0], a.slice(1), { env, encoding: "utf8", timeout: 30000 }) };
}
const selftest = (w) => w.run(process.execPath, `${w.at}/phone/main.js`, "--selftest");

test("a copy has what a start and what the alerts need, and works", async () => {
  const w = await made();
  for (const n of [...START, "menu/hidefacts.js", "menu/modelfacts.js", "menu/knobs.js", "history/scan.js", "vaultfacts.js", "vault/cli.js", "vault/store.js", "phone/start.js", "phone/startsig.js", "phone/picput.js", "phone/goeson.js", "phone/alerts.js", "phone/alertawake.js", "phone/guard.js"]) assert.ok(fs.existsSync(`${w.at}/${n}`), n);
  assert.equal(selftest(w).stdout.trim(), "ok");
});

test("a change of any mod it's made from is seen at the next look", async () => {
  const w = await made(), u = new Updates({ dir: w.dir, node: process.execPath }), had = u.hash(w.mod);
  assert.equal(had, w.hash);
  for (const f of ["ws-new-menu/modelfacts.js", "ws-history/histfacts.js", "ws-switcher/asksfacts.js"]) {
    const was = u.hash(w.mod);
    fs.appendFileSync(`${w.home}/pack/${f}`, "\n// changed\n");
    assert.notEqual(u.hash(w.mod), was, f);
  }
});

test("copied by an updater that knew none of a start's files, it brings the rest by itself", async () => {
  const w = await made();
  for (const n of START) fs.rmSync(`${w.at}/${n}`);
  assert.equal(selftest(w).stdout.trim(), "ok");
  fs.writeFileSync(`${w.dir}/switch`, "on\n");
  const r = w.run("/bin/sh", `${w.dir}/serve`);
  assert.equal(r.status, 3, r.stdout + r.stderr); // launchd starts it again
  assert.ok(START.every((n) => fs.existsSync(`${w.dir}/app/current/${n}`)));
  assert.equal(selftest(w).stdout.trim(), "ok");
});

test("switched off it brings nothing and ends, and one that only misses some files isn't used", async () => {
  const w = await made();
  for (const n of START) fs.rmSync(`${w.at}/${n}`);
  fs.writeFileSync(`${w.dir}/switch`, "off\n");
  assert.equal(w.run("/bin/sh", `${w.dir}/serve`).status, 0);
  assert.ok(!fs.existsSync(`${w.at}/${START[0]}`));
  fs.copyFileSync(`${w.mod}/${START[0]}`, `${w.at}/${START[0]}`);
  assert.notEqual(selftest(w).status, 0);
});
