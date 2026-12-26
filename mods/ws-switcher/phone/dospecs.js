// What a phone changes under Specs: on or off, Keep new decisions, Who accepts, Build style. herdr-ws-spec `change` gets
// the message as it came, checks it once more by itself (the phone, its signature or its switch, this Mac, the number, what
// stood there) and writes it. This hands it over and says what became of it.
//
// Once it's handed over it goes on to its end, whatever becomes of the line or of this program: it runs in a group of its
// own, and all it needs is in its input. One that hangs is ended after 60 seconds. Without an answer nobody can say whether
// it counts, so it's "unsure", never "in": judge() asks for it later.

import { spawn } from "node:child_process";
import { SAFE_ID } from "../specfacts.js";
import { no as stop } from "./homes.js";

export const DOES = ["specs", "keep", "accept", "style"];
const LONGEST = 60000;
// The command's words for why not, as a phone may hear them. An agent's own refusal: it needs a signature.
const WHY = { ...Object.fromEntries(["changed", "broken", "scratch", "off", "unsafe", "write", "busy", "number", "signature", "phone", "mac", "clock", "version", "text", "not_there", "stopped"].map((w) => [w, w])), agent: "signature" };
const UNSURE = { is: "unsure" };

export class DoSpecs {
  // node, bin: herdr-ws-spec and what runs it. path(): the PATH it gets. longest: ms, for a test.
  constructor({ home, bin, node, path, log = () => {}, longest = LONGEST }) { Object.assign(this, { DOES, home, bin, node, path, log, longest }); }

  // ws: the workspace (its id is in the message too). parts: changefacts.js. ctx.message: { text, sig (null: there was none) }.
  // Answers { is: "in", now, same? (it was so already) }, { is: "no", why, now? } or { is: "unsure" }.
  // A folder may have a name that the command takes for no workspace's (a blank in it, say): there Specs can't be used on
  // this Mac either, and a phone hears so before anything is begun.
  async act(ws, parts, ctx) {
    if (!SAFE_ID.test(parts.ws)) throw stop("failed", "herdr-ws-spec doesn't know a workspace by this name");
    const { text, sig } = ctx.message, PATH = await this.path(), why = ctx.still();
    if (why) return { is: "no", why };
    ctx.begin(parts.was, parts.to);
    const o = await this.run(parts.ws, [], JSON.stringify({ text, sig }), PATH);
    if (o?.is === "in") return { is: "in", now: o.now, ...(o.same ? { same: true } : {}) };
    // Used up before it came: nothing was written, and nothing will be under this number.
    if (o?.is === "never") return { is: "no", why: "number" };
    if (o?.is !== "no" || !Object.hasOwn(WHY, o.why)) return UNSURE;
    return { is: "no", why: WHY[o.why], ...(o.now === undefined ? {} : { now: o.now }) };
  }
  // entry: { act (the number), phone (its id), ws (its id) } of one that was begun here and never ended. A promise of
  // "in", "never", "unsure" or "later" (it can't be told yet). A number the command never saw is used up by asking.
  async judge({ act, phone, ws }) {
    const o = await this.run(ws, ["--did", act, "--phone", phone], "", await this.path());
    // Refused: it never counted, and can't any more.
    return o?.is === "in" ? "in" : o?.is === "never" || o?.is === "no" ? "never" : o?.is === "unsure" ? "unsure" : "later";
  }

  // The command's answer as an object, or null. Without `hc` on its PATH, which would start the engine.
  run(ws, args, input, PATH) {
    return new Promise((done) => {
      let text = "";
      const end = (o, said) => { clearTimeout(late); if (said) this.log(`herdr-ws-spec change: ${said}`); done(o); };
      const child = spawn(this.node, [this.bin, "--workspace", ws, "change", ...args, "--json"], { cwd: this.home, env: { HOME: this.home, PATH }, detached: true, stdio: ["pipe", "pipe", "ignore"] });
      const late = setTimeout(() => { child.kill("SIGKILL"); end(null, "it took too long"); }, this.longest);
      child.on("error", (e) => end(null, e.code ?? "didn't start"));
      child.stdin.on("error", () => {});
      child.stdin.end(input);
      child.stdout.on("data", (b) => { text += b; });
      child.on("close", (code) => {
        let o = null;
        try { o = JSON.parse(text); } catch {}
        if (typeof o?.is === "string") end(o); else end(null, `no answer (exit ${code})`);
      });
      child.unref();
    });
  }
}
