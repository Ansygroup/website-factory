# The gates, and what each one can judge

Twenty-two gates stand between a build and a publish. They do not all read the same thing, and a gate
run against the wrong input is either decoration or a false failure. This is the classification, so it
does not have to be re-derived.

Three classes:

- **A — any page.** The gate reads only the built HTML and CSS. It holds for a page we filled from a
  template, one the pipeline generated, one a client sent us, or a hand-written one. No intake, no
  template registry, no brief.
- **B — any page we wrote for a business.** Same input (the page), but the gate compares it against a
  fact: the address it prints, the claim it makes. It needs no intake record, only the page, and it
  applies whenever we are the author of the words.
- **C — only a page we built from an intake.** The gate needs something outside the page: the facts read
  off the business's site, or the template the fill started from. Run on a hand-written page it either
  fails for the wrong reason or passes without meaning anything.

| Gate | Reads | Class | Why it cannot move |
| --- | --- | --- | --- |
| `motion.no_keyframes` | shipped CSS + inline `<style>` | A | a keyframe is a keyframe whatever wrote it |
| `motion.no_animation_declaration` | shipped CSS + inline `<style>` | A | same |
| `motion.transform_opacity_only` | `transition` declarations | A | layout properties cost the same on any page |
| `motion.content_without_motion` | rules with `opacity: 0` | A | content behind a hidden starter is unreadable on any page |
| `style.literals_only_in_primitives` | every stylesheet + inline style | A | the tier rule is about the CSS, not its author |
| `style.tokens_resolve` | token definitions and `var()` uses | A | an unresolved or double-meaning token breaks colour anywhere |
| `markup.one_h1` | HTML | A | |
| `markup.heading_order` | HTML | A | |
| `markup.img_alt` | HTML | A | |
| `markup.button_for_actions` | HTML | A | |
| `hygiene.no_noise` | HTML + CSS | A | debug output and TODO markers ship the same way |
| `contact.destination` | page links | B | needs a page we wrote, not an intake |
| `contact.email_matches` | printed address vs `mailto:` | B | compares the page against itself |
| `content.headline_clean` | the `h1` | B | a pasted page title is our mistake to catch; no intake needed |
| `content.no_invented_claims` | visible text | B | greps for claims no source gave us |
| `template.selected` | the template registry | C | a hand-written page has no vertical to match |
| `content.filled` | fill result | C | only a fill has regions that were filled |
| `content.regions_complete` | template region names | C | the region names come from the template |
| `content.region_trace` | every sentence vs intake facts | C | needs the facts to trace to |
| `content.headings_owned` | headings vs the business's own words | C | needs the source site's sentences |
| `content.price_spread` | parsed price rows | C | needs the intake's price parse to judge a repeat |
| `content.no_demo_left` | template demo marks | C | needs to know which marks the template shipped with |

## What this means for the two paths

`factory fill` runs all twenty-two, because it has an intake, a template and the page.

A generated page from the pipeline has an intake and no template registry entry, so it can run A and B,
and C only where the pipeline kept the facts it would compare against.

A hand-written or client-supplied page can only be held to A and B. Holding it to C would fail a page
for not having been filled, which is not a defect.

The shared checker should take what the caller has, run every gate whose inputs are present, and say
which gates it skipped and why. A silent skip is how a page ships with half the checks.
