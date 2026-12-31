// What the tests of a workspace's worktrees from a phone stand on (phone-trees.test.mjs, phone-trees-remove.test.mjs): the home of
// phone-code-world.mjs with an origin in it that git reaches by a stand-in for ssh, more worktrees, and presses to their end.
import fs from "node:fs";
import { world, until, number } from "./phone-code-world.mjs";

export const LONG = { timeout: 60000 };

// The shop's origin is a bare repo in the same home, reached by a stand-in for ssh. main is 1 ahead of what every branch began at.
export function made({ hook, at = "pre-merge-commit" } = {}) {
  const w = world(), { h, git, shop, cart } = w, bare = `${h}/origins/Acme/shop.git`;
  fs.mkdirSync(bare, { recursive: true });
  git(bare, "init", "-q", "--bare");
  w.put("bin/ssh-here", `#!/bin/sh\nfor a; do :; done\ncd "${h}/origins" && eval "exec $a"\n`, 0o755);
  for (const f of ["gitconfig", ".gitconfig"]) fs.appendFileSync(`${h}/${f}`, `[core]\n\tsshCommand = ${h}/bin/ssh-here\n`);
  git(shop, "push", "-q", "origin", "main", "feat/cart");
  const save = (at, f, text, said = f) => { fs.writeFileSync(`${at}/${f}`, text); git(at, "add", f); git(at, "commit", "-qm", said); return git(at, "rev-parse", "HEAD"); };
  // Another clone moves main on, so what's here has to fetch it first.
  const other = `${h}/other`;
  git(h, "clone", "-q", bare, other);
  const main = (f, text) => { save(other, f, text); git(other, "push", "-q", "origin", "main"); return git(other, "rev-parse", "HEAD"); };
  const tree = (name, { file = `${name}.txt`, text = "x\n", push = true, pr } = {}) => {
    const at = `${h}/work/trees/${name}`;
    git(shop, "worktree", "add", "-q", "-b", `feat/${name}`, at, "main");
    const head = save(at, file, text);
    if (push) git(at, "push", "-q", "-u", "origin", `feat/${name}`);
    if (pr) w.gh.set((g) => g.repos["acme/shop"].pulls.push({ number: pr, title: name, headRefName: `feat/${name}`, headRefOid: head, state: "MERGED" }));
    return { at, head, branch: `feat/${name}` };
  };
  if (hook) w.put(`work/acme/shop/.git/hooks/${at}`, `#!/bin/sh\n${hook}\n`, 0o755);
  const sum = (at) => [git(at, "rev-parse", "HEAD"), git(at, "status", "--porcelain", "--ignored"), git(at, "ls-files", "-s"), fs.readdirSync(at).sort().filter((n) => n !== ".git").map((n) => fs.statSync(`${at}/${n}`).isFile() ? `${n} ${fs.readFileSync(`${at}/${n}`, "utf8")}` : n)];
  return { ...w, main, save, tree, sum, script: (line, allowed = true) => { w.put(".herdr/workspaces/acme/worktrees.json", { shop: { archive: line } }); w.put(".herdr/workspaces/.worktree-scripts.json", allowed ? { "acme/shop/archive": line } : {}); }, there: (t) => fs.existsSync(t.at), branches: () => git(shop, "branch", "--format=%(refname:short)").split("\n") };
}
// An engine that says nothing is waited for 5 s, and the rows are read after that: on a busy Mac that's more than until() gives by itself.
export const list = (m, more) => until(async () => { const r = await m.ask("trees", {}, more); return !r.reading && r.repos && r; }, 30000);
export const rowOf = async (m, branch) => (await list(m)).repos.flatMap((g) => g.rows).find((x) => x.branch === branch);
export const ends = (m, act) => until(async () => { const r = await m.did(act); return r.is !== "running" && r; }, 60000);
export async function press(m, call, args) { const act = args.act ?? number(), r = await m.ask(call, { act, ...args }); return r.is === "running" ? ends(m, act) : r; }
export const signed = async (m, look) => m.signed({ do: "remove", seen: look.seen, ...look.sign });

