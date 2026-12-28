// What phone-notes.test.mjs stands on: a `trash` that only moves into a folder of the made-up home, and Herdr's window with Notes open
// (notestate.js over the real folder, its files written as the window writes them). Run as a program it's a Mac's part that
// ends while it puts a note into the Trash:
//
//   end <home> <point> <call's args as JSON>   going: the card is written down and the note not touched yet; gone: right after it went
import fs from "node:fs";
import { execFile, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { NoteState } from "../mods/ws-notes/notestate.js";
import { writeTextFile } from "../mods/ws-switcher/runner/herdr.js";
import { maker } from "./phone-makes-child.mjs";

export const notesOf = (h) => `${h}/.herdr/workspaces/acme/notes`;
// Beside the person's own Trash: first on the PATH, for this process and what it starts. broken(): neither it nor the folder instead takes anything.
export function trashIn(h) {
  fs.mkdirSync(`${h}/bin`, { recursive: true });
  fs.mkdirSync(`${h}/trash`, { recursive: true });
  fs.writeFileSync(`${h}/bin/trash`, `#!/bin/sh\n[ -e "${h}/broken" ] && exit 1\nmv "$1" "${h}/trash/$(date +%s)-$$-\${1##*/}"\n`, { mode: 0o755 });
  fs.writeFileSync(`${h}/bin/gio`, "#!/bin/sh\nexit 1\n", { mode: 0o755 }); // the script's second way to a real one
  process.env.PATH = `${h}/bin:${process.env.PATH}`;
  const is = execFileSync("/bin/sh", ["-c", "command -v trash; command -v gio"], { encoding: "utf8" }).trim();
  if (is !== `${h}/bin/trash\n${h}/bin/gio`) throw new Error(`the trash of this test would be ${is}`);
}
export const broken = (h, on = true) => { if (on) { fs.writeFileSync(`${h}/broken`, ""); fs.writeFileSync(`${h}/.herdr/workspaces/.trash`, ""); } else { fs.rmSync(`${h}/broken`); fs.rmSync(`${h}/.herdr/workspaces/.trash`); } };
export const trashed = (h) => fs.readdirSync(`${h}/trash`);

export function windowOf(h, now = Date.now) {
  const dir = notesOf(h), read = (f) => fs.promises.readFile(f, "utf8").catch(() => null);
  const io = {
    read,
    async write(f, text, expected) { await writeTextFile(f, text, expected); if ((await read(f)) !== text) throw new Error("changed while it was being saved"); },
    move: (from, to) => new Promise((done) => execFile("/bin/mv", ["-n", from, to], () => done(fs.existsSync(to) && !fs.existsSync(from)))),
    exists: async (f) => fs.existsSync(f),
    async list(d) { const out = []; for (const name of fs.readdirSync(d).filter((n) => n.endsWith(".md") && !n.startsWith("."))) { const text = await read(`${d}/${name}`); if (text !== null) out.push({ name, file: `${d}/${name}`, mtime: fs.statSync(`${d}/${name}`).mtimeMs, text }); } return out; },
  };
  const w = { text: "", st: null };
  w.st = new NoteState(io, { get: () => w.text, set: (t) => { w.text = t; } }, now);
  w.st.reset("acme", dir);
  w.type = (t) => { w.text = t; w.st.typed(); return w.st.save(); };
  w.open = async (name) => { await w.st.load(); w.st.openNote(w.st.notes.find((n) => n.name === `${name}.md`)); };
  return w;
}

export const endsAt = (h, point, args) => new Promise((done) => execFile(process.execPath, [fileURLToPath(import.meta.url), "end", h, point, JSON.stringify(args)], { timeout: 60000 }, (e) => done(e?.signal === "SIGKILL")));
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , , h, point, args] = process.argv, m = maker(h), { notes } = m.writing, away = notes.away, end = () => process.kill(process.pid, "SIGKILL");
  notes.away = async (f) => { if (point === "going") end(); const r = await away(f); end(); return r; };
  await m.asks1("note_card", JSON.parse(args));
  process.exit(7);
}
