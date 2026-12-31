// Which repos on GitHub a workspace has, and whether a phone may do something in one of its checkouts. Made anew from the Mac's own
// folders each time something is named, so a name from the phone counts only while this list has it.
//
// A repo that reaches out of the workspace, or has a folder in it that isn't this workspace's to show, is in no list and only the Mac
// itself does anything in it. That's said in one word for all such reasons, so nothing tells which it was.

import fs from "node:fs";
import * as boxed from "./git.js";
import { holds, inside, isDark, same } from "./fence.js";
import { no } from "./homes.js";
import { ghHosts, read, remotesOf, repoKey, toolEnv } from "./tools.js";

const stampOf = (f) => { try { const s = fs.statSync(f); return `${s.mtimeMs} ${s.size}`; } catch { return null; } };

export class Remotes {
  // files: files.js, for its fence. git, ssh: for a test.
  constructor({ files, home, dir, git = boxed, ssh = "/usr/bin/ssh" }) { Object.assign(this, { files, home, dir, git, ssh, kept: new Map(), hosts: new Map() }); }

  // The checkout behind a place's key: { place, repo } (repo: git.js repoOf()), or { why: "mac" }. A key this workspace doesn't have: not_there.
  async may(ws, key) {
    const ground = await this.files.fence.ground(ws), place = ground.places.find((p) => p.key === key);
    if (!place || place.gone) throw no("not_there");
    const repo = await this.git.repoOf(ground, place.at);
    return repo && !repo.why && this.whole(ground, repo) && same(repo.top, place.at) ? { place, repo } : { why: "mac" };
  }
  // Whether all of a repo's folder is this workspace's.
  whole(ground, repo) { return !repo.only && !repo.off.length && [repo.top, repo.git, repo.common].every((d) => inside(ground, d) && !isDark(ground, d)) && !ground.dark.some((d) => holds(repo.top, d)); }

  // { places, repos: [{ key, host, repo: "owner/name", name, places }], none? }, in the order of Files' places. name: the project's. places: its
  // checkouts here. none: "no_repo", or "no_github" when none of the repos has a remote there. More than one remote of a repo counts: a pull request of a
  // fork's is in the repo it was forked from.
  async of(ws) {
    const ground = await this.files.fence.ground(ws), heads = ground.places.filter((p) => p.kind !== "tree" && p.git && !p.gone), repos = [];
    let some = false;
    const all = await Promise.all(heads.map(async (p) => {
      const repo = await this.git.repoOf(ground, p.at);
      if (!repo || repo.why || !this.whole(ground, repo)) return null;
      some = true;
      return { p, remotes: await this.remotes(repo) };
    }));
    for (const it of all) for (const r of it?.remotes ?? []) {
      const key = repoKey(r), places = ground.places.filter((x) => !x.gone && (x === it.p || x.of === it.p.key)), had = repos.find((x) => x.key === key);
      if (had) { had.places.push(...places.filter((x) => !had.places.includes(x))); if (r.name === "origin") had.remote = r.name; }
      else repos.push({ key, host: r.host, repo: r.repo, name: it.p.name, remote: r.name, places });
    }
    return { repos, ...(repos.length ? {} : { none: some ? "no_github" : "no_repo" }) };
  }
  async find(ws, key) {
    const it = (await this.of(ws)).repos.find((r) => r.key === key);
    if (!it) throw no("not_there");
    return it;
  }
  // origin and upstream, as far as they're on GitHub. Kept until the repo's settings are others.
  async remotes(repo) {
    const stamp = stampOf(`${repo.common}/config`), had = this.kept.get(repo.common);
    if (had && had.stamp === stamp) return had.list;
    const r = await this.git.run(repo, ["remote", "-v"]), list = [];
    if (r.code !== 0) return had?.list ?? [];
    for (const name of ["origin", "upstream"]) for (const m of remotesOf(r.out.toString("utf8"))) if (m.name === name) { const host = await this.hostOf(m); if (host) list.push({ name, host, repo: m.repo }); }
    this.kept.set(repo.common, { stamp, list });
    if (this.kept.size > 500) this.kept.delete(this.kept.keys().next().value);
    return list;
  }
  // The GitHub behind a remote's host, or null. ssh's settings may have a name of their own for it, which only ssh can say.
  async hostOf({ host, ssh }) {
    const known = ghHosts(this.home), its = (h) => (h === "ssh.github.com" ? "github.com" : known.has(h) || /^[a-z0-9-]+\.ghe\.com$/.test(h) ? h : null);
    if (its(host) || !ssh || !/^[a-z0-9][\w.-]*$/.test(host)) return its(host);
    if (!this.hosts.has(host)) {
      const r = await read(this.ssh, ["-G", host], { env: toolEnv(this.home, this.dir), cwd: this.dir, within: 3000 });
      if (r.code !== 0) return null;
      this.hosts.set(host, /^hostname (\S+)$/im.exec(r.stdout)?.[1]?.toLowerCase() ?? host);
    }
    return its(this.hosts.get(host));
  }
}
