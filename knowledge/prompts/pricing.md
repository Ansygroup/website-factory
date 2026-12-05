---
section: pricing
title: Prices
sources:
  - https://21st.dev/community/components/s/pricing-section
  - https://21st.dev/@shadcnstore/components/pricing-section-1.md
  - https://21st.dev/@shaban/components/pricing-card.md
  - https://21st.dev/@wrapcoders/components/executive-pricing-plan.md
components:
  - Pricing Section 1 (shadcnstore)
  - Pricing Card (Shaban)
  - Executive Pricing Plan (WRAPCODERS)
when: The business publishes prices, fees or a menu anywhere on its own site.
prevents: Invented amounts, a three-tier SaaS table on a clinic, prices stripped of the business's currency and unit.
---

# Prices

One list, name and amount on one line, in the business's own order, with the business's own currency,
decimal style and unit. When their site says what an item includes, that travels with the row. No
prices on their site means no price section: an empty list is worse than none.

Modelled on Pricing Section 1 and Pricing Card. Executive Pricing Plan's tiers are the wrong shape
unless the business itself sells tiers.

Prompt:

> Render {{row_count}} price rows from: {{rows}}. Name left, amount right, optional detail under the
> name. Amounts exactly as given, including symbol and any "from" or "per". A table or definition list
> with row headers, not divs. No badges, no "most popular", no discount, no tier the data lacks.
