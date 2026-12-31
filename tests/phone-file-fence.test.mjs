// What a phone may never write: whatever it sends, signed or not, the files it isn't meant for keep every byte, and nothing new lies
// beside them. And which files take a signature. A made-up home (phone-code-world.mjs).
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
import { world, mac, endAll, number, sha, until } from "./phone-code-world.mjs";
import { steers, takesIn } from "../mods/ws-switcher/steerfacts.js";
import { messageOf, partsOf } from "../mods/ws-switcher/actsigned.js";
import { verified } from "../mods/ws-switcher/signfacts.js";
import { byName } from "../mods/ws-switcher/phone/filesave.js";
import { isSecretName } from "../mods/ws-switcher/phone/secret.js";

after(endAll);
const eq = assert.deepEqual, OLD = "# One\n\nold\n", NEW = "# One\n\nnew\n";
const put = (f, t) => { fs.mkdirSync(f.slice(0, f.lastIndexOf("/")), { recursive: true }); fs.writeFileSync(f, t); };
// Every file below a folder with its bytes, links as links; without what the Mac's part keeps for itself.
const all = (top) => Object.fromEntries(fs.readdirSync(top, { recursive: true }).filter((f) => !/^(e-|\.herdr\/phone|\.herdr\/runner|work\/acme\/shop\/home\/(?!x\.md))/.test(f)).map((f) => { const s = fs.lstatSync(`${top}/${f}`, { throwIfNoEntry: false }); return [f, s?.isSymbolicLink() ? `-> ${fs.readlinkSync(`${top}/${f}`)}` : s?.isFile() ? fs.readFileSync(`${top}/${f}`, "latin1") : "dir"]; }));
const w = world(), m = await mac(w);
const places = (await m.ask("files")).projects, shop = places.find((p) => p.name === "shop").place;
// "busy" and "slow" say nothing of the file: on a busy Mac the list of whose folders are whose isn't there within two seconds. Then a phone asks again.
const sure = (ask) => until(async () => { const r = await ask(); return r?.why !== "busy" && r?.error !== "busy" && r?.state !== "slow" && r; }, "an answer that says something", 20000);
const save = (path, { signed = false, place = shop, old = OLD, ws = "acme" } = {}) => sure(() => signed
  ? m.ask("file_save", { ws, ...m.signed({ do: "file", item: `${place} ${path}`, seen: sha(old), to: sha(NEW), back: "-" }, { ws }), with: NEW })
  : m.ask("file_save", { ws, act: number(), place, path, was: sha(old), with: NEW }));

// A folder and a file elsewhere, and links in the project that lead there.
const away = `${w.h}/elsewhere`;
put(`${away}/a.md`, OLD); put(`${w.shop}/docs/plan.md`, OLD); put(`${w.shop}/src/x.ts`, OLD); put(`${w.shop}/.git/x.md`, OLD); put(`${w.shop}/docs/log.bin.md`, Buffer.from([0xff, 0xfe, 0x41]));
for (const n of ["secrets.txt", "passwords.md", "api-keys.md", "passwords copy.md", ".env.md", "credentials.markdown", "notes.mdx", "PLAN", "my-secrets.md", "prod/private-key.txt", "secrets/prod.md"]) put(`${w.shop}/${n}`, OLD);
fs.symlinkSync("secrets", `${w.shop}/plain`); fs.symlinkSync("docs", `${w.shop}/credentials`);
fs.symlinkSync(`${away}/a.md`, `${w.shop}/out.md`); fs.symlinkSync(away, `${w.shop}/outdir`); fs.symlinkSync("passwords.md", `${w.shop}/fine.md`); fs.symlinkSync(".git", `${w.shop}/inner`); fs.symlinkSync("src/x.ts", `${w.shop}/code.md`);
put(`${w.h}/.herdr/phone/x.md`, OLD); fs.symlinkSync(`${w.h}/.herdr/phone`, `${w.shop}/home`);
put(`${w.shop}/long.md`, "a\n".repeat(31000)); put(`${w.shop}/locked.txt`, OLD); fs.chmodSync(`${w.shop}/locked.txt`, 0o444);

