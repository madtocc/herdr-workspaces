// A card, a note or a worktree into the Trash, by the script that the board and Notes run (ws-board/main.js TRASH): the Mac's own Trash, or a
// folder beside the workspaces where there's no command for it.

import { spawn } from "node:child_process";
import fs from "node:fs";

const LONGEST = 15000;
const SCRIPT = `
if command -v trash >/dev/null 2>&1; then trash "$1" && echo Trash && exit 0; fi
if command -v gio >/dev/null 2>&1; then gio trash "$1" && echo Trash && exit 0; fi
mkdir -p "$2" && mv "$1" "$2/$(date +%Y%m%d-%H%M%S)-$$-\${1##*/}" && echo "$2"`;

// file: its full path, a folder's too. root: ~/.herdr/workspaces, null: nothing goes in there, so without a command for the Trash it stays. Answers { to: "trash" | "folder" }, or { no: "write" }: it isn't said that it went.
// Whoever has to know looks whether the file is there.
export const away = (file, root, { longest = LONGEST } = {}) => new Promise((done) => {
  const PATH = [process.env.PATH, "/usr/bin:/bin"].filter(Boolean).join(":");
  // A group of its own: when it takes too long, the command that the script started ends with it, and moves nothing later.
  const sh = spawn("/bin/sh", ["-c", SCRIPT, "sh", file, `${root ?? "/dev/null"}/.trash`], { env: { ...process.env, PATH }, stdio: ["ignore", "pipe", "ignore"], detached: true });
  let out = "";
  const end = setTimeout(() => { try { process.kill(-sh.pid, "SIGKILL"); } catch {} }, longest);
  const say = (r) => { clearTimeout(end); done(r); };
  sh.stdout.setEncoding("utf8").on("data", (s) => { out += s; });
  sh.on("error", () => say({ no: "write" })).on("close", (code) => say(code !== 0 ? { no: "write" } : { to: out.trim().split("\n").at(-1) === "Trash" ? "trash" : "folder" }));
});

// One into the Trash, and only as it was looked at: is(bytes) says whether that's the text, asked right before the command starts. It goes
// from its own place, so the Mac's Trash can put it back there. What somebody writes while the command runs (nothing keeps a window
// from it) lies in the Trash with it. away(file): as above. Answers { to }, { no: "write" }: it's still there, or { changed: true }: it isn't
// that text, or not there at all, and nothing was done.
export async function bin(file, is, away) {
  let same = false;
  try { same = is(fs.readFileSync(file)); } catch {}
  return same ? goes(file, inoOf(file), away) : { changed: true };
}
// The same for whatever lies there, a folder too: at is inoOf() from when it was looked at, and it goes only while it's still that one.
export async function goes(file, at, away) {
  if (at === null || inoOf(file) !== at) return { changed: true };
  const went = await away(file), left = inoOf(file);
  // Gone is gone, whatever the command said. Another file with its name is somebody's new one, but not when the command failed too.
  return left !== null && (left === at || went.no) ? { no: "write" } : { to: went.to ?? "trash" };
}
export const inoOf = (file) => { try { return String(fs.lstatSync(file, { bigint: true }).ino); } catch { return null; } };
