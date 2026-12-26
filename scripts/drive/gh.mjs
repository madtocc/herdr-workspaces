#!/usr/bin/env node
// gh in the sandbox: answers from the demo's pull requests (github.json beside its programs), as the stand-in does. GitHub
// is never asked. What would change it changes only that file, and is noted as held back.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { TOOLS } from "./programs.mjs";

const at = process.env.WS_DRIVE_DIR, file = join(at, "github.json"), args = process.argv.slice(2);
const git = (...a) => { const r = spawnSync("git", a, { encoding: "utf8" }); return r.status === 0 ? r.stdout.trim() : ""; };
const github = JSON.parse(readFileSync(file, "utf8")), was = JSON.stringify(github);
const r = TOOLS.gh(args, { host: { state: { github }, now: Date.now() }, remote: git("config", "--get", "remote.origin.url").replace(/^.*github\.com[/:]/, "").replace(/\.git$/, "") || null, branch: git("branch", "--show-current") }) ?? { code: 1, stdout: "", stderr: `the sandbox's gh doesn't know: gh ${args.join(" ")}\n` };
if (JSON.stringify(github) !== was) writeFileSync(`${file}`, JSON.stringify(github));
if (r.wrote) appendFileSync(join(dirname(file), "held.log"), `gh ${args.join(" ").replace(/\s+/g, " ")}\n`);
process.stdout.write(r.stdout);
process.stderr.write(r.stderr);
process.exitCode = r.code;