const NEVER = {
  "out.md": "mac", "outdir/a.md": "mac", ".git/x.md": "git", "inner/x.md": "git", "secrets.txt": "secret", "passwords.md": "secret", "passwords copy.md": "secret", "api-keys.md": "secret", ".env.md": "secret",
  "credentials.markdown": "secret", "fine.md": "secret", "my-secrets.md": "secret", "prod/private-key.txt": "secret", "secrets/prod.md": "secret", "plain/prod.md": "secret", "credentials/plan.md": "secret", "home/x.md": "mac", "src/x.ts": "kind", "code.md": "kind", "notes.mdx": "kind", PLAN: "kind", docs: "kind", "long.md": "long", "locked.txt": "locked", "docs/log.bin.md": "not_text",
};
for (const [path, edit] of Object.entries(NEVER)) test(`never: ${path}`, async () => {
  const was = all(w.h);
  for (const signed of [false, true]) { const { item, note, ...r } = await save(path, { signed }); eq(r, { is: "no", why: "edit", edit }, `signed ${signed}`); }
  eq(all(w.h), was);
});
test("never: a path that goes up, a full one, a place nobody gave out, a workspace that isn't on", async () => {
  const was = all(w.h), out = { error: "not_there" };
  for (const path of ["../blog/README.md", "docs/../../blog/README.md", `${w.shop}/README.md`, "~/elsewhere/a.md", "docs/plan.md\0"]) eq(await save(path), out, path);
  eq(await save("docs/plan.md", { place: "abcdefabcdef" }), out);
  const tools = (await m.ask("files", { ws: "garden" })).projects[0].place;
  put(`${w.tools}/README.md`, OLD); const then = all(w.h);
  eq(await save("README.md", { place: tools }), out); // another workspace's
  w.off("garden");
  for (const signed of [false, true]) eq(await save("README.md", { ws: "garden", place: tools, signed }), out);
  eq(all(w.h), then); w.off();
  eq(Object.keys(was).length, Object.keys(then).length);
});
test("the read answer and the editor say the same as the save", async () => {
  for (const [path, edit] of Object.entries(NEVER)) {
    const e = await m.ask("file_edit", { place: shop, path }), f = await m.ask("file", { place: shop, path, show: true });
    if (e.state !== "here") { eq(f.edit, undefined, path); eq(e.text, undefined); continue; }
    eq([e.edit, e.text, e.sum], [edit, undefined, undefined], path);
    if (edit !== "not_text") eq(f.edit, edit, path); // that one goes by the name and the size
  }
  eq((await m.ask("file", { place: shop, path: "docs/plan.md" })).edit, true);
});

test("a name that says it holds secrets, anywhere in the path from its place on: read as before, never written", () => {
  const says = (path) => byName({ asked: path, path, at: `/w/secrets/shop/${path}` });
  for (const p of ["my-secrets.md", "prod-credentials.md", "aws credentials.md", "secrets.prod.md", "SECRET_2.TXT", "secrets2026.md", "passwords.old.md", "etc/passwd.txt", "private-key.txt", "private keys.md", "PrivateKey.md", "recovery-codes.txt", "recovery_code.md", "api.keys.md", "apikey.txt", ".env.md", ".envrc.md", "prod.env.md", ".env.local/a.md", "secrets/prod.md", "a/api-keys/b/c.md", "team_passwords/a.txt", "mySecrets.md", "dbPassword.txt", "secretKey.txt", "credentialsProd.md", "github-token.txt", "token.md", "api-tokens.txt", "creds.txt", "passphrase.txt", "access-key.txt", "ssh-key.md", "backup-codes.txt"]) eq(says(p), "secret", p);
  for (const p of ["tokens.md", "auth.md", "docs/plan.md", "secretary.md", "docs/environment.md", ".envelope.md", "keys.md", "passwordless.md", "codes/recovery.md", "private.md", "docs/monkeys.md", "secretariat.md", "design-tokens.md", "tokenizer.txt", "api-keynote.md"]) eq(says(p), null, p);
  eq(["my-secrets.md", "secrets/prod.md", "recovery-codes.txt"].map(isSecretName), [false, false, false], "reading stays as it is");
});

