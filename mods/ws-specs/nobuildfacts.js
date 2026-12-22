// Whether an agent may be started on a card, by what became of the card's spec: the one rule the board's buttons, menu and
// dialogs, Specs' own Build and an automation that starts on a card all ask. No imports. A byte copy is in ws-board and
// ws-specs. (An agent that starts a slice itself is told by herdr-ws-spec: specfacts.js buildRefusal, the same statuses.)

// spec: { status, withdrawn_at } as herdr-ws-spec spec show --json has them, or null (no spec, or it couldn't be read).
// null when nothing stands in the way, else { short: beside the button that's off, why: a sentence }.
export function cantBuild(spec) {
  if (String(spec?.status ?? "").trim().toLowerCase() !== "declined") return null;
  return spec.withdrawn_at
    ? { short: "Spec withdrawn", why: `Its spec was withdrawn on ${spec.withdrawn_at}, so it can't be built. Put it back in Specs to build it.` }
    : { short: "Spec declined", why: "Its spec was declined, so it can't be built." };
}
