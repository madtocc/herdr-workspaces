// Whether a start was signed by the phone that sent it (start.js asks this one). The key is the one that phone has on the list
// right now; start.js looks again, right before it runs, whether that's still so. The phone's own switch for Face ID has no
// say here: it's about what an agent is told, and an agent that acts without asking takes Face ID each time.

import { unbase64, verified } from "../signfacts.js";
import { keyOf } from "./book.js";

// book: book.js. (phone, bytes, sig) => null, or why it doesn't count: "phone" (not on the list) or "signature". sig: base64.
export const signedBy = (book) => (phone, bytes, sig) => {
  const key = keyOf(book, phone.id);
  return !key ? "phone" : verified(bytes, unbase64(sig), key) ? null : "signature";
};
