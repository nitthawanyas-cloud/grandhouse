# Shared Bento layout

Presentation-only shared CSS mounted by bentoPage in authenticated portal, Cash Control, Finance and login/signup/reset shells. No schema, state, storage, formulas, permissions, event handlers or auto-save changes. Pending shared auto-save candidates remain excluded.

Desktop >=1000px: 12-column dashboard, asymmetric welcome/work filters, four queue cards, grouped two-column work modules and two-column allocations. Branch menu three columns. Mobile <=700px: two-column touch menus and queue summaries, single-column editing, four-item fixed branch navigation, cart offset above navigation, safe-area padding. Operational styles excluded from print via @media screen. Wide data tables retain existing scroll/card behavior rather than hiding columns. Shared muted mint, sky, cream and rose accents; dark labels and strong green primary actions. Login keeps identity, font, mascot interactions while adopting a lighter shared surface.

Validation: 164 worker tests passed; original core functionality regressions checked, CSS brace/print scope and source diff inspected. No real data mutated. Browser/mobile device render QA not completed; no claim of certification across all devices. Layout responds to viewport using one application and database, not separate stale mobile/desktop copies.
