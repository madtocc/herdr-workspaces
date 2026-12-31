// A pull request that a phone opens, has written or marks ready, through the Mac's part as it runs, with no window. GitHub is a file (phone-gh.mjs), origin a
// folder behind a stand-in for ssh, so the repo is called what it's called on GitHub and nothing leaves this computer.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { world, mac, endAll, number, sha, until, BEN } from "./phone-code-world.mjs";

test.after(endAll);
const MAC = { skip: process.platform !== "darwin" && "git's box is the Mac's own", timeout: 70000 };
const card = (id, more) => `---\nid: ${id}\ntitle: Card ${id}\nstatus: doing\n${more}---\n\nText.\n`;
async function begin({ pulls = [], cards = {}, o } = {}) {
  const w = world(), bare = `${w.h}/shop.git`, head = w.git(w.cart, "rev-parse", "HEAD");
  w.git(w.h, "init", "-q", "--bare", bare);
  w.put("bin/ssh", `#!/bin/sh\n[ -e "${w.h}/away" ] && { echo "ssh: Could not resolve hostname github.com: nodename nor servname provided" >&2; exit 255; }\nfor last; do :; done\ncase "$last" in *upload-pack*) echo x >> "${w.h}/looks"; [ -e "${w.h}/onlook" ] && sh "${w.h}/onlook" $(wc -l < "${w.h}/looks") >/dev/null 2>&1 </dev/null;; esac\nexec git "$(echo "$last" | sed 's/^git-//;s/ .*//')" "${bare}"\n`, 0o755);
  w.git(w.shop, "push", "-q", bare, "main");
  w.git(w.shop, "config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*");
  w.git(w.shop, "update-ref", "refs/remotes/origin/main", "main");
  w.git(w.shop, "remote", "set-head", "origin", "main");
  w.gh.set((g) => { g.repos["acme/shop"].pulls = pulls; g.pushed = head; });
  for (const [n, t] of Object.entries(cards)) w.put(`.herdr/workspaces/acme/tasks/${n}.md`, t);
  const m = await mac(w, o), place = (await m.worker.reads.files.fence.places("acme")).find((p) => p.at === w.cart).key;
  const x = { w, m, bare, head, place, before: (more = { place }) => m.ask("pr_before", more), theirs: () => { try { return w.git(bare, "rev-parse", "feat/cart"); } catch { return null; } }, made: () => w.gh.deeds().filter((d) => d.do === "create"),
    text: (n) => fs.readFileSync(`${w.h}/.herdr/workspaces/acme/tasks/${n}.md`, "utf8") };
  x.open = async (more = {}, how) => m.ask("pr_open", { place, act: number(), seen: more.seen ?? (await x.before()).seen, into: "main", title: "feat: a cart", body: "Keeps it.\n", draft: true, ...more }, how);
  return x;
}
const listed = ({ m }) => m.worker.looked.things.filter((t) => /^pr-/.test(t.what));
const OF = (w, more = "") => card("ACM-1", `branch: feat/cart\nworktree: ${w}\n${more}`);

test("the page before: from a checkout, a card and a session; one that's there already; GitHub away", MAC, async () => {
  const { w, m, place, before, head } = await begin();
  w.put(".herdr/workspaces/acme/tasks/ACM-1.md", OF(w.cart)); w.put("bin/claude", "#!/bin/sh\nexit 1\n", 0o755);
  fs.writeFileSync(`${w.cart}/new.js`, "n");
  const b = await before();
  assert.deepEqual([b.repo.name, b.repo.full, b.branch, b.head, b.into, b.bases, b.commits, b.unpushed, b.open, b.title, b.can, b.why, b.trouble], ["shop", "Acme/shop", "feat/cart", head, "main", ["main"], ["feat: a cart"], 1, 1, "feat: a cart", true, undefined, undefined]);
  assert.deepEqual([b.card, b.writer, b.sign], [{ id: "ACM-1", title: "Card ACM-1" }, { name: "Claude" }, { item: "github.com/acme/shop", place, branch: "feat/cart", head }]);
  assert.ok(!JSON.stringify(b).includes(w.h), "no folder of the Mac's in it");
  const strip = ({ at: _at, ...r }) => r;
  assert.deepEqual(strip(await before({ card: "ACM-1" })), strip(b));
  assert.deepEqual(await before({ card: "NOPE" }), { error: "not_there" });
  assert.deepEqual(await before({ session: "t99" }), { error: "not_there" });
  assert.deepEqual(await before({ card: "ACM-1", place }), { error: "not_there" });
  assert.deepEqual(await before({ place: (await m.worker.reads.files.fence.places("acme")).find((p) => p.at === `${w.h}/work/acme`).key }), { state: "no_repo" });
  m.worker.prOpen.known.clear();
  w.gh.set((g) => { g.down = "offline"; });
  const off = await before();
  assert.deepEqual([off.trouble, off.can, off.title], [{ why: "offline" }, true, "feat: a cart"]);
  m.worker.prOpen.known.clear();
  w.gh.set((g) => { delete g.down; g.repos["acme/shop"].pulls = [{ number: 12, headRefName: "feat/cart", headRefOid: head }]; });
  const had = await before();
  assert.deepEqual([had.pr, had.can, had.why], [{ repo: had.repo.repo, number: 12, state: "open" }, false, "open"]);
  const l = await m.ask("git_look", { place });
  assert.deepEqual([l.pr, l.can.open, l.why.open], [{ repo: had.repo.repo, number: 12 }, false, "open"], "Commit's page knows of it");
  m.worker.prOpen.known.clear();
  assert.equal((await m.ask("git_look", { place })).can.open, true, "not known: no reason to hold it back");
  w.off("acme");
  assert.deepEqual(await before(), { error: "not_there" });
});

