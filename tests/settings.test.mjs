// Settings' pages, drawn and pressed with scripts/drive.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { open } from "../scripts/drive.mjs";
import { walk } from "../scripts/drive/elements.mjs";

const NOW = Date.UTC(2026, 11, 1, 9, 0), json = JSON.stringify;

test("Settings > Phone draws the code it asked for, and Cancel ends that code", async () => {
  const screen = await open("ws-settings", { state: {
    keep: true, now: NOW,
    files: {
      "~/.herdr/settings.jsonc": json({ experimental: { phone: true } }),
      "~/.herdr/phone/switch": "on\n", "~/.herdr/phone/phones.json": json({ phones: [] }),
      "~/.herdr/phone/state.json": json({ at: NOW, tailscale: { state: "on" }, remoteLogin: { on: true, allowed: true } }),
    },
    programs: {
      "/herdr-ws-phone code --as/": { stdout: { ok: true, id: "c1", end: NOW + 300000, rows: ["101", "010", "111"] } },
      "/herdr-ws-phone code --stop/": { stdout: { ok: true } },
    },
  } });
  const shapes = () => screen.host.shown().flatMap((v) => [...walk(v.tree)]).filter((el) => el.kind_ === "path");
  await screen.press("st-s-phone");
  assert.equal(shapes().length, 0);
  await screen.press("wsx-ph-add-act");
  // A rectangle for each run of dark squares: 2 in the first row, 1 in each of the others.
  assert.equal(shapes()[0].source_.filter(([step]) => step === "close").length, 4);
  await screen.press("wsx-ph-add-act");
  assert.equal(shapes().length, 0);
  assert.equal(screen.asked("exec", "herdr-ws-phone code --stop page").length, 1);
});

test("Settings > Phone asks for a fresh look when it's shown, each 30 seconds while it is, and never else", async () => {
  const looks = async (sw) => {
    const screen = await open("ws-settings", { state: {
      keep: true, now: NOW,
      files: {
        "~/.herdr/settings.jsonc": json({ experimental: { phone: true } }),
        "~/.herdr/phone/switch": `${sw}\n`, "~/.herdr/phone/phones.json": json({ phones: [] }),
        "~/.herdr/phone/state.json": json({ at: NOW, tailscale: { state: "on" }, remoteLogin: { on: true, allowed: true } }),
      },
      programs: { "/herdr-ws-phone look/": { stdout: { ok: true } } },
    } });
    return { screen, n: () => screen.asked("exec", "herdr-ws-phone look").length, wait: async (s) => { for (let i = 0; i < s; i += 5) await screen.wait(5000); } };
  };
  const { screen, n, wait } = await looks("on");
  await wait(5);
  assert.equal(n(), 0, "another page is shown");
  await screen.press("st-s-phone");
  assert.equal(n(), 1, "at once");
  await wait(25);
  assert.equal(n(), 1);
  await wait(10);
  assert.equal(n(), 2);
  await screen.press("st-s-files");
  await wait(60);
  assert.equal(n(), 2, "left");
  await screen.press("st-s-phone");
  assert.equal(n(), 3, "at once when it's shown again");
  const off = await looks("off");
  await off.screen.press("st-s-phone");
  await off.wait(35);
  assert.equal(off.n(), 0, "switched off: nothing runs that could look");
});

