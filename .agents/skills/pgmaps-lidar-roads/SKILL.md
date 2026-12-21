---
name: pgmaps-lidar-roads
description: Detect possible logging roads, skid trails or overgrown corridors in PGMaps LiDAR, compare BEM and CHM road models, assess transfer or retraining options, and produce ranked review layers. Use for detection rather than engineering design.
---

# Forest road detection

Read the [pair recipe](../../../scripts/lidar/pavics-pilot/README.md), [test design](../../../docs/research/bcts-road-water-forest-2026-12-20.md) and [time ledger](../../../docs/research/lidar-analysis-workflows.md). Use the hydrology skill for crossings. For actual alignment design follow the separate AGENTS.md road-design rules.

1. Stage private PAVICS scratch and the same survey-matched inputs, masks and reference cache as the paired terrain experiment. Share the ten-core account allowance. Read corridor continuity across sheets. A BEM suffices for slope, residuals, roughness and neighbourhood relief. Add CHM height, cover and support for comparison. Examine vegetation and banks as sources of false positives.
2. After verify.py, areas.py and runner.py run roads.py before screens.py. The baseline compares terrain alone with terrain and canopy. Preserve 5 m sample locations, complete 39 × 39 terrain support and the original 1 m reference test. Hold out whole geographic groups with no overlapping sheets. Never feed road labels or their derived distance to the model.
3. Start with roads.py for an independent baseline. Contextual boosting and the compact local network train independently, but the joint scoring scripts fit.py and local_net.py also read phase2/net-ID.npz from transfer.py. Run the full optional series only with permission for the frozen checkpoint, the pinned identity and restricted loader. The tested revision lacks a licence. Do not import upstream code, ship weights or deploy dependent models. Keep all models remote.
4. Rank within each site at fixed 1% and 5% review budgets. Report precision, recall, mapped prevalence, number of folds and treatment of sites without positives. Preserve ranks separately from calibrated probabilities. Compare only common supported locations. A mapped-road hit tests map agreement. Overgrown, retired and unmapped are distinct statuses and require independent evidence.
5. Deliver georeferenced ranks, review masks, reference vintage, held-out scores and examples of false positives and missed roads. Verify continuity, centreline distance and condition on unseen corridors before any claim of abandonment. Preserve unattributed candidates and flag uncertain crossings. Use the results skill for the base atlas or optional follow-up.
