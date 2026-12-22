// Whether an agent may be started on a card, by what became of the card's spec: the one rule the board's buttons, menu and
// dialogs, Specs' own Build and an automation that starts on a card all ask. No imports. A byte copy is in ws-board and
// ws-specs. (An agent that starts a slice itself is told by herdr-ws-spec: specfacts.js buildRefusal, the same statuses.)

// spec: { status, withdrawn_at } as herdr-ws-spec spec show --json has them; one that isn't there: { state: "gone" } (the
// board's read) or { error: "gone" } (the command's own answer), with deleted_at when it was deleted in Herdr. null: no
// spec, or it couldn't be read just now, which is never "not there". card: { deletedSpec }: the card's deleted_spec: line,
// which Delete… puts in place of spec:, so a later spec of the same name isn't this card's.
// null when nothing stands in the way, else { short: beside the button that's off, why: a sentence, said: a clause }.
export function cantBuild(spec, card = null) {
  const deleted = { short: "Spec deleted", why: "Its spec was deleted, so it can't be built.", said: "its spec was deleted" };
  if (String(card?.deletedSpec ?? "").trim()) return deleted;
  if (spec?.state === "gone" || spec?.error === "gone")
    return spec.deleted_at ? deleted : { short: "Its spec isn't there", why: "Its spec isn't there any more (its folder or branch is gone), so it can't be built.", said: "its spec isn't there" };
  if (String(spec?.status ?? "").trim().toLowerCase() !== "declined") return null;
  return spec.withdrawn_at
    ? { short: "Spec withdrawn", why: `Its spec was withdrawn on ${spec.withdrawn_at}, so it can't be built. Put it back in Specs to build it.`, said: "its spec was withdrawn" }
    : { short: "Spec declined", why: "Its spec was declined, so it can't be built.", said: "its spec was declined" };
}
