// Who writes the lists of checks and pull requests says when (putawayfacts.js listTimes): the background runner in its
// state.json, a window that runs the automations itself in shared, and a window that copies the runner's state, as it is.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { put, until, wait } from "./phone-away-world.mjs";
import { open } from "../scripts/drive.mjs";

const RUNNER = fileURLToPath(new URL("../mods/ws-switcher/runner", import.meta.url));
const nightly = (check) => `---\nwhen: "daily 09:00"\ncheck: ${check}\n---\nDo it.\n`;
const now = new Date("2026-12-28T10:00:00").getTime();

describe("when the lists were written", { skip: process.platform === "win32" }, () => {
  // A runner process on a made-up HOME with one check. state: its state.json from last time.
  const runner = (t, state) => {
    const h = fs.mkdtempSync(path.join(os.tmpdir(), "away-runner-")), ws = `${h}/.herdr/workspaces/acme`;
    console.log(`a made-up HOME: ${h}`);
    put(`${ws}/workspace.jsonc`, { name: "Acme", root: `${h}/work/acme` });
    put(`${ws}/automations/nightly.md`, nightly("test -f x"));
    put(`${h}/.herdr/runner/switch`, "on\n");
    if (state) put(`${h}/.herdr/runner/state.json`, state);
    for (const n of ["hc", "gh", "herdr-app", "herdr-ws-notify", "trash", "gio"]) { put(`${h}/bin/${n}`, "#!/bin/sh\nexit 1\n"); fs.chmodSync(`${h}/bin/${n}`, 0o755); }
    const child = spawn(process.execPath, ["--import", `${RUNNER}/register.js`, `${RUNNER}/main.js`], { cwd: h, env: { HOME: h, PATH: `${h}/bin:/usr/bin:/bin`, HERDR_APP_HOME: `${h}/app` }, stdio: "ignore" });
    const gone = new Promise((done) => child.on("exit", done));
    t.after(async () => { child.kill(); await gone; fs.rmSync(h, { recursive: true, force: true }); });
    // What it wrote itself (its first beat has a rev; what was there before has none).
    const read = () => { try { const s = JSON.parse(fs.readFileSync(`${h}/.herdr/runner/state.json`, "utf8")); return s.rev ? s : null; } catch { return null; } };
    const listed = (check) => until(() => read()?.automations?.acme?.[0]?.check === check && read(), 30000);
    // A check is changed, until it's listed. macOS tells the runner nothing of what's saved right after its watch began, and then only its look each minute
    // (poll.js) finds it: so it's saved again each second.
    const edited = async (check) => { const save = () => put(`${ws}/automations/nightly.md`, nightly(check)), again = setInterval(save, 1000); save(); try { return await listed(check); } finally { clearInterval(again); } };
    return { listed, edited };
  };

  test("the background runner says it when it starts, and again for a check that changed", async (t) => {
    const began = Date.now(), r = runner(t);
    const first = await r.listed("test -f x");
    assert.ok(first.automationsAt >= began && first.prsAt >= began, `${first.automationsAt} ${first.prsAt}`);
    await wait(50);
    const edited = Date.now();
    const next = await r.edited("test -f y");
    assert.ok(next.automationsAt >= edited);
    assert.equal(next.prsAt, first.prsAt, "a list that didn't change gets no new time");
  });

  // The clock was a day ahead when it last wrote, and has been set right since.
  test("a runner that starts anew counts on from its last times, never earlier; one that is no number counts as none", async (t) => {
    const ahead = Date.now() + 86400e3, began = Date.now();
    for (const [at, other] of [["automationsAt", "prsAt"], ["prsAt", "automationsAt"]]) {
      const r = runner(t, { [at]: ahead, [other]: "soon" });
      const first = await r.listed("test -f x");
      assert.ok(first[at] > ahead && first[at] < ahead + 100, `${at} ${first[at] - ahead}`);
      assert.ok(first[other] >= began && first[other] < ahead, `${other} ${first[other]}`);
      if (at !== "automationsAt") continue;
      const next = await r.edited("test -f y");
      assert.ok(next.automationsAt > first.automationsAt && next.automationsAt < ahead + 100, String(next.automationsAt - ahead));
    }
  });

  // Needs you with no runner: the window reads and writes the lists itself. A row is put away, then what it says changes.
  const putAway = async (files, row) => {
    const s = await open("ws-inbox", { workspace: "acme", state: { keep: true, now, files: { "~/.herdr/runner/switch": "off\n", ...files } } });
    const pr = s.host.state.github.repos["acme/api"].prs[0];
    pr.reviewDecision = "CHANGES_REQUESTED";
    const go = async (sec) => { for (let i = 0; i < sec; i++) await s.wait(1000); };
    const id = () => s.controls.map((c) => c.id).find((x) => row.test(x));
    await go(75);
    return { s, pr, go, id, async away() {
      assert.ok(id(), s.text);
      await s.right(id());
      await s.press("inbox-away-later");
      await go(5);
      assert.equal(id(), undefined, "put away");
    } };
  };

  test("a check that changes after the clock was set back shows again, put away before it", async () => {
    const FILE = "~/.herdr/workspaces/acme/automations/nightly.md", AT = "workspaces.automations.at";
    const { s, go, id, away } = await putAway({ [FILE]: nightly("test -f one"),
      "~/.herdr/runner/automations.json": JSON.stringify({ runs: [{ id: "r1", ws: "acme", name: "nightly", status: "waiting", at: now - 3600e3, kind: "claude" }], allowed: {} }) }, /^inbox-allow-run:/);
    await away();
    const was = s.shared(AT);
    await go(70);
    assert.equal(s.shared(AT), was, "a list that didn't change gets no new time");
    s.host.now -= 1200e3;
    for (const e of s.host.events) e.due -= 1200e3;
    s.host.files.write(s.host.full(FILE), nightly("test -f two"));
    await go(30);
    assert.ok(s.shared(AT) > was && s.shared(AT) < was + 100, String(s.shared(AT) - was));
    assert.ok(id(), s.text);
  });

  // The last time written is ahead of the clock: what a writer finds once the clock was set back. (With the clock
  // itself set back a window reads no pull request until it has caught up.)
  test("a pull request that changes while the last time written is ahead of the clock shows again", async () => {
    const AT = "workspaces.prs.at";
    const { s, pr, go, id, away } = await putAway({}, /^inbox-prs-prn:.*:12$/);
    s.host.sharedKeys.set(AT, s.host.now + 1200e3);
    await go(1);
    await away();
    const was = s.shared(AT);
    Object.assign(pr, { reviewDecision: "", mergeable: "CONFLICTING" });
    await go(90);
    assert.equal(Object.values(s.shared("workspaces.prs"))[0].label, "Conflicts");
    assert.ok(s.shared(AT) > was && s.shared(AT) < was + 100, String(s.shared(AT) - was));
    assert.ok(id(), s.text);
  });

  test("a window that runs the automations says it, also for the lists it kept from last time and finds the same", async () => {
    const files = { "~/.herdr/workspaces/acme/automations/nightly.md": nightly("test -f x") };
    const first = await open("ws-switcher", { state: { keep: true, now, files } });
    for (let i = 0; i < 4; i++) await first.wait(2000);
    const kept = Object.fromEntries(["workspaces.automations", "workspaces.automations.global", "workspaces.automation.runs"].map((k) => [k, first.shared(k)]));
    assert.ok(first.shared("workspaces.automations.at") >= now);
    assert.ok(first.shared("workspaces.prs.at") >= now);
    // Herdr opens hours later with what it kept: the same lists, read again, are as new as the read.
    const later = now + 8 * 3600e3;
    const s = await open("ws-switcher", { state: { keep: true, now: later, files, shared: { ...kept, "workspaces.automations.at": now, "workspaces.prs.at": now } } });
    for (let i = 0; i < 4; i++) await s.wait(2000);
    assert.ok(s.shared("workspaces.automations.at") >= later, String(s.shared("workspaces.automations.at") - later));
    assert.ok(s.shared("workspaces.prs.at") >= later);
  });

  test("a window that copies the runner's state copies when the lists were written, and says none where it doesn't", async () => {
    const state = (more) => JSON.stringify({ rev: 1, runs: [], automations: { acme: [] }, global: [], prs: {}, github: {}, ...more });
    for (const [more, want] of [[{ automationsAt: now - 5000, prsAt: now - 4000 }, [now - 5000, now - 4000]], [{}, [null, null]]]) {
      const s = await open("ws-switcher", { state: { keep: true, now, files: { "~/.herdr/runner/switch": "on\n", "~/.herdr/runner/alive": JSON.stringify({ at: now + 5000, pid: 1, rev: 1 }), "~/.herdr/runner/state.json": state(more) },
        shared: { "workspaces.automations.at": now - 9000, "workspaces.prs.at": now - 9000 } } });
      for (let i = 0; i < 4; i++) await s.wait(1000);
      assert.deepEqual([s.shared("workspaces.automations.at") ?? null, s.shared("workspaces.prs.at") ?? null], want);
    }
  });
});
