"""Write src/lib/forestry/fuelTyping/tree/*.ts from bcwft2018.py's decision tree.

Source: BC_CFFBPS_FuelTyping_Tool (Gregory A. Greene, Apache License 2.0),
https://github.com/gagreene/BC_CFFBPS_FuelTyping_Tool, file bcwft2018.py, method FuelTyping.decisionTree.
The Python file is parsed with `ast` (never imported or run) and every if/elif/else and return is written out
as TypeScript, one function per large branch so each file stays readable. Each `rule(n, ...)` keeps the line
number the Python returns as `BCWFT_rowRef`, so a result can be traced to its line in the original.

    python3 -I scripts/fuel-typing/bcwft_to_ts.py <path to bcwft2018.py> <commit>
    npx prettier --write src/lib/forestry/fuelTyping/tree
"""
import ast
import hashlib
import os
import sys

src_path, commit = sys.argv[1], sys.argv[2]
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'src', 'lib', 'forestry', 'fuelTyping', 'tree')
src = open(src_path, encoding='utf-8').read()
sha = hashlib.sha256(src.encode('utf-8')).hexdigest()
lines = src.split('\n')
cls = next(n for n in ast.parse(src).body if isinstance(n, ast.ClassDef) and n.name == 'FuelTyping')
fn = next(n for n in cls.body if isinstance(n, ast.FunctionDef) and n.name == 'decisionTree')

# Blocks (by the Python line of their first statement) written as functions of their own.
SPLITS = {
    405: ('nonVegetated', 'nonVegetated', 'Non-vegetated ground (BCLCS level 1 not V)'),
    539: ('pureStands', 'pureStands', 'Forested, unburned, leading species 80% or more'),
    876: ('mixedConifer21to40', 'mixedConifer21to65', 'Forested mixed stands, 21-40% conifer'),
    922: ('mixedConifer41to65', 'mixedConifer21to65', 'Forested mixed stands, 41-65% conifer'),
    1083: ('mixedConifer66to80', 'mixedConifer66to80', 'Forested mixed stands, 66-80% conifer'),
    1208: ('mixedConifer81to100', 'mixedConifer81to100', 'Forested mixed stands, 81-100% conifer'),
    1585: ('vegetatedNonForested', 'vegetatedNonForested', 'Vegetated ground that is not treed (BCLCS level 2 not T)'),
}
NUMERIC = {'CROWN_CLOSURE', 'PROJ_HEIGHT_1', 'PROJ_AGE_1', 'VRI_LIVE_STEMS_PER_HA', 'VRI_DEAD_STEMS_PER_HA',
           'STAND_PERCENTAGE_DEAD', 'NON_PRODUCTIVE_CD', 'SPECIES_PCT_1', 'harv_lag', 'dist_lag', 'pct_cnfr', 'stocking'}
LISTS = {'coniferList': 'CONIFERS', 'dryBECzones': 'DRY_BEC_ZONES'}


class Emitter:
    def __init__(self, name):
        self.name = name
        self.out = []
        self.last = 0
        self.calls = set()
        self.helpers = set()
        self.rules = 0


queue = []


def comments_until(e, lineno, ind):
    for i in range(e.last + 1, lineno):
        t = lines[i - 1].strip()
        if t.startswith('#') and t.lstrip('#').strip():
            e.out.append(ind + '// ' + t.lstrip('#').strip())
    e.last = max(e.last, lineno)


def attr(node):
    assert isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name) and node.value.id == 'self', ast.dump(node)
    return node.attr


def val(e, node):
    if isinstance(node, ast.Attribute):
        a = attr(node)
        if a in LISTS:
            e.helpers.add(LISTS[a])
            return LISTS[a]
        return 's.' + a
    if isinstance(node, ast.Constant):
        if node.value is None:
            return 'null'
        if isinstance(node.value, str):
            return "'" + node.value + "'"
        return repr(node.value)
    if isinstance(node, ast.List):
        return '[' + ', '.join(val(e, x) for x in node.elts) + ']'
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
        f = node.func
        if f.attr == 'startswith':
            target = f.value
            e.helpers.add('startsWith')
            if isinstance(target, ast.Call) and isinstance(target.func, ast.Name) and target.func.id == 'str':
                e.helpers.add('pyStr')
                return f'startsWith(pyStr({val(e, target.args[0])}), {val(e, node.args[0])})'
            return f"startsWith({val(e, target)}, {val(e, node.args[0])}, '{attr(target)}')"
        if f.attr == 'checkDomConifers':
            e.helpers.add('domConifers')
            return f'domConifers(s, {val(e, node.args[0])})'
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Mult):
        return f'{val(e, node.left)} * {val(e, node.right)}'
    raise ValueError(ast.dump(node))


