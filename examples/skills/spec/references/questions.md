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
- A question not answered stays open. Ask it again in the next round, or list it under Open questions.
- "Whatever you think" or "you decide": ask again as a choice between your recommendation and the next best one.
- An answer that brings up something new may be a new question; give it the next number.
- Write each answer into the spec before the next round: the Clarifications line and the section it changes.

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
