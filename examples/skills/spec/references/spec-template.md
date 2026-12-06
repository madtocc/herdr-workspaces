# The spec file

`herdr-ws-spec spec new` writes this skeleton; keep its front matter keys and its headings, in this order. A heading
with nothing under it says "None." rather than disappearing.

```markdown
---
title: Gift subscriptions
status: shaping              # shaping | proposed | accepted | declined. Only Herdr sets accepted and declined.
proposed_by: claude t2a      # the agent and its terminal, written by `spec new`
accepted_by:                 # written by Herdr when the person accepts: "you"
accepted_at:                 # written by Herdr: the date
decisions: [api/ADR-0003, api/ADR-0005, acme/ADR-0009]   # full ids it builds on and the ones it proposes
documents: [checkout-prd.md] # document names, as quoted below
---

# Gift subscriptions

## Problem

Buyers want to give a subscription as a present. Today support sells one by hand: it creates a subscription on the
recipient's card, which renews without anyone asking. A gift should be paid once by the buyer and never renew.

## Outcome

A buyer pays once for a 3, 6 or 12 month gift and the recipient gets an email with a code. (Slice 1 delivers this.)

## Scope

- In: buying a gift at checkout, the email, redeeming the code, a reminder for an unclaimed gift.
- Out: gift cards with an amount instead of a period (the person's choice, Q3).
- Later: a gift bought by a company for many people.

## Decisions

- Builds on: api/ADR-0003 Keep rate limiting in Postgres, api/ADR-0005 Gift claims are idempotent.
- Proposes: acme/ADR-0009 Gift codes are single use.
- Settled here: the code is shown in groups of four, because support reads them out on the phone.

## Acceptance criteria

1. Buying a 12 month gift at checkout charges the buyer's card once and creates no subscription on any card. (P0)
   > [doc:checkout-prd.md] "Gift purchases charge once upfront and never auto-renew on the recipient's card."
2. The recipient gets one email with the code and a redeem link within a minute of the payment. (P0)
3. Redeeming a code that was already claimed is refused, and the page says it was already used. (P0)
4. A gift not redeemed within 12 months is refunded to the buyer and the code stops working. (P1)
   > [doc:checkout-prd.md] "A gift that is not redeemed within 12 months is refunded to the buyer."

## Failure cases to check

- The payment fails after the code was made → no email is sent and the code doesn't work.
- The same code is redeemed twice at once → one wins, the other is told it was already used.

## Slices

| Slice | What it delivers | Repo | Depends on | Criteria |
|---|---|---|---|---|
| S1 | Gift schema and POST /v1/gifts, charged once | api | | 1 |
| S2 | Buyer checkout and the email | web | S1 | 2 |
| S3 | Recipient redeem screen | web | S1 | 3 |
| S4 | Unclaimed gift reminder and refund | worker | S1 | 4 |

## Clarifications

### 2026-12-02

- Q1: Should a gift renew into a paid subscription when it ends? → No, it just ends (A).
- Q3: Gift cards with an amount too? → Not now: Out (B).

## Open questions

None.
```

## Rules for each part

- **Front matter.** `spec new` writes `title`, `status: shaping`, `proposed_by`. You keep `decisions` and `documents`
  current. Never write `accepted`, `declined`, `accepted_by` or `accepted_at`: Herdr writes them when the person answers.
- **Ids.** A spec's id is its home and its folder name: `acme/gift-subscriptions` (kept in the workspace's own folder) or
  `api/gift-subscriptions` (kept in the repo `api`). Decisions are always named by their full id.
- **Acceptance criteria.** Keep the exact heading `## Acceptance criteria` and the numbering: reviewers and checkers find
  the criteria by that heading and cite them by number (AC3 is criterion 3). Don't renumber after the spec is proposed;
  add new ones at the end.
- **Quotes.** One line, `> [doc:<name>] "<exact text>"`, under the criterion it backs. `<name>` is a document's name as
  `herdr-ws-spec docs` lists it (a file in the workspace's documents folder), a path next to the spec's own file, or a repo
  file as `api:docs/prd.md`. A quote is found when the document holds the same text, with line breaks and runs of spaces
  counted as one space. Case counts: copy the text exactly as the file has it, Markdown marks (`**`, `_`) included. A
  quote from a file that isn't text (a PDF, a Word file) can't be checked: quote a text copy of it instead.
- **Slices.** `S1`, `S2`, … in order. Repo is one of the workspace's repos by name. Depends on is a list of slice ids.
  Criteria is a list of criterion numbers. No Card column: the spec goes on the board as one card, whose own `## Slices`
  table (written by `herdr-ws-spec spec cards`) holds each slice's status, branch and agent. An old spec's Card column is
  read and left alone.
- **Clarifications.** One dated heading per day of questions, one line per answered question, with its number and the
  letter chosen (`(B, answered by <agent> for <person>)` when another agent answered on the person's word); the options
  are dropped.
- **Open questions.** While you ask: the round waiting for answers, in the shape of `references/questions.md` (the
  question's line `- Q5: <question> (Recommended: A, <one line why>)`, then its `Why it matters:` line and its options
  `- A) …`, indented). At the end: what is still open, in the same shape, or "None.". The round is kept here, in the
  spec file itself: never in a file beside it or anywhere else.
