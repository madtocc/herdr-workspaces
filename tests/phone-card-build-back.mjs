// A start of slices as a phone sends it, to its end. For phone-card-build.test.mjs.
export async function startedOf(w, r, more) {
  const { n, text } = w.asks9(r, more), a = await w.send({ text });
  return a.is === "running" ? w.end(n) : a;
}
