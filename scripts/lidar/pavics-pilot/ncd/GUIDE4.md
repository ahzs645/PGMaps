# Stuart–Nechako drainage comparison

Open screens.geojson as WGS84 lines in a GIS. Use site and id to join lines.csv. They are the operating-area number and the original zero-based segment number (k in the first study). New terrain is evaluated at the existing anchors. Only those segments are included. These screens cannot authorize removal of a stream, establish a classification or prescribe setbacks.

A value of 1 flags a potential non-classified drainage for review. Zero means stream-like. Blank or null means withheld. The historical field.csv uses the same convention in target for a separate set of 63 stations. The visibility.csv target means a crew reported no visible channel, which differs from a drainage classification.

| Column | Interpretation |
| --- | --- |
| rule | Original paired-bank screen |
| wide_rule | Same rule after extending the terrain window |
| linked_rule | Wider window plus experimental cuts through mapped road fills |
| one_ha | Simple contributing-area cutoff at 1 hectare |
| local | Area cutoff learned within the training fold by slope group, in local_ha |
| control | Balanced logistic model using original channel measurements |
| soil | Control plus available hydrologic soil group, mapped drainage, texture and deposit type |
| openness | Control plus positive and negative openness and topographic wetness |
| combined | Logistic model with conditioned profiles, locally scaled contributing area, soil and terrain variables |

link_review flags the evidence to check independently of each method. Verify fish access at a potential connection. A mapped obstacle before a fish encounter requires checking barrier permanence. Unknown means that the limited trace found no matching fish observation. Trace distances are metres to first contact with a 20 m point buffer, with minus one for no encounter. A linked_edge value of 1 flags upstream edge influence. Soil data and full openness flags describe input coverage. None of these outputs confirms an HC-NCD.

summary.json contains matched counts, errors and stage timings in seconds. The field metrics treat historical NCD as positive. Each model excludes the tested area, matching watershed prefixes and training stations within 5 km of test anchors. by-site.csv counts flags per method and diagnostic coverage. Do not compare the number of flagged lines directly with an estimate of accuracy.

Contains information licensed under the Open Government Licence – British Columbia, including LiDARBC, soil surveys, FISS, PSCIS, forest road structures and highway culverts. Hydrologic soil groups from Ross et al. (2018), https://doi.org/10.3334/ORNLDAAC/1566, reclassified by the Natural Capital Alliance. Independent research, without agency endorsement.
