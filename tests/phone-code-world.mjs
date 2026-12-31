// What the tests of pull requests, git's steps and worktrees from a phone stand on: a made-up home with two workspaces and real git repos in it, a
// GitHub that's a file with a stand-in for gh before it (phone-gh.mjs), and the Mac's part as worker.js makes it, with no window. No key,
// credential helper or settings file of the person's is in reach, and nothing leaves this computer.
import fs from "node:fs";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { StandIn, home, keys, number, sha, until, wait, MAC, ANN, BEN } from "./phone-start-world.mjs";
import { Worker } from "../mods/ws-switcher/phone/worker.js";
import { messageOf } from "../mods/ws-switcher/actsigned.js";
import { change, github, linesOf } from "./phone-gh.mjs";
export { number, sha, until, wait, ANN, BEN, MAC };

const GH = fileURLToPath(new URL("./phone-gh.mjs", import.meta.url));
const put = (f, v, mode) => { fs.mkdirSync(f.slice(0, f.lastIndexOf("/")), { recursive: true }); fs.writeFileSync(f, typeof v === "string" ? v : JSON.stringify(v), mode ? { mode } : {}); };
const homes = [], workers = [];
process.on("exit", () => { for (const h of homes) fs.rmSync(h, { recursive: true, force: true }); });

