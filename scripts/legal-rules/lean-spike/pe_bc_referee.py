"""Referee spike: BC provincial tax before credits from PolicyEngine-Canada vs the CRA T4127 Jan-2026 BC
brackets that Lexifina's CaGlobal/Cover.lean carries (srcProvince26). Single adult; BC taxable income is passed
directly, so only the bracket schedule is compared. The T4127 table is a payroll publication, not the statute:
confirm any disagreement against Income Tax Act (BC) s. 4.1 and its indexing before reporting it.

    python3 -m venv pe && pe/bin/pip install policyengine-canada==0.99.2
    pe/bin/python -I scripts/legal-rules/lean-spike/pe_bc_referee.py
"""
from policyengine_canada import Simulation
T4127_2026 = [(0, .0506), (50363, .077), (100728, .105), (115648, .1229), (140430, .147), (190405, .168), (265545, .205)]
def bracket_tax(x, br):
    t = 0
    for i, (lo, r) in enumerate(br):
        hi = br[i + 1][0] if i + 1 < len(br) else float("inf")
        if x > lo: t += (min(x, hi) - lo) * r
    return t
print("year income  PE_bc_tax_before_credits  T4127_2026_brackets  diff")
for year in (2022, 2025, 2026):
    for inc in (40000, 60000, 110000, 200000, 300000):
        sim = Simulation(situation={
            "people": {"p": {"age": {year: 40}, "bc_taxable_income": {year: inc}}},
            "households": {"h": {"members": ["p"], "province_code": {year: "BC"}}}})
        pe = float(sim.calculate("bc_income_tax_before_credits", year)[0])
        ref = bracket_tax(inc, T4127_2026) if year == 2026 else float("nan")
        print(year, inc, round(pe, 2), round(ref, 2), round(pe - ref, 2) if year == 2026 else "")