test("the page before from a session: the checkout it works in, also in a folder of it; another workspace's isn't there", MAC, async () => {
  const { w, m, place } = await begin();
  fs.mkdirSync(`${w.cart}/src`);
  w.put(".config/herdr-app/shared.json", { "workspaces.assigned": { "s-acme": "acme", "s-garden": "garden" } });
  m.engine.spaces = [["s-acme", "acme"], ["s-garden", "garden"]].map(([id, ws]) => ({ id, name: ws, folder: `${w.h}/work/${ws}`, tabs: [] }));
  const add = (cwd, ws) => m.engine.add({ cwd, argv: ["zsh"], labels: { "herdr.space": `s-${ws}` } }), of = (t) => ({ session: t.address, made: t.created_ms }), [mine, theirs, none] = [add(`${w.cart}/src`, "acme"), add(w.tools, "garden"), add(`${w.h}/work/acme`, "acme")];
  const b = await until(async () => { const r = await m.ask("pr_before", of(mine)); return !r.error && r; });
  assert.deepEqual([b.place, b.branch], [place, "feat/cart"]);
  assert.deepEqual(await m.ask("pr_before", of(none)), { state: "no_repo" });
  assert.deepEqual(await m.ask("pr_before", of(theirs)), { error: "not_there" });
  assert.deepEqual(await m.ask("pr_before", { session: mine.address, made: 1 }), { error: "not_there" }, "an address may come back");
  m.engine.says(mine, "working"); m.engine.says(theirs, "working");
  assert.deepEqual((await until(async () => { const l = await m.ask("git_look", { place }); return l.agents.length && l; })).agents.map((a) => a.session), [mine.address], "who's at work there, by a session the phone may see");
});

test("a draft is opened with its push, once, and its card says so; a second press finds it", MAC, async () => {
  const x = await begin(), { w, m, head } = x;
  w.put(".herdr/workspaces/acme/tasks/ACM-1.md", OF(w.cart)); w.put(".herdr/workspaces/acme/tasks/ACM-2.md", card("ACM-2", "branch: feat/other\n"));
  const seen = (await x.before()).seen, act = number(), r = await x.open({ act, seen });
  assert.deepEqual(r, { is: "in", repo: (await x.before()).repo.repo, number: 1, url: "https://github.com/acme/shop/pull/1", draft: true, pushed: true, cards: [{ id: "ACM-1", title: "Card ACM-1" }] });
  assert.equal(x.theirs(), head);
  assert.match(x.text("ACM-1"), /^pr: https:\/\/github\.com\/acme\/shop\/pull\/1$/m);
  assert.doesNotMatch(x.text("ACM-2"), /pr:/);
  assert.deepEqual(await x.open({ act, seen }), r, "the same press again");
  assert.deepEqual(await m.did(act), r);
  const other = await x.open({ seen, draft: true }, { who: BEN, l: m.line() });
  assert.deepEqual([other.is, other.existed, other.number, other.pushed, other.cards.length, x.made().length], ["in", true, 1, false, 1, 1]);
  assert.deepEqual(listed(x).map((t) => [t.what, t.on, t.how]), [["pr-open", "shop · feat/cart", "draft"]], "Settings has the one that was opened");
});

