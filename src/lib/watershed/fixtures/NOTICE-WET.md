# wet fixtures

`wet-balance-400-subset.parquet` and `wet-routed-400-subset.parquet` are 32 rows' worth of segments
(24 round the Bulkley at Quick, 8 in KISP) cut from New Graph Environment's published
`discharge/fwa/v1/segment_monthly` parts for FWA drainage 400 (https://github.com/NewGraphEnvironment/wet,
MIT), rewritten small with `scripts/wet/make-wet-fixture.py` so the reader meets dictionary, PLAIN,
v1 and v2 pages. Values are wet's, unchanged: `wet_balance` is wet's water balance (climr normals,
CGIAR evapotranspiration); `pcic_routed` is PCIC's VIC-GL runoff routed by Raven (Pacific Climate
Impacts Consortium, released under an open licence wet does not name). Model output, not measured flow.
