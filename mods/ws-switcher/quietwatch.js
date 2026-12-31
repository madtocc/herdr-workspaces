// Has quiet helpers looked at once a minute (bin/herdr-ws-quiet look, quietfacts.js), by the background runner while it's on,
// else by the window that leads. Should both do it for a moment, the second look finds that it's too early.

import { LOOK_MS } from "./quietfacts.js";

export class QuietWatch {
  // exec: Herdr's (or the runner's). cli(): herdr-ws-quiet's path. on(): the switch in Settings > Agents, null while it isn't read yet.
  constructor({ exec, cli, on, log = () => {}, every = LOOK_MS }) {
    Object.assign(this, { exec, cli, on, log, every, at: -Infinity, busy: false, was: null, said: null });
  }
  tick(now = Date.now()) {
    const on = this.on();
    if (on === null || this.busy) return;
    // Turned off: one more look, which forgets what it knew. Then none.
    const off = !on && this.was !== false;
    if (!off && (!on || (now >= this.at && now - this.at < this.every))) return;
    Object.assign(this, { was: on, at: now, busy: true });
    this.exec(this.cli(), ["look"], { timeout: 120000 })
      .then((r) => (r.code === 0 ? null : String(r.stderr).trim().split("\n").pop() || `it ended with ${r.code}`), (e) => String(e?.message ?? e))
      .then((why) => { this.busy = false; if (why && why !== this.said) this.log(`couldn't look at quiet helpers: ${why}`); this.said = why; });
  }
}