def cond(e, node):
    if isinstance(node, ast.BoolOp):
        op = ' && ' if isinstance(node.op, ast.And) else ' || '
        return '(' + op.join(cond(e, v) for v in node.values) + ')'
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.Not):
        return '!' + cond(e, node.operand)
    if isinstance(node, ast.Compare):
        assert len(node.ops) == 1, ast.dump(node)
        op, left, right = node.ops[0], node.left, node.comparators[0]
        L, R = val(e, left), val(e, right)
        if isinstance(op, (ast.In, ast.NotIn)):
            e.helpers.add('isIn')
            return ('!' if isinstance(op, ast.NotIn) else '') + f'isIn({L}, {R})'
        if isinstance(op, (ast.Is, ast.IsNot)):
            assert R == 'null', ast.dump(node)
            e.helpers.add('isNone')
            return ('!' if isinstance(op, ast.IsNot) else '') + f'isNone({L})'
        if isinstance(op, ast.Eq):
            return f'{L} === {R}'
        if isinstance(op, ast.NotEq):
            return f'{L} !== {R}'
        name = {ast.Lt: 'lt', ast.LtE: 'le', ast.Gt: 'gt', ast.GtE: 'ge'}[type(op)]
        a = attr(left)
        assert a in NUMERIC and isinstance(right, ast.Constant), ast.dump(node)
        e.helpers.add(name)
        return f"{name}(s, '{a}', {R})"
    if isinstance(node, ast.Attribute):
        e.helpers.add('truthy')
        return f'truthy({val(e, node)})'
    if isinstance(node, ast.Call):
        return val(e, node)
    raise ValueError(ast.dump(node))


def ret(e, node, ind):
    v = node.value
    assert isinstance(v, ast.Tuple) and len(v.elts) == 3, ast.dump(node)
    lineno = v.elts[0].value.args[0].lineno  # inspect.getframeinfo(inspect.currentframe()).lineno
    ft = v.elts[1].value
    m = v.elts[2]
    mod = 'null' if isinstance(m, ast.Constant) and m.value is None else val(e, m)
    e.helpers.add('rule')
    e.rules += 1
    e.out.append(f"{ind}return rule({lineno}, '{ft}', {mod})")


def block(e, stmts, ind, root=False):
    stmts = [x for x in stmts if not (isinstance(x, ast.Expr) and isinstance(x.value, ast.Constant))]
    if not root and stmts and stmts[0].lineno in SPLITS:
        name = SPLITS[stmts[0].lineno][0]
        e.calls.add(SPLITS[stmts[0].lineno])
        e.out.append(f'{ind}return {name}(s)')
        e.last = max(e.last, stmts[-1].end_lineno)
        queue.append((name, stmts))
        return
    for st in stmts:
        comments_until(e, st.lineno, ind)
        if isinstance(st, ast.If):
            emit_if(e, st, ind, 'if')
        elif isinstance(st, ast.Return):
            ret(e, st, ind)
        else:
            raise ValueError(ast.dump(st))


def emit_if(e, st, ind, kw):
    e.out.append(f'{ind}{kw} ({cond(e, st.test)}) {{')
    block(e, st.body, ind + '  ')
    orelse = st.orelse
    if len(orelse) == 1 and isinstance(orelse[0], ast.If) and lines[orelse[0].lineno - 1].strip().startswith('elif'):
        emit_if(e, orelse[0], ind, '} else if')
        return
    if orelse:
        e.out.append(f'{ind}}} else {{')
        block(e, orelse, ind + '  ')
    e.out.append(f'{ind}}}')


def emit_function(name, stmts):
    e = Emitter(name)
    e.last = stmts[0].lineno - 1
    block(e, stmts, '  ', root=True)
    first, last = stmts[0].lineno, stmts[-1].end_lineno
    return e, first, last


functions = [('decisionTree', fn.body)]
done = []
while functions:
    name, stmts = functions.pop(0)
    e, first, last = emit_function(name, stmts)
    done.append((e, first, last))
    while queue:
        functions.append(queue.pop(0))

files = {}
for e, first, last in done:
    file = 'decisionTree' if e.name == 'decisionTree' else next(v[1] for v in SPLITS.values() if v[0] == e.name)
    files.setdefault(file, []).append((e, first, last))

total = 0
for file, parts in files.items():
    helpers = sorted(set().union(*(p[0].helpers for p in parts)))
    calls = sorted({c for p in parts for c in p[0].calls if c[1] != file})
    own = {p[0].name for p in parts}
    ranges = ', '.join(f'{a}–{b}' for _, a, b in parts)
    head = [
        '/**',
        ' * GENERATED by scripts/fuel-typing/bcwft_to_ts.py: do not edit by hand.',
        f' * From bcwft2018.py, FuelTyping.decisionTree, lines {ranges}, of BC_CFFBPS_FuelTyping_Tool',
        f' * (Gregory A. Greene, Apache License 2.0; https://github.com/gagreene/BC_CFFBPS_FuelTyping_Tool at {commit[:7]},',
        f' * file sha256 {sha[:16]}…). Translated from Python to TypeScript; see ../NOTICE.md.',
        ' */',
    ]
    if helpers:
        head.append('import { ' + ', '.join(helpers) + ", type RuleResult, type TreeState } from '../rules'")
    by_file = {}
    for c in calls:
        by_file.setdefault(c[1], []).append(c[0])
    for f_, names in sorted(by_file.items()):
        head.append('import { ' + ', '.join(sorted(names)) + " } from './" + f_ + "'")
    body = []
    for e, first, last in parts:
        total += e.rules
        desc = 'The whole decision tree' if e.name == 'decisionTree' else next(v[2] for v in SPLITS.values() if v[0] == e.name)
        body.append('')
        body.append(f'/** {desc}. Python lines {first}–{last}; undefined where the Python falls through (returns None). */')
        body.append(f'export function {e.name}(s: TreeState): RuleResult | undefined {{')
        body.extend(e.out)
        body.append('  return undefined')
        body.append('}')
    with open(os.path.join(OUT, file + '.ts'), 'w', encoding='utf-8') as f:
        f.write('\n'.join(head + body) + '\n')
sys.stderr.write(f'{total} rules in {len(files)} files\n')
