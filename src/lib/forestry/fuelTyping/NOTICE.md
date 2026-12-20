# BC CFFBPS Fuel Typing Tool notice

`rules.ts`, `fuelType.ts` and the generated `tree/*.ts` port the fuel typing of **BC_CFFBPS_FuelTyping_Tool**
(`bcwft2018.py`, class `FuelTyping`; <https://github.com/gagreene/BC_CFFBPS_FuelTyping_Tool>, commit
`5cd2ea9`, 2 December 2026), Copyright Gregory A. Greene, licensed under the Apache License, Version 2.0
(<http://www.apache.org/licenses/LICENSE-2.0>). Its NOTICE reads: "BC CFFBPS Fuel Typing Tool. Copyright (c)
Gregory A. Greene. The Apache License 2.0 applies to the source code in this repository. The publication in
Supplementary_Data carries its own terms."

Changes: translated from Python to TypeScript. The decision tree (`decisionTree`) is written out by
`scripts/fuel-typing/bcwft_to_ts.py`, which parses the Python with `ast` and keeps each return's line number
as the result's `rowRef`; it is split into one function per large branch. The current year is an argument
(`asOfYear`) rather than the clock. A missing value is `null`: an `is None` test is true for it, and a
comparison with it is false and is recorded in `missing` (the Python raises on `None` and answers false on the
NaN a geodatabase read gives). A missing harvest date means not logged (the tool's geodatabase read turns it
into `NaT`, which its `is not None` test would count as logged; read from the code, not run). `NON_PRODUCTIVE_CD` is read as a number, as the
tool expects, though DataBC's public layer serves it as text. The GUI, the batch runner and its geodatabase
I/O are not ported.

The method is described in Perrakis, D.D.B., Eade, G. and Hicks, D. (2018), _British Columbia Wildfire Fuel
Typing and Fuel Type Layer Description_, Information Report BC-X-444, Natural Resources Canada, Canadian
Forest Service, Pacific Forestry Centre. That report (in the tool’s `Supplementary_Data`) is © Her Majesty the Queen
in Right of Canada (2018) and is not copied here; the tests cite its Appendix 5 rows and Table 1 by number.
