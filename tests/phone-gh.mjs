// A stand-in for gh with a made-up GitHub in a folder, for the tests and a bench: phone-gh.mjs <folder> <gh's words>. Nothing leaves this computer.
//
//   state.json   { login, down?, before?, repos: { "acme/shop": { viewerPermission?, methods?, preferred?, deletes?, queue?, parent?, pulls: [pull] } } }
//     pull: as GraphQL has it, as far as a test says it (number, title, body, state, isDraft, headRefOid, headRefName, baseRefName, …), and checks: [{ name,
//     status, conclusion, … }], files: [{ filename, status, additions, deletions, patch }]
//     down: "offline", "signed_out", "limit", or a number of ms after which it answers
//     before: { "pr view": { repo, number, set } }: what changes right before the first such call is answered, once
//     fails: what gh says instead of making one
//     cut: the line breaks right after the next pull request is made: gh says so, and not that there's one. "away": and GitHub is away from then on
//     late: how many reads after a merge still say open
//     after: { down, fails? }: from the end of the next merge on GitHub is away, and with fails gh didn't hear that it merged. queue "quiet": gh says nothing of it
//   calls        one line of JSON for each call: its words
//   deeds        one line for each merge, pull request made or marked ready
//   hold         while it's there, a merge or a pull request that was made doesn't answer
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const FILE = (dir) => `${dir}/state.json`;
export const github = (dir) => JSON.parse(fs.readFileSync(FILE(dir), "utf8"));
export function change(dir, fn) { const s = fs.existsSync(FILE(dir)) ? github(dir) : { login: "sam-demo", repos: {} }; fn(s); fs.mkdirSync(dir, { recursive: true }); const tmp = `${FILE(dir)}.${process.pid}`; fs.writeFileSync(tmp, JSON.stringify(s)); fs.renameSync(tmp, FILE(dir)); return s; }
export const linesOf = (dir, f) => { try { return fs.readFileSync(`${dir}/${f}`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };

const WHEN = "2026-12-30T10:00:00Z", list = (nodes) => ({ totalCount: nodes.length, nodes });
const full = (s, repo, p) => ({
  number: p.number, url: `https://github.com/${repo}/pull/${p.number}`, title: "A change", body: "", state: "OPEN", isDraft: false, mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", reviewDecision: null, headRefOid: "a".repeat(40), headRefName: "feat/x", baseRefName: "main",
  isCrossRepository: false, isInMergeQueue: false, isMergeQueueEnabled: Boolean(s.repos[repo].queue), mergeQueueEntry: null, autoMergeRequest: null, createdAt: WHEN, updatedAt: WHEN, mergedAt: null, author: { login: s.login }, reviewRequests: { totalCount: 0 }, additions: 1, deletions: 0,
  changedFiles: p.files?.length ?? 0, commits: { totalCount: 1 }, reviews: list([]), comments: list([]), reviewThreads: list([]), ...p,
  files: list((p.files ?? []).map((f) => ({ path: f.filename, additions: f.additions, deletions: f.deletions, changeType: { added: "ADDED", removed: "DELETED", renamed: "RENAMED" }[f.status] ?? "MODIFIED" }))),
});
const checks = (p) => (p.checks ?? []).map((c) => ({ __typename: "CheckRun", status: "COMPLETED", conclusion: "SUCCESS", startedAt: WHEN, completedAt: WHEN, detailsUrl: "https://github.com/x", ...c }));
const node = (s, repo, p) => ({ ...full(s, repo, p), last: { nodes: [{ commit: { oid: p.headRefOid ?? "a".repeat(40), messageHeadline: p.last ?? p.title ?? "A change", committedDate: WHEN, statusCheckRollup: { contexts: list(checks(p)) } } }] } });
const repoNode = (s, repo) => { const r = s.repos[repo], m = r.methods ?? ["squash", "rebase"]; return { nameWithOwner: r.name ?? repo, parent: r.parent ? { nameWithOwner: r.parent } : null, viewerPermission: r.viewerPermission ?? "WRITE", viewerDefaultMergeMethod: r.preferred ?? "SQUASH", squashMergeAllowed: m.includes("squash"), mergeCommitAllowed: m.includes("merge"), rebaseMergeAllowed: m.includes("rebase"), deleteBranchOnMerge: r.deletes === true }; };

function gh(dir, args) {
  const out = (o) => { process.stdout.write(typeof o === "string" ? o : JSON.stringify(o)); return 0; }, err = (t, code = 1) => { process.stderr.write(`${t}\n`); return code; };
  const say = (f, o) => fs.appendFileSync(`${dir}/${f}`, `${JSON.stringify(o)}\n`), opt = (...k) => { const i = args.findIndex((a) => k.includes(a)); return i < 0 ? undefined : args[i + 1]; };
  say("calls", args);
  args = args.flatMap((a) => (/^--[a-z-]+=/.test(a) ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a]));
  let s = github(dir);
  const what = `${args[0]} ${args[1]}`, first = s.before?.[what];
  if (first) s = change(dir, (g) => { delete g.before[what]; Object.assign(g.repos[first.repo].pulls.find((p) => p.number === first.number), first.set); });
  if (s.down === "offline") return err("error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com");
  if (s.down === "signed_out") return err("To get started with GitHub CLI, please run:  gh auth login", 4);
  if (s.down === "limit") return err("gh: API rate limit exceeded for user ID 1. (HTTP 403)");
  const its = (r) => Object.keys(s.repos).find((k) => k === String(r ?? "").toLowerCase()), missing = (kind, r) => ({ type: "NOT_FOUND", path: [kind], message: `Could not resolve to a ${kind} with the name '${r}'.` });
  // A merge that GitHub did and doesn't say yet.
  const read = (repo, n) => { const p = s.repos[repo].pulls.find((x) => x.number === Number(n)); if (p?.state === "MERGED" && s.late > 0) { change(dir, (g) => { g.late--; }); return { ...p, state: "OPEN", mergedAt: null }; } return p; };
  if (what === "api graphql") {
    const v = {}; let q = "";
    for (let i = 2; i < args.length; i++) if (args[i] === "-f" || args[i] === "-F") { const w = args[++i], at = w.indexOf("="), k = w.slice(0, at), x = w.slice(at + 1); if (k === "query") q = x[0] === "@" ? fs.readFileSync(x.slice(1), "utf8") : x; else v[k] = x; }
    const data = { viewer: { login: s.login }, rateLimit: { remaining: s.remaining ?? 4900, resetAt: "2026-12-30T11:00:00Z" } }, errors = [];
    if (/^query Lists/.test(q)) for (let i = 0; `o${i}` in v; i++) { const r = its(`${v[`o${i}`]}/${v[`n${i}`]}`); if (!r) { data[`r${i}`] = null; errors.push({ ...missing("Repository", v[`n${i}`]), path: [`r${i}`] }); } else data[`r${i}`] = { ...repoNode(s, r), pullRequests: list(s.repos[r].pulls.filter((p) => (p.state ?? "OPEN") === "OPEN").map((p) => node(s, r, p))) }; }
    else { const r = its(`${v.owner}/${v.name}`), p = r && read(r, v.number); if (!r) { data.repository = null; errors.push(missing("Repository", v.name)); } else { data.repository = { ...repoNode(s, r), pullRequest: p ? node(s, r, p) : null }; if (!p) errors.push(missing("PullRequest", v.number)); } }
    out({ data, ...(errors.length && { errors }) });
    return errors.length ? err(`gh: ${errors[0].message}`) : 0;
  }
  if (args[0] === "api") {
    const [, r, n, q] = /^repos\/([^/]+\/[^/]+)\/pulls\/(\d+)\/files\??(.*)$/.exec(args.find((a) => a.startsWith("repos/")) ?? "") ?? [], repo = its(r), p = repo && read(repo, n), page = Number(new URLSearchParams(q).get("page") ?? 1);
    return p ? out((p.files ?? []).map((f) => ({ status: "modified", additions: 0, deletions: 0, ...f })).slice((page - 1) * 100, page * 100)) : err("gh: Not Found (HTTP 404)");
  }
  const repo = its(opt("--repo", "-R") ?? args[2]), dash = args.indexOf("--"), named = dash > 0 ? args[dash + 1] : args[2]; // a number, or a branch
  const n = repo && what === "pr view" && !/^\d+$/.test(named) ? s.repos[repo].pulls.findLast((p) => p.headRefName === named)?.number : named;
  if (!repo) return err(`GraphQL: Could not resolve to a Repository with the name '${opt("--repo", "-R")}'. (repository)`);
  if (what === "repo view") return out(repoNode(s, repo));
  const view = (p) => { const f = full(s, repo, p); return { ...f, statusCheckRollup: checks(p), reviews: f.reviews.nodes ?? f.reviews, comments: f.comments.nodes ?? f.comments, files: f.files.nodes }; }, only = (o) => { const f = opt("--json")?.split(","); return f ? Object.fromEntries(f.map((k) => [k, o[k]])) : o; };
  if (what === "pr list") { const st = (opt("--state") ?? "open").toUpperCase(), head = opt("--head"); return out(s.repos[repo].pulls.filter((p) => (st === "ALL" || (p.state ?? "OPEN") === st) && (!head || p.headRefName === head)).sort((a, b) => b.number - a.number).slice(0, Number(opt("--limit") ?? 30)).map((p) => only(view(p)))); }
  if (what === "pr create") {
    const branch = opt("--head"), had = s.repos[repo].pulls.find((p) => p.headRefName === branch && (p.state ?? "OPEN") === "OPEN"), url = (k) => `https://github.com/${repo}/pull/${k}`;
    if (had) return err(`a pull request for branch "${branch}" into branch "${had.baseRefName}" already exists:\n${url(had.number)}`);
    if (s.fails) return err(s.fails);
    const number = Math.max(0, ...s.repos[repo].pulls.map((p) => p.number)) + 1, body = opt("--body-file") ? fs.readFileSync(opt("--body-file"), "utf8") : opt("--body") ?? "";
    change(dir, (g) => g.repos[repo].pulls.push({ number, title: opt("--title"), body, headRefName: branch, baseRefName: opt("--base") ?? "main", isDraft: args.includes("--draft"), ...(g.pushed && { headRefOid: g.pushed }) }));
    say("deeds", { do: "create", repo, number, draft: args.includes("--draft") });
    while (fs.existsSync(`${dir}/hold`)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30);
    if (s.cut) { change(dir, (g) => { if (g.cut === "away") g.down = "offline"; delete g.cut; }); return err('Post "https://api.github.com/graphql": read tcp: connection reset by peer'); }
    return out(`${url(number)}\n`);
  }
  const p = read(repo, n);
  if (!p && what === "pr view" && !/^\d+$/.test(named)) return err(`no pull requests found for branch "${named}"`);
  if (!p) return err(`GraphQL: Could not resolve to a PullRequest with the number of ${n}. (repository.pullRequest)`);
  if (what === "pr view") return out(only(view(p)));
  if (what === "pr ready") { change(dir, (g) => { g.repos[repo].pulls.find((x) => x.number === Number(n)).isDraft = false; }); say("deeds", { do: "ready", repo, number: Number(n) }); return 0; }
  if (what === "pr merge") {
    const now = full(s, repo, p), head = opt("--match-head-commit");
    if (now.state === "MERGED") { process.stderr.write(`! Pull request ${repo}#${n} was already merged\n`); return 0; }
    if (head && head !== now.headRefOid) return err("GraphQL: Head branch was modified. Review and try the merge again. (mergePullRequest)");
    if (s.repos[repo].refuses) return err(`X Pull request ${repo}#${n} is not mergeable: ${s.repos[repo].refuses}`);
    const queue = Boolean(s.repos[repo].queue);
    change(dir, (g) => Object.assign(g.repos[repo].pulls.find((x) => x.number === Number(n)), queue ? { isInMergeQueue: true, mergeQueueEntry: { position: 1 } } : { state: "MERGED", mergedAt: WHEN }));
    say("deeds", { do: queue ? "queue" : "merge", repo, number: Number(n), head, how: args.find((a) => ["--squash", "--merge", "--rebase"].includes(a)) });
    if (queue && s.repos[repo].queue !== "quiet") process.stderr.write(`✓ Pull request ${repo}#${n} will be added to the merge queue for main when ready\n`);
    while (fs.existsSync(`${dir}/hold`)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30);
    if (s.after) { change(dir, (g) => { g.down = g.after.down; delete g.after; }); if (s.after.fails) return err(s.after.fails === true ? "error connecting to api.github.com" : s.after.fails); }
    return 0;
  }
  return err(`unknown command "${what}"`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [dir, ...args] = process.argv.slice(2), { down } = github(dir);
  if (typeof down === "number") await new Promise((r) => setTimeout(r, down));
  process.exitCode = gh(dir, args);
}
