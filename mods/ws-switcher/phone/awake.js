// macOS's own caffeinate: it holds the Mac awake until that program ends, also after this one has. For what a phone asked for and
// nobody at the Mac waits on: an episode being made (listens.js), a push or a merge (longs.js).

import { spawn } from "node:child_process";

export const keepAwake = (pid) => { if (process.platform === "darwin") spawn("/usr/bin/caffeinate", ["-i", "-w", String(pid)], { detached: true, stdio: "ignore" }).on("error", () => {}).unref(); };