// Between the look and the write.
for (const [name, trick] of Object.entries({
  "the folder on the way becomes a link that leads out": () => { fs.renameSync(`${w.shop}/docs`, `${w.shop}/docs2`); fs.symlinkSync(away, `${w.shop}/docs`); },
  "the file becomes a link that leads out": () => { fs.rmSync(`${w.shop}/docs/a.md`); fs.symlinkSync(`${away}/a.md`, `${w.shop}/docs/a.md`); },
  "the folder moves out with the file, and a link stands in its place": () => { fs.renameSync(`${w.shop}/docs`, `${away}/docs`); fs.symlinkSync(`${away}/docs`, `${w.shop}/docs`); },
  "the workspace is switched off": () => w.off("acme"),
  "the phone is shut out": () => { m.worker.refuse = () => "removed"; },
})) test(`between the look and the write: ${name}`, async () => {
  put(`${w.shop}/docs/a.md`, OLD);
  let hit = 0;
  m.worker.fileSave.between = () => { if (!hit++) trick(); };
  try {
    const r = await save("docs/a.md");
    assert.ok(hit); assert.notEqual(r.is, "in"); eq(fs.readFileSync(`${away}/a.md`, "utf8"), OLD);
    if (name.includes("moves out")) eq(fs.readFileSync(`${away}/docs/a.md`, "utf8"), OLD);
    if (/switched|shut/.test(name)) { eq(r, { error: "not_there" }); eq(fs.readFileSync(`${w.shop}/docs/a.md`, "utf8"), OLD); }
  } finally {
    m.worker.fileSave.between = undefined; w.off(); m.worker.refuse = () => null;
    if (fs.existsSync(`${away}/docs`)) { fs.rmSync(`${w.shop}/docs`); fs.renameSync(`${away}/docs`, `${w.shop}/docs`); }
    if (fs.existsSync(`${w.shop}/docs2`)) { fs.rmSync(`${w.shop}/docs`); fs.renameSync(`${w.shop}/docs2`, `${w.shop}/docs`); }
    fs.rmSync(`${w.shop}/docs/a.md`, { force: true });
  }
});

for (const [name, trick] of Object.entries({ "the workspace is switched off": () => w.off("acme"), "the phone is shut out": () => { m.worker.refuse = () => "removed"; } })) test(`begun, and right before the write ${name}: nothing is written or kept`, async () => {
  const P = m.worker.does.presses, { begin } = P, act = number(); put(`${w.shop}/docs/a.md`, OLD);
  P.begin = function (...a) { begin.apply(this, a); trick(); };
  try { eq(await m.ask("file_save", { act, place: shop, path: "docs/a.md", was: sha(OLD), with: NEW }), { error: "not_there" }); } finally { P.begin = begin; w.off(); m.worker.refuse = () => null; }
  eq(fs.readdirSync(`${w.shop}/docs`).filter((n) => n.includes("a.md")), ["a.md"]); eq(fs.readFileSync(`${w.shop}/docs/a.md`, "utf8"), OLD);
  eq(await m.did(act), { is: "never" }); assert.ok(!m.worker.fileSave.before.look().some((e) => e.act === act)); fs.rmSync(`${w.shop}/docs/a.md`);
});

// --- which files tell agents what to do ---

