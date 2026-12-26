// The calls with which a phone changes a workspace's settings, and asks what became of a press. The page itself is the call
// `settings` (settings.js, in reads.js); what has to be signed, and the texts, are change.js.
//
//   settings_set { ws, act, what, was, to }   one setting (setting.js)
//   settings_check { ws, account, act }       Check again of a connected account (accounts.js)
//   settings_change, settings_text, settings_try   change.js
//   settings_did { ws, act }                  what became of a press, whichever it was
//
// Each press has a number of its own, whichever call it came with: one that was used or burned with one is no number for
// another, also after a restart.

import { Accounts } from "./accounts.js";
import { Sets } from "./setting.js";
import { Changes } from "./change.js";
import { Before } from "./before.js";
import { DoSpecs } from "./dospecs.js";
import { DoTexts } from "./dotexts.js";
import { DoProjects } from "./doprojects.js";

export class SetCalls {
  // reads: reads.js. dir: ~/.herdr/phone. book: book.js. phones(): the list as it is now. refuses(phone id): why it may not come
  // in, or null. sets, checks, changes: what a test sets of the three.
  constructor({ reads, dir, node, book, phones, refuses, now, log, sets = {}, checks = {}, changes = {} }) {
    const { gate, homes, settings, papers } = reads, on = (id) => gate.look().on.some((d) => d.id === id);
    this.sets = new Sets({ dir, gate, homes, phones, refuses, now, log, ...sets });
    this.accounts = new Accounts({ home: homes.home, dir, node, now, log, onChange: (ws) => settings.touched(ws), may: ({ ws, phone }) => !refuses(phone) && on(ws), ...checks });
    const before = new Before({ dir: `${dir}/before`, now, log }), areas = [
      new DoTexts({ dir, gate, homes, before, log }), new DoProjects({ gate, homes, log }), new DoSpecs({ home: homes.home, bin: papers.bin, node, path: () => papers.path(), log }),
    ];
    this.changes = new Changes({ reads, dir, book, refuses, sets: this.sets, before, areas, used: (n) => Boolean(this.accounts.pressed(n)), now, log, ...changes });
    settings.rows = (def) => this.accounts.rows(def);
    settings.phoneOf = (id) => phones().find((p) => p.id === id && !p.removed) ?? null;
    gate.add("settings_set", "one", (phone, a, _l, [ws]) => (this.accounts.pressed(a.act) ? { is: "no", why: "number" } : this.sets.set(phone, a, ws)))
      .add("settings_check", "one", (phone, a, _l, [ws]) => (this.sets.presses.of({ act: a.act, phone: phone.id, ws: ws.id }) ? { is: "no", why: "number" } : this.accounts.check(phone, a, ws)))
      // The accounts first: the settings burn a number that they don't know.
      .add("settings_did", "one", (phone, a, _l, [ws]) => this.accounts.did(a.act, ws) ?? this.changes.did(phone, a, ws));
  }
  // Before a phone can come in: what the program before this left half done.
  async start() { this.accounts.start(); await this.changes.start(); await this.sets.start(); }
  // Every few seconds.
  look() { this.changes.look(); }
  stop() { this.accounts.stop(); }
}
