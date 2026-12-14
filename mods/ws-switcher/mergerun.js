// mergerun.js: merges the pull requests the Merge dialog (ws-changes/mergedialog.js) asks for in shared MERGE_KEY. It runs
// in the switcher's sidebar copy, not in the dialog, because a dialog's tasks end when it closes: closed while GitHub
// works, the merge still goes through, its row still ends at Merged, and a refusal is a toast. mergefacts.js has the
// rules and the entries' shape.
//
//   - One merge per pull request: an ask is taken ("merging") before anything waits, and a second one, from another
//     screen, follows the entry that's there (withAsk).
//   - `gh pr merge` with the commit the dialog showed (--match-head-commit), then the pull request read again until
//     GitHub says merged. gh ending well is never taken for a merge: with a merge queue it only queues it.
//   - Started again (Herdr restarted, this mod reloaded), an ask from before is dropped and a merge that was under way is
//     looked up, never run a second time (atStart).

import { shared, setShared, notify } from "herdr";
import { exec } from "./posix.js";
import { MERGE_KEY, MERGE_OPEN_KEY, MERGE_TIMEOUT, READ_TIMEOUT, CONFIRM_WAITS, prRef, viewArgs, mergeArgs, parsePull, gaveUp, outcome, lookAgain, asksToTake, atStart, pruned, dialogOpen, endToast } from "./mergefacts.js";

const gh = (args, timeout) => exec("gh", args, { timeout }).catch(gaveUp);

export class MergeRunner {
  constructor() { this.running = new Set(); }

  start(cx) {
    const { marks, resume } = atStart(shared(MERGE_KEY), this.running, Date.now());
    if (marks) setShared(MERGE_KEY, marks);
    for (const m of resume) this.run(m, cx, true);
  }

  // Every 500 ms (main.js).
  tick(cx) {
    for (const m of asksToTake(shared(MERGE_KEY), this.running, Date.now())) this.run(m, cx);
    const left = pruned(shared(MERGE_KEY), this.running, Date.now());
    if (left) setShared(MERGE_KEY, left);
  }

  put(m, fields) {
    setShared(MERGE_KEY, { ...(shared(MERGE_KEY) ?? {}), [m.key]: { ...m, ...fields, at: Date.now() } });
  }

  // One merge, from its ask to what GitHub says became of it. resumed: gh ran before this copy started.
  run(m, cx, resumed = false) {
    this.running.add(m.key);
    this.put(m, { state: "merging" });
    cx.spawn(async (cx) => {
      let end = null;
      try {
        const ref = prRef(m.url), args = ref?.key === m.key ? mergeArgs(ref, m) : null;
        if (!args) end = { result: "refused", line: "That pull request can't be merged from here." };
        else {
          const ran = resumed ? { code: null, stdout: "", stderr: "" } : await gh(args, MERGE_TIMEOUT);
          let now = null;
          for (const wait of CONFIRM_WAITS) {
            if (wait) await cx.sleep(wait);
            this.put(m, { state: "merging" }); // still at it (MERGING_KEEP)
            const r = await gh(viewArgs(ref), READ_TIMEOUT);
            now = (r.code === 0 ? parsePull(r.stdout) : null) ?? now;
            if (!lookAgain({ ran, now })) break;
          }
          end = { ...outcome({ ask: m, ran, now, resumed }), ...(now?.state === "merged" && now.head ? { head: now.head } : {}) };
        }
      } catch (e) {
        end = { result: "unconfirmed", line: `Merging it stopped half way (${String(e?.message ?? e)}). Look at it on GitHub.` };
      }
      this.running.delete(m.key);
      const done = { ...m, ...end, state: "done" };
      this.put(done, {});
      const toast = dialogOpen(shared(MERGE_OPEN_KEY), m.key, Date.now()) ? null : endToast(done);
      if (toast) notify(toast);
    });
  }
}
