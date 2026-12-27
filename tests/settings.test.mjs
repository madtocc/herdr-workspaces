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
