---
section: testimonials
title: Reviews
sources:
  - https://21st.dev/community/components/s/testimonials
  - https://21st.dev/@prebuiltui/components/testimonial/customer-review-cards.md
  - https://21st.dev/@serafimcloud/components/testimonial-card.md
  - https://21st.dev/@shaban/components/testimonials-3.md
components:
  - customer review cards (PrebuiltUI)
  - Testimonial Card (Serafim)
  - Staggered Testimonials Grid (Shaban)
when: The business's own site quotes a named customer, or publishes a review with a source we can link.
prevents: Invented reviews and reviewer names, star ratings with no source, a review section on a page with no review to show.
---

# Reviews

A review ships only if the business's own site carries it, and it travels with its source. No
paraphrase into a quote, no invented name, no star rating we did not read. No reviews means no section.

Modelled on customer review cards and Testimonial Card. A staggered grid suits four or more.

Prompt:

> Render {{count}} review(s) from: {{reviews}}. Quote exactly as published, reviewer as published,
> source as a link. No stars unless the data carries them with a source. One review is a single wide
> card, not a grid.
