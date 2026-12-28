// What a phone writes on a board and in the notes, put together: new cards and notes (makes.js), a card changed, moved and deleted
// (cardset.js), and the notes (notes.js). Each of them registers its own calls.

import { away } from "./trash.js";
import { Picks } from "./picks.js";
import { Makes } from "./makes.js";
import { CardSet } from "./cardset.js";
import { Notes } from "./notes.js";

export class Writing {
  // reads: reads.js. put: cardput.js. starts: starts.js. did: did.js. refuses(phone id): why it may not come in, or null. phones(): the list. file: makes.jsonl.
  constructor({ reads, put, starts, did, refuses, phones, file, now = Date.now, log = () => {} }) {
    // picks: what a card's column, folder and agent may be (picks.js). away(file): into the Trash (trash.js). did(x): a line for Settings > Phone (did.js board()).
    const d = { reads, put, picks: new Picks({ reads, starts }), refuses, phones, file, now, log, away: (f) => away(f, reads.homes.root), did: (x) => did.board(x) };
    this.makes = new Makes(d);
    this.cardset = new CardSet({ ...d, makes: this.makes });
    this.notes = new Notes({ ...d, makes: this.makes });
  }
  // Before a phone can come in: what the program before this one left half made.
  start() { this.makes.start(); }
}
