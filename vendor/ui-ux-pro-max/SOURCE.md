# ui-ux-pro-max, vendored

- Upstream: https://github.com/nextlevelbuilder/ui-ux-pro-max-skill
- Commit: 81926e821c58e2fd2072db285ff21ae68c19d01f
- Licence: MIT (see LICENSE in this directory)

Included: `data/ui-reasoning.csv`, `data/colors.csv`, `data/typography.csv`, `data/motion.csv`,
`data/styles.csv` — the tables the design lookup reads.

Not included, on purpose: their `projects/`, `screenshots/`, `gallery/`, `preview/`, `stack/`, the
platform templates and the CLI. They are demos and scaffolding for their own skill; we use the data,
not the application.

The lookup is ours (`services/design-knowledge/index.js`), so the ranking is readable and testable and
does not depend on their Python. Their `scripts/search.py` implements a BM25 search over the same
tables; it is worth reading for the field names, not worth vendoring.