// ~/work/acme: shop (on GitHub, with a worktree of feat/cart beside it), blog (no remote). ~/work/garden: tools, of the workspace "garden".
export function world() {
  const h = home(), dir = `${h}/.herdr/phone`;
  homes.push(h);
  Object.assign(process.env, { GIT_CONFIG_GLOBAL: `${h}/gitconfig`, GIT_CONFIG_NOSYSTEM: "1" });
  put(`${h}/gitconfig`, "[user]\n\tname = Sam\n\temail = sam@example.com\n[init]\n\tdefaultBranch = main\n[commit]\n\tgpgsign = false\n");
  fs.copyFileSync(`${h}/gitconfig`, `${h}/.gitconfig`); // for what gets no word of ours: the Mac's part never hands on a GIT_ setting
  const env = { HOME: h, PATH: `${h}/bin:/usr/bin:/bin`, GIT_CONFIG_NOSYSTEM: "1" };
  put(`${h}/bin/ssh`, "#!/bin/sh\necho 'ssh: Could not resolve hostname github.com' >&2\nexit 255\n", 0o755); // ssh takes the person's own key whatever HOME says. A test that wants an origin puts its own here
  const git = (at, ...args) => execFileSync("git", args, { cwd: at, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const repo = (at, { files = { "README.md": "one\n" }, remote } = {}) => {
    fs.mkdirSync(at, { recursive: true });
    git(at, "init", "-q");
    for (const [f, t] of Object.entries(files)) put(`${at}/${f}`, t);
    git(at, "add", "."); git(at, "commit", "-qm", "first");
    if (remote) git(at, "remote", "add", "origin", remote);
    return at;
  };
  const shop = repo(`${h}/work/acme/shop`, { remote: "git@github.com:Acme/shop.git" }), blog = repo(`${h}/work/acme/blog`), tools = repo(`${h}/work/garden/tools`, { remote: "https://github.com/acme/tools.git" });
  const cart = `${h}/work/trees/cart`;
  git(shop, "worktree", "add", "-q", "-b", "feat/cart", cart);
  put(`${cart}/cart.js`, "export const cart = [];\n"); git(cart, "add", "."); git(cart, "commit", "-qm", "feat: a cart");
  for (const [id, name] of [["acme", "Acme"], ["garden", "Garden"]]) put(`${h}/.herdr/workspaces/${id}/workspace.jsonc`, { name, root: `${h}/work/${id}`, folders: [], decisions: { keep: "out" } });
  put(`${h}/bin/gh`, `#!/bin/sh\nexec "${process.execPath}" "${GH}" "${h}/github" "$@"\n`, 0o755);
  put(`${dir}/path`, `${h}/bin`); put(`${dir}/switch`, "on\n"); put(`${dir}/hostkey`, `ssh-ed25519 ${MAC}\n`);
  const phones = [ANN, BEN].map((p) => { const k = keys(); put(`${h}/${p.id}.pem`, k.privateKey.export({ type: "pkcs8", format: "pem" })); return { ...p, signKey: k.signKey }; });
  put(`${dir}/phones.json`, { v: 1, phones: phones.map((p) => ({ ...p, kind: "iphone", lineKey: p.id, added: 1, last: null, removed: null, how: null, told: null, seen: null })) });
  // The made-up GitHub: Acme's shop with #12 of feat/cart, whose commit is the worktree's.
  change(`${h}/github`, (g) => {
    g.repos["acme/shop"] = { name: "Acme/shop", deletes: true, pulls: [{ number: 12, title: "feat: the cart keeps its items", body: "Keeps them.", headRefName: "feat/cart", headRefOid: git(cart, "rev-parse", "HEAD"), checks: [{ name: "test" }], files: [{ filename: "cart.js", status: "added", additions: 1, deletions: 0, patch: "@@ -0,0 +1 @@\n+export const cart = [];" }] }] };
    g.repos["acme/tools"] = { pulls: [{ number: 3, title: "fix: tools", headRefName: "fix/tools" }] };
  });
  const gh = { dir: `${h}/github`, set: (fn) => change(`${h}/github`, fn), now: () => github(`${h}/github`), pull: (n, set, repo = "acme/shop") => change(`${h}/github`, (g) => Object.assign(g.repos[repo].pulls.find((p) => p.number === n), set)), calls: () => linesOf(`${h}/github`, "calls"), deeds: () => linesOf(`${h}/github`, "deeds") };
  return { gh, h, dir, shop, blog, tools, cart, git, repo, put: (f, v, mode) => put(`${h}/${f}`, v, mode), off: (...ids) => put(`${dir}/options.json`, { v: 1, off: ids }) };
}

// One start of the Mac's part over that home. o: more of what Worker takes, and Engine: a stand-in that does more.
export async function mac(w, o = {}) {
  const { h, dir } = w, logs = [], e = await new (o.Engine ?? StandIn)(`${h}/e-${number()}.sock`).open(), lines = [];
  const worker = new Worker({ dir, keysFile: `${h}/keys`, settingsFile: `${h}/.herdr/settings.jsonc`, user: "sam", hostKey: () => "", around: async () => ({}), socket: () => e.file, log: (...a) => logs.push(a.map(String).join(" ")), ...o, longs: { keeps: () => {}, times: { tick: 40, again: 200 }, ...o.longs } });
  worker.refuse = () => null;
  await worker.settings.start(); // the books every press looks at, as worker.start() loads them
  worker.longs.start();
  let id = 0;
  const m = {
    worker, engine: e, logs,
    line() {
      const l = { over: false, ends: [], said: [], waiting: 0, onEnd(f) { this.ends.push(f); }, say(x) { this.said.push(x); return true; }, put(b) { return this.say(JSON.parse(b.subarray(5))); }, cut() {}, end() { this.over = true; for (const f of this.ends.splice(0)) f(); } };
      worker.reads.come(l); lines.push(l);
      return l;
    },
    // An answer's ok, or { error }.
    async ask(call, args = {}, { l = (m.own ??= m.line()), who = ANN } = {}) { const n = ++id; await worker.gate.run(who, { call, id: n, ws: "acme", ...args }, l); const r = l.said.find((x) => x.re === n); return r && (r.error ? { error: r.error } : r.ok); },
    did: (act, more) => m.ask("act_did", { act }, more),
    // { act, text, sig } of a press, signed as the phone does it: parts has do, item, seen and the word's own lines.
    signed(parts, { who = ANN, act = number(), at = Date.now(), ws = "acme" } = {}) {
      const b = messageOf({ ws, mac: MAC, phone: who.id, at, n: act, ...parts });
      return { act, text: b.toString("base64"), sig: crypto.sign("sha256", b, crypto.createPrivateKey(fs.readFileSync(`${h}/${who.id}.pem`))).toString("base64") };
    },
    async end() { for (const l of lines) l.end(); await worker.stop(); await e.close(); },
  };
  workers.push(m);
  return m;
}
export const endAll = async () => { for (const m of workers.splice(0)) await m.end(); };
