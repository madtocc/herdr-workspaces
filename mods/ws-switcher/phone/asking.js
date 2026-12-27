// Which asking a question is: 8 signs that are other ones each time an agent begins to ask, also with the very same words. A
// question's id is made of its words, so an alert's button would answer whatever asks the same later.
//
// The engine's time and turn move only when an agent did something else in between: with two questions waiting at once it says
// twice that it asks, and both stay. So what counts is how often it said that (engine.js questions(), where a gap in what was
// heard counts as many). That's this worker's own count and begins anew with it, and `born` keeps it apart from the one before:
// after a new worker or engine the same question has other signs, which each phone is told, and never old signs a new question.
// What no one can tell apart: Codex says nothing for a second question that waited already.
import { randomBytes } from "node:crypto";
import { short } from "./alertseal.js";

export class Askings {
  constructor() { this.born = randomBytes(12).toString("base64url"); }
  // is: what the engine says of the session (wire.js bare()). count: how often its agent has said that it asks.
  of(session, is, count) { return short(JSON.stringify([this.born, session, is.made, is.turn, count]), 8); }
}
