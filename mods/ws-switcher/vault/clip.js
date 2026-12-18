// A Standard value on the clipboard (herdr-ws-secret copy), and emptied again COPY_CLEAR_S later
// when nothing replaced it. The value goes to the clipboard command on its stdin, never in an
// argument or the environment, and never to this process's own output.
//
// macOS: osascript's JavaScript writes it through NSPasteboard, marked concealed
// (org.nspasteboard.ConcealedType: clipboard managers such as Raycast, Maccy and 1Password don't
// keep or show it) and for this Mac only (no Universal Clipboard to other devices). The clearer
// knows the pasteboard's change count after the copy and empties it only if that's unchanged.
// Elsewhere: wl-copy, xclip or PowerShell (as Secrets' own COPY), and the clearer compares a
// SHA-256 of what the clipboard holds then, handed over on its stdin.
//
// HERDR_VAULT_PASTEBOARD names a private pasteboard to use instead of the general one (macOS, the
// tests): it changes where the copy goes, nothing about which secrets may be copied.
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { fail } from "./base.js";

const MAC_BOARD = `
ObjC.import("AppKit");
function board() {
  const name = $.NSProcessInfo.processInfo.environment.objectForKey("HERDR_VAULT_PASTEBOARD");
  return name && name.js ? $.NSPasteboard.pasteboardWithName(name) : $.NSPasteboard.generalPasteboard;
}`;

// Reads the value from stdin, puts it on the board, prints the change count.
const MAC_COPY = `${MAC_BOARD}
function run() {
  const data = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
  const text = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding);
  if (!text || text.isNil()) throw new Error("the value isn't UTF-8");
  const pb = board();
  pb.prepareForNewContentsWithOptions(1); // NSPasteboardContentsCurrentHostOnly
  if (!pb.setStringForType(text, "public.utf8-plain-text")) throw new Error("the pasteboard refused it");
  pb.setStringForType($(""), "org.nspasteboard.ConcealedType");
  return String(pb.changeCount);
}`;

// argv: the change count after the copy. Empties the board if it's still that.
const MAC_CLEAR = `${MAC_BOARD}
function run(argv) {
  const pb = board();
  if (String(pb.changeCount) === String(argv[0])) { pb.clearContents; return "cleared"; }
  return "kept";
}`;

function mac() { return process.platform === "darwin"; }

// The commands elsewhere, first one found: { copy: [cmd, args], read: [cmd, args], clear: [cmd, args, input] }.
function otherTool() {
  const has = (c) => spawnSync(process.platform === "win32" ? "where" : "sh", process.platform === "win32" ? [c] : ["-c", `command -v ${c}`], { stdio: "ignore" }).status === 0;
  if (process.platform !== "win32") {
    if (has("wl-copy") && has("wl-paste")) return { copy: ["wl-copy", []], read: ["wl-paste", ["-n"]], clear: ["wl-copy", ["--clear"], ""] };
    if (has("xclip")) return { copy: ["xclip", ["-selection", "clipboard", "-i"]], read: ["xclip", ["-selection", "clipboard", "-o"]], clear: ["xclip", ["-selection", "clipboard", "-i"], ""] };
  }
  const ps = process.platform === "win32" ? "powershell" : has("powershell") ? "powershell" : has("pwsh") ? "pwsh" : null;
  if (ps) {
    const pre = "$ErrorActionPreference = 'Stop'; [Console]::InputEncoding = [Text.Encoding]::UTF8; [Console]::OutputEncoding = [Text.Encoding]::UTF8; ";
    const a = (cmd) => ["-NoProfile", "-NonInteractive", "-Command", pre + cmd];
    return {
      copy: [ps, a("Set-Clipboard -Value ([Console]::In.ReadToEnd())")],
      read: [ps, a("[Console]::Out.Write((Get-Clipboard -Raw))")],
      clear: [ps, a("Set-Clipboard -Value $null"), ""],
    };
  }
  return null;
}

const NO_TOOL = "no clipboard command here (wl-copy and wl-paste, xclip, or PowerShell)";

// Puts value on the clipboard: { token } for clearLater. The command's own words never carry it.
export function copyText(value) {
  if (mac()) {
    const r = spawnSync("osascript", ["-l", "JavaScript", "-e", MAC_COPY], { input: Buffer.from(value, "utf8"), encoding: "utf8", timeout: 15000 });
    const count = String(r.stdout || "").trim();
    if (r.status !== 0 || !/^\d+$/.test(count)) throw fail("failed", "the clipboard didn't take it (osascript failed)");
    return { kind: "mac", token: count };
  }
  const t = otherTool();
  if (!t) throw fail("failed", NO_TOOL);
  // wl-copy and xclip stay behind to serve the clipboard: their output goes nowhere, so they don't
  // hold a pipe this waits on.
  const r = spawnSync(t.copy[0], t.copy[1], { input: Buffer.from(value, "utf8"), stdio: ["pipe", "ignore", "ignore"], timeout: 15000 });
  if (r.status !== 0) throw fail("failed", `the clipboard didn't take it (${t.copy[0]} failed)`);
  return { kind: "hash", token: crypto.createHash("sha256").update(value, "utf8").digest("hex") };
}

// Starts the clearer, apart from this process (it outlives it): after seconds, the clipboard is
// emptied if it still holds what copyText put there. Resolves once the clearer has what it needs.
export function clearLater(copied, seconds) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url)], {
      detached: true, stdio: ["pipe", "ignore", "ignore"], env: { ...process.env, HERDR_VAULT_CLEARER: "1" },
    });
    child.on("error", () => resolve(false));
    child.stdin.on("error", () => resolve(false));
    child.stdin.end(JSON.stringify({ ...copied, seconds }) + "\n", () => { child.unref(); resolve(true); });
  });
}

// ---- the clearer (this file run on its own) ----

function readStdin() {
  return new Promise((resolve) => {
    const parts = [];
    process.stdin.on("data", (d) => parts.push(d));
    process.stdin.on("end", () => resolve(Buffer.concat(parts).toString("utf8")));
    process.stdin.on("error", () => resolve(""));
  });
}

async function clearer() {
  let job;
  try { job = JSON.parse(await readStdin()); } catch { return; }
  const ms = Math.max(0, Math.min(600, Number(job.seconds) || 0)) * 1000;
  await new Promise((r) => setTimeout(r, ms));
  if (job.kind === "mac") {
    spawnSync("osascript", ["-l", "JavaScript", "-e", MAC_CLEAR, String(job.token)], { stdio: "ignore", timeout: 15000 });
    return;
  }
  const t = otherTool();
  if (!t) return;
  const now = spawnSync(t.read[0], t.read[1], { stdio: ["ignore", "pipe", "ignore"], timeout: 15000, maxBuffer: 16 * 1024 * 1024 });
  if (now.status !== 0) return;
  const hash = crypto.createHash("sha256").update(now.stdout || Buffer.alloc(0)).digest("hex");
  if (hash !== job.token) return;
  spawnSync(t.clear[0], t.clear[1], { input: t.clear[2], stdio: ["pipe", "ignore", "ignore"], timeout: 15000 });
}

if (process.env.HERDR_VAULT_CLEARER === "1" && process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  delete process.env.HERDR_VAULT_CLEARER;
  clearer().finally(() => process.exit(0));
}