test("by the name, by a folder, by what names it, and when it isn't sure", () => {
  const s = (path, o = {}) => steers({ asked: path, path, real: `/w/shop/${path}`, up: "acme/shop", ...o });
  for (const n of ["AGENTS.md", "agents.local.md", "Claude.md", "CLAUDE.txt", "GEMINI.markdown", "docs/SKILL.md", "copilot-instructions.md", "a.instructions.md", "a.prompt.md", "llms.txt", "PR.md", "BRIEF.md"]) eq(s(n), "name", n);
  for (const n of [".claude/a.md", ".x/deep/a.md", "docs/Rules/a.md", "skills/pay/how.md", "hooks/a.txt"]) eq(s(n), "folder", n);
  for (const n of ["README.md", "docs/plan.md", "docs/agentsmith.md", "tokens.md", "ruler/a.md"]) eq(s(n), null, n);
  eq([s("docs/a.md", { asked: ".claude/link.md" }), s("a.md", { up: "acme/.claude" }), s("a.md", { real: "/w/AGENTS.md" })], ["folder", "folder", "name"]);
  eq([s("a.md", { named: ["/W/shop/A.md"] }), s("a.md", { texts: ["/w/shop/a.md"] }), s("a.md", { sure: false })], ["named", "named", "unsure"]);
  for (const p of ["docs/b.md", "~/x/b.md", "my file.md"]) assert.ok(takesIn(`See @${p.replace(" ", "\\ ")}, and (@${p.replace(" ", "\\ ")}).`).includes(p), p);
});
test("AGENTS.md takes a signature, and so does what CLAUDE.md leads to or takes in; a README doesn't", async () => {
  const c = `${w.shop}/CLAUDE.md`, a = `${w.shop}/docs/agents-guide.md`, b = `${w.shop}/docs/more.md`;
  put(a, `# Guide\n\n${"@"}more.md\n`); put(b, OLD); fs.symlinkSync("docs/agents-guide.md", c); put(`${w.shop}/AGENTS.md`, OLD);
  const says = async (path) => { const { edit, sign, steers: why } = await sure(() => m.ask("file_edit", { place: shop, path })); return [edit, sign, why]; };
  eq(await says("AGENTS.md"), [true, true, "name"]); eq(await says("docs/agents-guide.md"), [true, true, "named"]); eq(await says("docs/more.md"), [true, true, "named"]); eq(await says("README.md"), [true, undefined, undefined]);
  eq((await m.ask("file", { place: shop, path: "docs/more.md" })).sign, true);
  eq(await save("docs/more.md"), { is: "no", why: "sign", sign: true, steers: "named" }); eq(fs.readFileSync(b, "utf8"), OLD);
  eq((await save("docs/more.md", { signed: true })).is, "in"); eq(fs.readFileSync(b, "utf8"), NEW);
  // One of these that can't be read: nobody knows what it takes in.
  put(b, OLD); fs.rmSync(c); put(c, "@docs/nothing.md"); fs.chmodSync(c, 0);
  eq(await says("docs/more.md"), [true, true, "unsure"]); eq((await save("docs/more.md")).why, "sign");
  // One that begins to name it after the look.
  fs.rmSync(c); eq(await says("docs/more.md"), [true, undefined, undefined]);
  m.worker.fileSave.between = () => put(c, "@docs/more.md");
  try { eq(await save("docs/more.md"), { is: "no", why: "sign", sign: true, steers: "named" }); } finally { m.worker.fileSave.between = undefined; fs.rmSync(c); }
  eq(fs.readFileSync(b, "utf8"), OLD);
});
test("and what one elsewhere in the repo takes in, and all of them while one leads out of the workspace", async () => {
  const says = async (path) => { m.worker.fileSave.steering.clear(); const { edit, sign, steers: why } = await sure(() => m.ask("file_edit", { place: shop, path })); return [edit, sign, why]; };
  const c = `${w.shop}/apps/web/CLAUDE.md`, top = `${w.shop}/CLAUDE.md`; put(`${w.shop}/docs/rules-of-pay.md`, OLD); put(c, "@../../docs/rules-of-pay.md\n");
  eq(await says("docs/rules-of-pay.md"), [true, true, "named"]); eq((await save("docs/rules-of-pay.md")).why, "sign"); eq(await says("README.md"), [true, undefined, undefined]);
  w.git(w.shop, "add", "apps/web/CLAUDE.md"); eq(await says("docs/rules-of-pay.md"), [true, true, "named"]); w.git(w.shop, "rm", "-qf", "apps/web/CLAUDE.md");
  eq(await says("docs/rules-of-pay.md"), [true, undefined, undefined]);
  // One that git ignores, and one that comes after the look: the list is read anew right before the write.
  const own = `${w.shop}/apps/web/CLAUDE.local.md`; put(`${w.shop}/.git/info/exclude`, "CLAUDE.local.md\nnode_modules/\n"); put(own, "@../../docs/rules-of-pay.md\n");
  eq(await says("docs/rules-of-pay.md"), [true, true, "named"]); fs.rmSync(own);
  eq(await says("docs/rules-of-pay.md"), [true, undefined, undefined]);
  m.worker.fileSave.between = () => put(own, "@../../docs/rules-of-pay.md\n");
  try { eq(await save("docs/rules-of-pay.md"), { is: "no", why: "sign", sign: true, steers: "named" }); } finally { m.worker.fileSave.between = undefined; fs.rmSync(own); }
  eq(fs.readFileSync(`${w.shop}/docs/rules-of-pay.md`, "utf8"), OLD); m.worker.fileSave.steering.clear();
  put(`${away}/CLAUDE.md`, `@${w.shop}/docs/rules-of-pay.md\n`); fs.symlinkSync(`${away}/CLAUDE.md`, top);
  try { eq(await says("docs/rules-of-pay.md"), [true, true, "unsure"]); eq((await save("docs/rules-of-pay.md")).why, "sign"); } finally { fs.rmSync(top); }
});
test("a card, a note, a spec and a decision open on their own pages", async () => {
  const own = `${w.h}/.herdr/workspaces/acme`;
  for (const d of ["tasks", "notes"]) { fs.mkdirSync(`${w.shop}/kept/${d}`, { recursive: true }); fs.symlinkSync(`${w.shop}/kept/${d}`, `${own}/${d}`); }
  put(`${w.shop}/kept/tasks/ACM-1.md`, "---\nid: ACM-1\ntitle: Pay\nstatus: doing\n---\n\nold\n"); put(`${w.shop}/kept/notes/a.md`, OLD); put(`${w.shop}/adr/0001.md`, OLD); put(`${w.cart}/adr/0001.md`, OLD);
  const { papers } = m.worker.reads, had = papers.kept.get("acme"), keep = (v) => Map.prototype.set.call(papers.kept, "acme", { files: new Map(), tried: Date.now(), ...v });
  papers.kept.set = () => papers.kept; // what the folder's watcher has read meanwhile doesn't come in between
  keep({ ...had, failed: false, decisions: [{ file: `${w.shop}/adr/0001.md`, r: { id: "shop/ADR-0001" } }], specs: had?.specs ?? [] });
  try {
    const cart = (await m.ask("files")).projects.find((p) => p.name === "shop").trees[0].place, says = async (path, place = shop) => { const { edit, item, note } = await sure(() => m.ask("file_edit", { place, path })); return [edit, item ?? note]; };
    eq(await says("kept/tasks/ACM-1.md"), ["card", "ACM-1"]); eq(await says("kept/notes/a.md"), ["note", "a"]);
    eq(await says("adr/0001.md"), ["decision", "shop/ADR-0001"]); eq(await says("adr/0001.md", cart), ["decision", "shop/ADR-0001"]); // its copy in a worktree
    for (const signed of [false, true]) { eq((await save("adr/0001.md", { signed })).edit, "decision"); eq((await save("kept/notes/a.md", { signed })).edit, "note"); }
    keep({ failed: true, specs: [], decisions: [] }); const { read } = papers; papers.read = async () => {};
    try { eq(await says("docs/plan.md"), ["mac", undefined]); } finally { papers.read = read; }
    // It's read later than a phone waits: that phone hears of it, and what it asks then says so, also of a file that's the same.
    let done; papers.read = () => new Promise((r) => { done = () => { keep({ failed: false, specs: [], decisions: [] }); r(); }; });
    try {
      const l = m.line(), at = { place: shop, path: "docs/plan.md", follow: true }, f = await m.ask("file", at, { l }); eq(f.edit, "mac");
      done(); await until(() => l.said.some((e) => e.event === "changed" && e.what === "files"));
      const g = await m.ask("file", { ...at, since: f.mark }, { l }); eq([g.same, g.edit], [true, true]);
    } finally { papers.read = read; }
  } finally { delete papers.kept.set; if (had) keep(had); else papers.kept.delete("acme"); }
});

test("the signed word: the same bytes on both sides, and nothing that isn't written so", () => {
  const { signKey, good, bad } = JSON.parse(fs.readFileSync(new URL("./phone-runs-files-vectors.json", import.meta.url), "utf8")), b = (s) => Buffer.from(s, "base64"), mine = good.filter((g) => g.parts.do === "file");
  assert.ok(mine.length >= 3);
  for (const g of mine) { eq(partsOf(b(g.text)), g.parts, g.name); assert.ok(messageOf(g.parts).equals(b(g.text))); eq(crypto.createHash("sha256").update(b(g.text)).digest("hex"), g.sum); assert.ok(verified(b(g.text), b(g.sig), signKey), g.name); }
  for (const g of bad) eq(partsOf(b(g.text)), null, g.name);
});
