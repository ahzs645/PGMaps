# New Graph Environment: fish passage scoring and sub-basins

Two modules here port or re-write methods from New Graph Environment's R packages, both MIT:

| Module          | From                                                                                                                                                           | Revision read (20 December 2026)                                                                    |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `pscisScore.ts` | [fpr](https://github.com/NewGraphEnvironment/fpr), `R/fpr_xfm_paw_*.R` (the PSCIS Phase 1 score, barrier result and suggested replacement)                     | `1722f950f016c1d15aed959bb615753d1faa6caf`                                                          |
| `subbasins.ts`  | [fresh](https://github.com/NewGraphEnvironment/fresh) `R/frs_watershed_split.R`, the method of the [breaks](https://github.com/NewGraphEnvironment/breaks) app | fresh `304588c68dc7d913e9d78f7298993f2f70af96d1`, breaks `9482337c4f424b2f448783cb2687505655a2eb4d` |

`upstreamHabitat.ts` copies no code: it sums the flags bcfishpass ([smnorris/bcfishpass](https://github.com/smnorris/bcfishpass),
Apache-2.0) publishes per stream piece, the way bcfishpass's `crossings_vw` reports them per crossing.

`pscisScore.ts` differs from fpr in one rule, measured on the province's records: a missing measurement scores the
moderate band, as every published PSCIS final score does (fpr scores it low). `missing: 'fpr'` keeps fpr's rule.

fpr's licence:

```
MIT License

Copyright (c) 2022 fpr authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

fresh's and breaks' licence is the same MIT text with "Copyright (c) 2026 New Graph Environment Ltd.".

Data in the tests: `fixtures/pscis-assessments-fraser-2025.csv` is 101 rows of the province's PSCIS assessments
(`WHSE_FISH.PSCIS_ASSESSMENT_SVW`, Contains information licensed under the Open Government Licence – British
Columbia) as New Graph's [Fraser 2025 report](https://github.com/NewGraphEnvironment/fish_passage_fraser_2025_reporting)
(CC0) holds them. `fixtures/upstream-*.json` are the public FWA API's answers (Freshwater Atlas, Open Government
Licence – British Columbia; bcfishpass, Open Database License) with their geometry dropped.
