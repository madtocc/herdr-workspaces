// mergeloop.js: what became of a merge that gh was asked for. gh ending well is no merge: a queue only takes it in, and GitHub can be a moment
// behind. So the pull request is read again until GitHub says it, or until more looks are no use. The window's Merge (mergerun.js) and a
// phone's (phone/prmerge.js) go by it. No Herdr imports: gh and sleep are given.

import { CONFIRM_WAITS, READ_TIMEOUT, lookAgain, outcome, parsePull, viewArgs } from "./mergefacts.js";

// ask: { method, head, base }, ref: prRef's, ran: what gh pr merge answered. gh(args, ms): its answer. beat(): before each look. resumed: gh ran
// before this program did. { end: outcome()'s, now: the pull request as it was read last, or null }
export async function mergeEnd({ ask, ref, ran, gh, sleep, beat = () => {}, resumed = false }) {
  let now = null;
  for (const wait of CONFIRM_WAITS) {
    if (wait) await sleep(wait);
    beat();
    const r = await gh(viewArgs(ref), READ_TIMEOUT);
    now = (r.code === 0 ? parsePull(r.stdout) : null) ?? now;
    if (!lookAgain({ ran, now })) break;
  }
  return { end: outcome({ ask, ran, now, resumed }), now };
}
