// How words are compared when a phone searches: big or small letters, curly or straight apostrophes and quotes, long or
// short dashes are all the same. No imports, so `node` can test it directly.

const MOST = 20; // words of one search

// A text as it's compared. It can be longer or shorter than what went in, so a place in it isn't a place in the text.
export function fold(text) {
  return String(text ?? "").toLowerCase().normalize("NFC")
    .replace(/[\u2018\u2019\u02bc\u2032]/g, "'")
    .replace(/[\u201c\u201d\u201e]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s/g, " ");
}
// The words somebody typed, each as fold() leaves it.
export function wordsOf(query) { return fold(query).split(" ").filter(Boolean).slice(0, MOST); }
// Whether every word is somewhere in a folded text, in any order. No words: false, nothing was looked for.
export function hasAll(folded, words) { return words.length > 0 && words.every((w) => folded.includes(w)); }