test("Settings > Phone > Alerts: the row, the switch, each step's button, Set up again and back", async () => {
  const phones = [{ id: "g", name: "Alex’s Galaxy", kind: "android", added: NOW - 86400000, confirmed: NOW - 86400000, removed: null }];
  const good = { app: "ok", key: "ok", one: true, keyEnds: null };
  let alerts = { on: false, state: "off", why: null, step1: false, done: false, setup: { app: "none", key: "none", one: null, keyEnds: null }, test: null, phones: {} };
  let screen = null;
  const state = () => json({ at: screen?.host.now ?? NOW, tailscale: { state: "on" }, remoteLogin: { on: true, allowed: true }, alerts });
  screen = await open("ws-settings", { state: {
    keep: true, now: NOW,
    files: {
      "~/.herdr/settings.jsonc": json({ experimental: { phone: true } }),
      "~/.herdr/phone/switch": "on\n", "~/.herdr/phone/phones.json": json({ phones }),
      "~/.herdr/phone/state.json": state(),
    },
    programs: {
      "/herdr-ws-phone look/": { stdout: { ok: true } },
      "/herdr-ws-phone alerts test/": { stdout: { ok: true, why: null, at: NOW }, after: 12000 }, // later than a press waits
      "/herdr-ws-phone alerts/": { stdout: { ok: true } },
      "/^open /": "", "/^sh -c/": "",
    },
  } });
  // What the Mac's part writes: it's read again within a second.
  const says = async (more) => { alerts = { ...alerts, ...more }; screen.host.files.write(screen.host.full("~/.herdr/phone/state.json"), state()); await screen.wait(2000); };
  const ran = (words) => screen.asked("exec", `herdr-ws-phone alerts ${words}`).length;

  await screen.press("st-s-phone");
  assert.ok(screen.has("Off. Your phones don’t ring when something waits."));
  await screen.press("wsx-ph-alerts");
  await screen.wait(2000);
  assert.ok(screen.has("Ring when something waits"));
  assert.equal(screen.has("Set up, once"), false);

  await screen.press("wsx-al-switch");
  assert.equal(ran("on"), 1);
  await says({ on: true, state: "setup" });
  assert.ok(screen.has("Make a free Google project"));

  await screen.press("wsx-al-firebase");
  assert.equal(screen.asked(null, "https://console.firebase.google.com").length, 1);
  await screen.press("wsx-al-step1");
  assert.equal(ran("step1"), 1);
  await says({ step1: true });

  await screen.press("wsx-al-copy");
  assert.equal(screen.asked("exec", "io.github.madtocc.herdrphone").length, 1);
  assert.ok(screen.has("Copied"));
  await screen.press("wsx-al-secrets");
  assert.equal(screen.asked("dialog").length, 1);
  await screen.key("escape");
  await says({ setup: { ...good, key: "none", one: null } });
  assert.ok(screen.has("Behind the gear"));

  await says({ setup: good, phones: { g: { on: true, may: true, held: null, last: null, refused: null } } });
  assert.ok(screen.has("Alex’s Galaxy has alerts on. Send it a test."));
  await screen.press("wsx-al-test-g");
  await assert.rejects(screen.press("wsx-al-test-g"), /nothing to press/); // held until its answer
  await screen.wait(15000);
  assert.equal(ran("test g"), 1);
  await says({ test: { phone: "g", at: NOW, ok: true, why: null } });
  assert.ok(screen.has("should ring now."));
  assert.ok(screen.has("It rang"));
  await screen.press("wsx-al-done");
  assert.equal(ran("done"), 1);
  await says({ done: true, state: "on" });
  assert.ok(screen.has("Google project"));

  await screen.press("wsx-al-again");
  assert.equal(ran("again"), 1);
  await says({ done: false, step1: false, test: null, again: true });
  assert.ok(screen.has("Google calls it a Firebase project."));
  await screen.press("wsx-al-keep");
  assert.equal(ran("done"), 2, "it's as it was: nothing else is asked of the Mac's part");
  await says({ done: true, again: false });
  assert.ok(screen.has("Google project"));
  assert.equal(screen.has("Google calls it a Firebase project."), false);
  await screen.press("wsx-al-again");
  await says({ done: false, again: true });
  await screen.press("wsx-al-next-1");
  assert.equal(ran("step1"), 2);
  await says({ step1: true });
  await screen.press("wsx-al-next-2");
  await screen.press("wsx-al-next-3");
  assert.ok(screen.has("Alex’s Galaxy has alerts on. Send it a test."));

  await screen.press("wsx-ph-back");
  assert.ok(screen.has("Keep this Mac awake"));
  assert.ok(screen.has("On for Alex’s Galaxy.")); // walked again, and it rings meanwhile
  // A trouble stands on top of the page, and its button leads there.
  await says({ done: true, state: "trouble", why: "denied" });
  assert.ok(screen.has("Your phones can’t be rung"));
  assert.ok(screen.has("Alerts Google doesn’t take the key. Workspaces on the phone")); // the row, and nothing after its line
  await screen.press("wsx-al-open");
  await screen.wait(2000);
  assert.ok(screen.has("It was deleted or it’s wrong."));
});

// What a Save in Secrets hands to herdr-ws-secret.
const saved = (screen) => JSON.parse(screen.asked("write").find((a) => a.text.includes("/.inbox-")).content);

test("Settings > Phone > Alerts: a new secret made from here begins at Every workspace and never expires", async () => {
  const alerts = { on: true, state: "setup", why: null, step1: true, done: false, setup: { app: "none", key: "none", one: null, keyEnds: null }, test: null, phones: {} };
  const screen = await open("ws-settings", { state: {
    keep: true, now: NOW,
    files: {
      "~/.herdr/settings.jsonc": json({ experimental: { phone: true } }),
      "~/.herdr/phone/switch": "on\n", "~/.herdr/phone/phones.json": json({ phones: [] }),
      "~/.herdr/phone/state.json": json({ at: NOW, tailscale: { state: "on" }, remoteLogin: { on: true, allowed: true }, alerts }),
    },
    programs: { "/herdr-ws-phone/": { stdout: { ok: true } } },
  } });
  await screen.press("st-s-phone");
  await screen.press("wsx-ph-alerts");
  await screen.wait(2000);
  await screen.press("wsx-al-secrets");
  await screen.press("v-middle");
  await screen.type("nameIn", "herdr-alerts-app");
  await screen.type("valueIn", "made");
  await screen.press("v-save");
  const made = saved(screen);
  assert.deepEqual([made.name, made.scope, made.ttl], ["herdr-alerts-app", "global", "never"]);
});

test("Secrets opened any other way: a new secret is the shown workspace's and ends as Settings says", async () => {
  const screen = await open("ws-vault", { props: { workspace: "acme" } });
  await screen.press("v-middle");
  await screen.type("nameIn", "other");
  await screen.type("valueIn", "made");
  await screen.press("v-save");
  const made = saved(screen);
  assert.deepEqual([made.name, made.scope, made.ttl], ["other", "ws:acme", "24h"]);
});
