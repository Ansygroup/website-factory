---
section: hero
title: Hero
sources:
  - https://21st.dev/community/components/s/hero
  - https://21st.dev/@shadcnspace/components/hero-01.md
  - https://21st.dev/@sensewood8/components/responsive-hero-banner.md
  - https://21st.dev/@sajad/components/facts-hero.md
components:
  - Agency Hero Section (ShadcnSpace)
  - Responsive Hero Banner (Saifullah Channa)
  - Facts Hero (Sajad)
when: The business's own site gave a headline, a sentence about what it does, and one route to act on.
prevents: A hero built from our marketing copy, a hero with no action, a hero whose photograph is stock pretending to be the business's own.
---

# Hero

Three things and nothing else: the business's own headline as the h1, one sentence of the business's own
wording under it, and one primary action that is a route the business answers. Photograph: theirs if
their site supplied one, otherwise licensed stock captioned "Illustrative image". No invented claim of
speed, availability, awards or years.

Composition modelled on Agency Hero Section, Responsive Hero Banner and Facts Hero. The copy comes from
the intake. No headline in the intake means take the page's own h1, and no h1 at all means stop and
report the gap rather than write one.

Prompt:

> Build a hero for {{business}}, a {{industry}} in {{city}}. Headline: "{{headline}}". Sentence:
> "{{lede}}". Action: {{primary_action}} -> {{primary_href}}. Photograph: {{photo_src}}, alt
> "{{photo_alt}}"{{photo_credit}}. Two columns above 720px, one below with the photograph after the
> copy. Tokens only, no new colours, no gradient, one 500ms transform-and-opacity entrance skipped
> under prefers-reduced-motion. Do not invent a claim, a statistic, an award or a time.