test("ready takes a signature over what's on the screen, and the texts are held to their size", MAC, async () => {
  const x = await begin(), { m, place, head } = x, { seen, sign } = await x.before(), title = "feat: a cart", body = "Keeps it.\n";
  const signed = (more = {}) => m.signed({ do: "open", item: sign.item, seen, place, branch: "feat/cart", head, into: "main", title: sha(title), body: sha(body), ...more });
  assert.deepEqual(await x.open({ seen, draft: false }), { is: "no", why: "signature" });
  assert.deepEqual(await x.open({ seen, draft: false, ...signed({ title: sha("another") }) }), { is: "no", why: "text" });
  assert.deepEqual([(await x.open({ seen, title: " " })).why, (await x.open({ seen, title: "x".repeat(257) })).why, (await x.open({ seen, body: "é".repeat(30001) })).why, (await x.open({ seen, into: "feat/cart" })).why, (await x.open({ seen, into: "--x" })).why], ["text", "long", "long", "into", "into"]);
  assert.deepEqual([x.theirs(), x.made()], [null, []]);
  const r = await x.open({ seen, draft: false, title, body, ...signed() });
  assert.deepEqual([r.is, r.draft, x.made()[0].draft], ["in", false, false]);
});

test("the push works and opening doesn't: it says so, and trying again makes one", MAC, async () => {
  const x = await begin(), { w, head } = x, { seen } = await x.before();
  w.gh.set((g) => { g.fails = "GraphQL: Base ref must be a branch (createPullRequest)"; });
  const no = await x.open({ seen });
  assert.deepEqual([no.is, no.why, no.pushed, x.theirs(), x.made().length], ["no", "refused", true, head, 0]);
  assert.match(no.said, /no branch called main/);
  w.gh.set((g) => { delete g.fails; g.cut = true; });
  const cut = await x.open({ seen });
  assert.deepEqual([cut.is, cut.number, cut.pushed, x.made().length], ["in", 1, false, 1], "made, and the line broke before gh said so");
  const again = await x.open({ seen });
  assert.deepEqual([again.existed, x.made().length], [true, 1]);
});

test("no internet, or no sign-in: nothing is pushed and nothing made", MAC, async () => {
  const x = await begin(), { w } = x, { seen } = await x.before();
  w.gh.set((g) => { g.down = "offline"; });
  assert.deepEqual(await x.open({ seen }), { is: "no", why: "offline" });
  w.gh.set((g) => { g.down = "signed_out"; });
  assert.deepEqual(await x.open({ seen }), { is: "no", why: "signed_out" });
  w.gh.set((g) => { delete g.down; }); w.put("away", "");
  const no = await x.open({ seen });
  assert.deepEqual([no.is, no.why, no.pushed, x.theirs(), x.made()], ["no", "offline", false, null, []]);
});

test("the line breaks while it's made and stays away: nobody can say, and trying again finds the one", MAC, async () => {
  const x = await begin(), { w, m, head } = x, { seen } = await x.before(), act = number();
  w.gh.set((g) => { g.cut = "away"; });
  await x.open({ seen, act });
  const r = await until(async () => { const d = await m.did(act); return d.is !== "running" && d; }, 40000);
  assert.deepEqual([r.is, r.pushed, r.stands.branch, r.stands.head], ["unsure", true, "feat/cart", head]);
  w.gh.set((g) => { delete g.down; });
  const again = await x.open({ seen });
  assert.deepEqual([again.is, again.existed, x.made().length], ["in", true, 1]);
});

test("the worker is killed while gh makes it: the next one says so, and there's one", MAC, async () => {
  const x = await begin(), { w, m } = x, { seen } = await x.before(), act = number();
  w.put(".herdr/workspaces/acme/tasks/ACM-1.md", OF(w.cart));
  w.put("github/hold", "");
  x.open({ seen, act });
  await until(() => x.made().length === 1);
  await m.end();
  const next = await mac(w);
  assert.deepEqual(await next.did(act).then(({ is, step }) => [is, step]), ["running", "opens"]);
  fs.rmSync(`${w.h}/github/hold`);
  const r = await until(async () => { const d = await next.did(act); return d.is !== "running" && d; });
  assert.deepEqual([r.is, r.number, r.cards.map((c) => c.id), x.made().length], ["in", 1, ["ACM-1"], 1]);
  assert.match(x.text("ACM-1"), /^pr: /m);
});

test("title and text by an agent: the next one when one fails, and nothing else is touched", MAC, async () => {
  const x = await begin(), { w, m, place } = x;
  const { seen } = await x.before(), ask = (more) => m.ask("pr_text", { place, act: number(), seen, into: "main", ...more });
  const none = await ask();
  assert.deepEqual([none.is, none.why], ["no", "agent"]);
  w.put("bin/claude", "#!/bin/sh\necho 'overloaded' >&2\nexit 1\n", 0o755);
  assert.match((await ask()).said, /Claude/);
  w.put("bin/pi", `#!/bin/sh\nprintf '%s' '{"title":"feat: keep the cart","body":"Kept for 30 days."}'\n`, 0o755);
  assert.deepEqual(await ask(), { is: "in", title: "feat: keep the cart", text: "Kept for 30 days.", by: "Pi" });
  assert.equal((await ask({ into: "nowhere" })).why, "into");
  assert.equal(w.git(w.cart, "status", "--porcelain"), "");
});

