# FAIBBase notice

`treeVolume.ts` ports `treeVolCalculator` and `DIB_ICalculator`, and `kbec.json` holds the Kozak (2002)
BEC taper coefficients, from **FAIBBase** (<https://github.com/bcgov/FAIBBase>), Copyright Province of
British Columbia, licensed under the Apache License, Version 2.0
(<http://www.apache.org/licenses/LICENSE-2.0>). Changes: translated from R to TypeScript; broken tops
and log-length matrices are not ported; the coefficient table is stored as JSON
(`scripts/timber-volume-validation/extract_kbec.py`). The port is checked against FAIBBase's own
output (`treeVolume.test.ts`).
