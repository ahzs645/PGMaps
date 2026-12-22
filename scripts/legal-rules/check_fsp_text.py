"""Check each forest stewardship plan text against its published PDF.

    python3 scripts/legal-rules/check_fsp_text.py <download folder outside the repository> [--file <one text>]

For every catalogued amendment in packages/legal-rules/catalogue/fsp/*.json: download the PDF,
compare its SHA-256 with the recorded one and its page count, and find every quote, word for word
with whitespace folded, in the text layer of the page the provision names (poppler's pdftotext). A card's quotes must be
its provision's own. A stocking table's rows are checked line by line: each row's species, heights
and stockings must print in that order on one line of its page that names its zone and variant, and
each page must print as many such lines as the table has rows there. What an amendment changed is
checked by its quote, in the PDF of the amendment it names.
Exits non-zero on any difference. A changed hash means the published document was replaced: read
it again rather than loosening a quote.
"""
import hashlib, json, re, subprocess, sys, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / 'packages' / 'legal-rules' / 'catalogue' / 'fsp'
fold = lambda s: re.sub(r'\s+', ' ', s).strip()


def page_text(pdf: Path, page: int) -> str:
    return subprocess.run(['pdftotext', '-layout', '-f', str(page), '-l', str(page), str(pdf), '-'],
                          check=True, capture_output=True, text=True).stdout


def main(out: Path, only: Path | None = None) -> int:
    out.mkdir(parents=True, exist_ok=True)
    problems = 0
    for path in [only] if only else sorted(ROOT.glob('*.json')):
        plan = json.loads(path.read_text())
        for rev in plan['revisions']:
            if rev['text'] != 'catalogued':
                continue
            doc = rev['document']
            pdf = out / f"fsp-{plan['fspId']}-a{rev['amendment']}.pdf"
            if not pdf.exists():
                req = urllib.request.Request(doc['url'], headers={'User-Agent': 'PGMaps FSP text check'})
                pdf.write_bytes(urllib.request.urlopen(req, timeout=120).read())
            sha = hashlib.sha256(pdf.read_bytes()).hexdigest()
            at = f"FSP {plan['fspId']} amendment {rev['amendment']}"
            if sha != doc['pdfSha256']:
                print(f'{at}: the PDF changed ({sha}); read it again'); problems += 1; continue
            pages = int(re.search(r'Pages:\s+(\d+)', subprocess.run(['pdfinfo', str(pdf)], capture_output=True, text=True).stdout).group(1))
            if pages != doc['pages']:
                print(f'{at}: {pages} pages, recorded {doc["pages"]}'); problems += 1
            found = total = cards = rows = 0
            by_id = {p['id']: p for p in rev['provisions']}
            for p in rev['provisions']:
                src = pdf
                if 'document' in p:
                    src = out / f"fsp-{plan['fspId']}-a{rev['amendment']}-{re.sub(r'[^A-Za-z0-9]+', '-', p['id'])}.pdf"
                    problems += fetch_checked(p['document'], src, f"{at} {p['id']}")
                text = fold(page_text(src, p['page']))
                for q in p['quotes']:
                    total += 1
                    if fold(q) in text:
                        found += 1
                    else:
                        print(f"{at} {p['id']} p. {p['page']}: not printed: {q!r}"); problems += 1
                for c in p.get('cards', []):
                    cards += 1
                    parts = [c['trigger'], c['actor'], c['action'], c['timing'], *c.get('exceptions', [])]
                    for part in parts:
                        owner = by_id.get(part['from'], {'quotes': []}) if part.get('from') else p
                        if part.get('quote') is not None and part['quote'] not in owner['quotes']:
                            print(f"{at} {p['id']} card {c['id']}: quote not the provision's: {part['quote']!r}"); problems += 1
                if 'table' in p:
                    n, bad = check_table(pdf, p['table'])
                    rows += n
                    for b in bad:
                        print(f"{at} {p['id']}: {b}"); problems += 1
            for r in plan['revisions']:
                for c in r.get('changes', []):
                    if c['in'] != rev['amendment']:
                        continue
                    src = pdf
                    if c.get('provision'):
                        src = out / f"fsp-{plan['fspId']}-a{rev['amendment']}-{re.sub(r'[^A-Za-z0-9]+', '-', c['provision'])}.pdf"
                    total += 1
                    if fold(c['quote']) in fold(page_text(src, c['page'])):
                        found += 1
                    else:
                        print(f"{at}: change of amendment {r['amendment']} p. {c['page']}: not printed: {c['quote']!r}"); problems += 1
            print(f'{at}: PDF unchanged, {found} of {total} quotes found on their pages, {cards} cards, {rows} table rows checked')
    return 1 if problems else 0


def fetch_checked(doc: dict, pdf: Path, at: str) -> int:
    if not pdf.exists():
        req = urllib.request.Request(doc['url'], headers={'User-Agent': 'PGMaps FSP text check'})
        pdf.write_bytes(urllib.request.urlopen(req, timeout=120).read())
    sha = hashlib.sha256(pdf.read_bytes()).hexdigest()
    if sha != doc['pdfSha256']:
        print(f'{at}: its PDF changed ({sha}); read it again')
        return 1
    return 0


def check_table(pdf: Path, table: dict) -> tuple[int, list[str]]:
    bad = []
    zones = {r['zone'] for r in table['rows']}
    for page in table['pages']:
        lines = [l.split() for l in page_text(pdf, page).splitlines()]
        listed = [l for l in lines if len(l) > 2 and l[0] in zones]
        here = [r for r in table['rows'] if r['page'] == page]
        if len(listed) != len(here):
            bad.append(f'p. {page}: {len(listed)} table lines print, {len(here)} rows transcribed')
        for r in here:
            want = [t for pair in r['preferred'] + r['acceptable'] for t in pair]
            want += [r['tss'], r['mssPa'], r['mssP'], r['mitd']] + ([r['htOverBrushPct']] if r.get('htOverBrushPct') else [])
            ok = any(l[0] == r['zone'] and l[1] == r['variant'] and contains_run(l[2:], want) for l in listed)
            if not ok:
                bad.append(f"p. {page}: row {r['zone']} {r['variant']} {'/'.join(r['siteSeries'])} does not print as {' '.join(want)}")
            page_tokens = {t for l in lines for t in l}
            for ss in r['siteSeries']:
                if ss not in page_tokens:
                    bad.append(f"p. {page}: site series {ss} of {r['zone']} {r['variant']} is not on the page")
    return len(table['rows']), bad


def contains_run(tokens: list[str], want: list[str]) -> bool:
    n = len(want)
    return any(tokens[i:i + n] == want for i in range(len(tokens) - n + 1))


if __name__ == '__main__':
    args = sys.argv[1:]
    if len(args) == 3 and args[1] == '--file':
        sys.exit(main(Path(args[0]), Path(args[2])))
    if len(args) != 1:
        sys.exit(__doc__)
    sys.exit(main(Path(args[0])))