test("a draft is marked ready by a signature over what was shown, once", MAC, async () => {
  const head = "b".repeat(40), x = await begin({ pulls: [{ number: 12, headRefName: "feat/cart", headRefOid: head, isDraft: true }] }), { w, m } = x;
  const { repo } = (await x.before()).repo, l = await m.ask("pr_look", { repo, number: 12 });
  assert.deepEqual([l.draft, l.auto, l.sign.item], [true, undefined, "github.com/acme/shop#12"]);
  w.put(".herdr/workspaces/acme/automations/merges.md", "---\nrun: claude\nevery: 1h\n---\nStart the pr-merger for what's ready.\n");
  assert.equal((await m.ask("pr_look", { repo, number: 12 })).auto, true);
  const press = (more = {}) => m.ask("pr_ready", { repo, number: 12, ...m.signed({ do: "ready", item: l.sign.item, seen: l.seen, head, ...more }) }), marks = () => w.gh.deeds().filter((d) => d.do === "ready").length;
  assert.deepEqual(await m.ask("pr_ready", { repo, number: 12, act: number() }), { is: "no", why: "signature" });
  assert.equal((await press({ item: "github.com/acme/shop#13" })).why, "text");
  w.gh.pull(12, { headRefOid: "c".repeat(40) });
  const moved = await press();
  assert.deepEqual([moved.why, moved.now.head, marks()], ["changed", "c".repeat(40), 0]);
  w.gh.pull(12, { headRefOid: head });
  assert.deepEqual([await press(), marks(), w.gh.now().repos["acme/shop"].pulls[0].isDraft], [{ is: "in" }, 1, false]);
  assert.deepEqual([await press(), marks()], [{ is: "in", already: true }, 1], "somebody was first: nothing is done");
  assert.equal(listed(x).filter((t) => t.what === "pr-ready").length, 1);
});

// Signed as ready for the commit that's shown. at: at which look at origin (from now on) somebody else does something, and what.
async function readied(x, at, what) {
  const { w, m, place } = x, { seen, sign } = await x.before(), title = "feat: a cart", body = "Keeps it.\n";
  if (at) { w.put("looks", ""); w.put("onlook", `[ "$1" -eq ${at} ] || exit 0\n${what}\n`); }
  return x.open({ seen, draft: false, title, body, ...m.signed({ do: "open", item: sign.item, seen, place, branch: "feat/cart", head: sign.head, into: "main", title: sha(title), body: sha(body) }) });
}
const agent = (dir) => `cd "${dir}" && echo K=1 > secret.env && git add . && git commit -qm "wip: the agent"`;

test("ready is for the commit that was signed: with another one here before the push, nothing goes up", MAC, async () => {
  for (const at of [1, 2]) { // while origin is asked for the branch, and for its main one
    const x = await begin(), r = await readied(x, at, agent(x.w.cart));
    assert.deepEqual([r.is, r.why, r.pushed, x.theirs(), x.made()], ["no", "changed", false, null, []], `at look ${at}`);
    assert.notEqual(r.now.head, x.head);
  }
});

test("ready is for the commit that was signed: with another one on origin's branch, before or after the push, none is opened", MAC, async () => {
  const far = (x) => { const d = `${x.w.h}/far`; x.w.git(x.w.h, "clone", "-q", "-b", "feat/cart", x.bare, d); return d; };
  const x = await begin(), { w, bare } = x;
  w.git(w.cart, "push", "-q", bare, "feat/cart");
  execFileSync("/bin/sh", ["-c", agent(far(x))], { env: { HOME: w.h, PATH: "/usr/bin:/bin", GIT_CONFIG_NOSYSTEM: "1" } }); w.git(`${w.h}/far`, "push", "-q");
  w.git(w.cart, "fetch", "-q", bare, "+feat/cart:refs/remotes/origin/feat/cart");
  assert.equal((await x.before()).behind, 1, "the page says that origin has more");
  const r = await readied(x);
  assert.deepEqual([r.is, r.why, r.pushed, r.now.behind, x.made()], ["no", "changed", true, 1, []]);
  // Somebody pushes on top right behind this push: the look right before it's opened.
  const y = await begin(), s = await readied(y, 4, `git clone -q -b feat/cart "${y.bare}" "${y.w.h}/far" && ${agent(`${y.w.h}/far`)} && git push -q`);
  assert.deepEqual([s.is, s.why, s.pushed, y.made()], ["no", "changed", true, []]);
  assert.notEqual(y.theirs(), y.head);
});
