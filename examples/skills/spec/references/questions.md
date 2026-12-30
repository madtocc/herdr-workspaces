# Asking the person

## One round, in text

```text
Round 2. Answer by number, for example 5=B, 7=A, or in your own words.

5. Should a gift that ends turn into a paid subscription for the recipient?
   Why it matters: it decides whether the recipient's card is ever asked for. Today support's gifts renew silently.
   A) No, it just ends, and the recipient is invited to subscribe. Effect: no card stored for a gift. Cost: some
      recipients lapse.
   B) Yes, if the recipient adds a card when redeeming. Effect: smoother renewal. Cost: a second checkout in redeem.
   Recommended: A, because the document says a gift never auto-renews.

6. Who can refund a gift?
   Why it matters: it sets who sees the refund button and whether the buyer can do it alone.
   A) Staff only, from the order page. Effect: one place to build. Cost: buyers must write to support.
   B) Staff, and the buyer within 14 days. Effect: fewer support emails. Cost: a buyer-facing screen and its rules.
   Recommended: A, because no document asks for buyer refunds and B can be added later.
```

## The round in the spec

Before you send it, write the round under `## Open questions` in the spec, in this shape, so it survives a lost
conversation and Specs can show it:

```markdown
## Open questions

Round 2, sent 2026-12-05.

- Q5: Should a gift that ends turn into a paid subscription for the recipient? (Recommended: A, the document says a gift never auto-renews)
  Why it matters: it decides whether the recipient's card is ever asked for. Today support's gifts renew silently.
  - A) No, it just ends, and the recipient is invited to subscribe. Effect: no card stored for a gift. Cost: some recipients lapse.
  - B) Yes, if the recipient adds a card when redeeming. Effect: smoother renewal. Cost: a second checkout in redeem.
- Q6: Who can refund a gift? (Recommended: A, no document asks for buyer refunds and B can be added later)
  Why it matters: it sets who sees the refund button and whether the buyer can do it alone.
  - A) Staff only, from the order page. Effect: one place to build. Cost: buyers must write to support.
  - B) Staff, and the buyer within 14 days. Effect: fewer support emails. Cost: a buyer-facing screen and its rules.
```

- The question's line starts the line with `- Q<n>:` and ends with `(Recommended: <letter>, <one line why>)`.
- Under it, indented two spaces: one `Why it matters:` line, then each option as `- A) …` with its Effect and Cost on
  the same line. Letters are capitals, `A` to `D`, in order. A long option, or a long "Why it matters", may go on over
  lines indented four spaces or more.
- The recommended letter is one of the options' letters.
- One line before the questions says which round is waiting: `Round 2, sent <date>.`. A new round replaces it. Nothing
  else goes between the questions, except the person's answers from Specs (below).
- The round lives in the spec file itself, under `## Open questions`: Specs and `herdr-ws-spec` read only that. Never a
  file beside the spec, never `/tmp`, never only in the chat.

## When something like it is already there

A feature that overlaps something already there (a preset, a setting, a screen, a build style) either replaces it or
sits beside it. When the code, the documents or the request already say which, write it under Scope and don't ask. When
both would be reasonable, ask, and recommend replacing:

```markdown
- Q2: Does buying a gift at checkout replace the gift support makes by hand? (Recommended: A, one way to make a gift is less to keep working)
  Why it matters: it decides whether support's gift form is removed with this feature. Today that form is the only way to give a gift.
  - A) Yes, the form goes. Effect: one way to make a gift. Cost: support can't make one for a buyer who can't pay online.
  - B) No, both stay, and support's form charges once too. Effect: support can still make one by hand. Cost: two ways to keep working.
```

The answer goes under Scope: `Replaces: …` with what gets removed, and a criterion for the removal, or
`Sits beside: …` with why both stay.

## The rules

- At most four questions a round; fewer is fine. Only ask a question once the ones it depends on are settled.
- Numbers run across the whole interview. The first round has 1 to 4, the next starts where it ended.
- A question is a full plain sentence ending in `?`, readable by someone who hasn't seen the code. Explain any term.
- "Why it matters" is one line: what the answer decides, and what happens today.
- 2 to 4 real options, each with its effect and its main cost. Exactly one recommended, with one line of why.
- Don't offer an option you would refuse to build, and don't ask a question whose answer you could look up.
- After the round, stop and wait. Don't carry on with the recommendations.

## Hearing the answers

- `5=A, 6=B`, `5 a`, "A for the first", "yes" (for a single question) or "recommended" all choose.
- An answer given in Specs is an explicit choice too. Specs writes it under its question, indented two spaces, and
  tells you in your prompt ("The person answered in Specs (they're in the spec under each question): 5=A, 6=B: …"):

  ```markdown
  - Q6: Who can refund a gift? (Recommended: A, no document asks for buyer refunds and B can be added later)
    Why it matters: it sets who sees the refund button and whether the buyer can do it alone.
    - A) Staff only, from the order page. Effect: one place to build. Cost: buyers must write to support.
    - B) Staff, and the buyer within 14 days. Effect: fewer support emails. Cost: a buyer-facing screen and its rules.
    Answer (in Specs, 2026-12-05): B. Note: only for a gift bought in the last 14 days
  ```

  `own words` in place of the letter means the note alone is the answer. Read the Answer lines in the file whether or
  not the message reached you; a later Answer line under the same question replaces the earlier one. Only the person
  writes them (`herdr-ws-spec spec answer … --me`, from Specs); never write or run one yourself.
- A question not answered stays open, even with a recommendation and a round sent in part. Ask it again in the next round, or list it under Open questions.
- "Whatever you think" or "you decide": ask again as a choice between your recommendation and the next best one.
- An answer that brings up something new may be a new question; give it the next number.
- Write each answer into the spec before the next round: the Clarifications line and the section it changes. The
  question leaves Open questions with its options; under Clarifications it is one line,
  `- Q5: Should a gift that ends turn into a paid subscription? → No, it just ends (A)`, or
  `… (A, answered by <agent> for <person>)` when another agent answered on the person's word, or
  `- Q6: Who can refund a gift? → Staff, and the buyer within 14 days, only for a gift bought in the last 14 days (B) (answered in Specs)`
  for an answer from Specs (`(own words)` in place of the letter for a note alone). Its Answer line goes with it.

## The ledger

After writing the answers in, reply with a short ledger, then the next round or the spec:

```text
Settled: 5=A (gifts just end), 6=A (staff refunds only).
Still open: 3 (gift cards with an amount).
```

## With a question tool

An agent whose CLI has a question tool may put the round through it: one question per entry, the same number in its text,
the options as choices with the recommended one first and marked "(Recommended)", the "Why it matters" line in the
question. Free text stays possible. The Clarifications lines are written the same way.
