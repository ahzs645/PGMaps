"""Kozak (2002) BEC taper coefficients, as FAIBBase's DIB_ICalculator.R writes them, to JSON."""
import json, re, sys, hashlib
src = open(sys.argv[1]).read()
start = src.index('headtable <- data.table(BEC = rep(c(')
block = src[start:]
becs = re.findall(r'"([A-Z]+)"', block[:block.index('), 16)')])
sp_part = block[block.index('SP0 = unlist(lapply(c('):]
sps = re.findall(r'"([A-Z]+)"', sp_part[:sp_part.index('function(s)')])
eq_part = block[block.index('EQN_NO = c('):]
eqn = [int(x) for x in re.findall(r'\d+', eq_part[len('EQN_NO = c('):eq_part.index('))')])]
assert len(becs) == 13 and len(sps) == 16 and len(eqn) == 208, (len(becs), len(sps), len(eqn))
kb = block[block.index('if(taperEquationForm == "KBEC"){'):]
kb = kb[:kb.index('} else if')]
coef = {}
for name in ['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9', 'ERR']:
    m = re.search(rf'\b{name} = c\(([^)]*)\)', kb)
    vals = [float(x) for x in re.findall(r'-?\d*\.\d+|-?\d+', re.sub(r'#[^\n]*', '', m.group(1)))]
    assert len(vals) == 74, (name, len(vals))
    coef[name] = vals
table = {}
for i, (b, s) in enumerate([(b, s) for s in sps for b in becs]):
    e = eqn[i] - 1
    table.setdefault(s, {})[b] = [coef[k][e] for k in ['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9', 'ERR']]
json.dump({
    'source': 'FAIBBase DIB_ICalculator.R, taperCoeffsGenerator, taperEquationForm "KBEC" (Kozak 2002 BEC taper equations)',
    'url': 'https://github.com/bcgov/FAIBBase/blob/master/R/DIB_ICalculator.R',
    'licence': 'Apache License 2.0, Copyright Province of British Columbia',
    'sha256': hashlib.sha256(src.encode()).hexdigest(),
    'columns': ['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9', 'ERR'],
    'bec': becs, 'species': sps, 'coefficients': table,
}, open(sys.argv[2], 'w'), separators=(',', ':'))
print('species', sps, 'bec', becs)
