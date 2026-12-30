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
- Replaces: the gift support makes by hand. Its form on the order page is removed (criterion 5).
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
5. The order page has no form for making a gift by hand, and gifts made with it before still show there. (P1)

## Failure cases to check

- The payment fails after the code was made → no email is sent and the code doesn't work.
- The same code is redeemed twice at once → one wins, the other is told it was already used.

## Slices

| Slice | What it delivers | Repo | Depends on | Criteria |
|---|---|---|---|---|
| S1 | Gift schema and POST /v1/gifts, charged once | api | | 1 |
| S2 | Buyer checkout and the email, and support's form removed | web | S1 | 2, 5 |
| S3 | Recipient redeem screen | web | S1 | 3 |
| S4 | Unclaimed gift reminder and refund | worker | S1 | 4 |

## Clarifications

### 2026-12-02

- Q1: Should a gift renew into a paid subscription when it ends? → No, it just ends (A).
- Q2: Does buying a gift at checkout replace the gift support makes by hand? → Yes, the form goes (A).
- Q3: Gift cards with an amount too? → Not now: Out (B).

## Open questions

None.
```

## Rules for each part

- **Ids & front matter.** Keep `decisions` and `documents` current using full decision ids. A spec's id is `<home>/<folder>`. Never write `accepted*` or `declined` fields (Herdr writes them).
- **Scope.** When the feature overlaps something already there (a preset, a setting, a screen, a build style), add one line for each: `- Replaces: …` with what gets removed, and a criterion for the removal, or `- Sits beside: …` with why both stay. With no overlap, leave both out.
- **Acceptance criteria.** Keep the exact heading `## Acceptance criteria` and numbering (`1.`, `2.`); never renumber after proposing (append new ones at the end).
- **Quotes.** Copy verbatim (`> [doc:<name>] "<exact text>"`, case and Markdown marks included); quote text copies for PDFs/Word docs.
- **Slices.** `S1`, `S2`, … with no `Card` column (board progress lives on the spec's one card).
- **Clarifications & Open questions.** Record settled answers under dated headings in `## Clarifications` (drop their options); keep any waiting round in `## Open questions` in `references/questions.md` format (in the spec file itself, never in a side file).
