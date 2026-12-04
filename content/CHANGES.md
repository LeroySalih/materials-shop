# Content changes since the prototype

| Version | Date | Change | Why |
| --- | --- | --- | --- |
| 2.0.0 | 2026-12-04 | Properties replaced by the materials wiki's (35, wiki ids and names, first sentence of each definition, wiki group instead of the "beyond the spec" flag). Each material's properties are now exactly its wiki links, less links noted as poor (mild steel corrosion resistance, balsa and aluminium hardness). 21 jobs moved to `parked-jobs.json` (reason given for each); the other 48 rewritten to the wiki's properties | Leroy, 4 Dec: the wiki is canonical and the game matches it exactly. `scripts/sync-wiki.ts` repeats the copy |
| 1.3.0 | 2026-12-04 | Properties added to match the materials wiki: brass `heat-conductor`; copper `toughness`; Biopol `electrical-insulator`, `lightweight`; acrylic `easy-to-mould`, `hygienic`; HIPS `rigidity`; wool `durability`; acrylic fibre `durability`, `crease-resistance`; warp-knit `elasticity`; pine `durability`; calico `durability`, `strength`; tracing paper `strength`; folding boxboard `low-cost`; mahogany `easy-to-work` | The wiki (textbook pp. 38–54) lists each of these for the material; nothing was removed |
| 1.2.0 | 2026-12-02 | Plywood loses `waterproof` | Ordinary plywood is not waterproof (Leroy, 2 Dec) |
| 1.2.0 | 2026-12-02 | Salad servers no longer need `waterproof` | Keeps plywood (the "thin layered wood") a best answer; flexibility and toughness remain |
| 1.2.0 | 2026-12-02 | Kitchen-scissors customer "Tailor Tara" renamed "Chef Tara" | Kitchen scissors are a cook's tool |
| 1.2.0 | 2026-12-02 | Museum display case needs `toughness` instead of `weather-resistance` | The case is indoors; it must survive knocks, not weather |
| 1.1.0 | 2026-12-02 | Oak gains `smooth-finish` | Oak is a best answer for the dining table, which needs a smooth finish |
| 1.1.0 | 2026-12-02 | Cereal-box customer "Mr Kellogg" renamed "Mr Harris" | Avoid a real brand name |
| 1.0.0 | 2026-12-02 | Extracted from `prototype/materials-shop.html` | Starting point |

Up to 1.3.0, `tests/parity.test.ts` compared content with the prototype; from 2.0.0 it compares the engine only.
