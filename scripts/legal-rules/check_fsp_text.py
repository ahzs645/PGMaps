"""Check each forest stewardship plan text against its published PDF.

    python3 scripts/legal-rules/check_fsp_text.py <download folder outside the repository>

For every catalogued amendment in packages/legal-rules/catalogue/fsp/*.json: download the PDF,
compare its SHA-256 with the recorded one and its page count, and find every quote, word for word
with whitespace folded, in the text layer of the page the provision names (poppler's pdftotext).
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


def main(out: Path) -> int:
    out.mkdir(parents=True, exist_ok=True)
    problems = 0
    for path in sorted(ROOT.glob('*.json')):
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
            found = total = 0
            for p in rev['provisions']:
                text = fold(page_text(pdf, p['page']))
                for q in p['quotes']:
                    total += 1
                    if fold(q) in text:
                        found += 1
                    else:
                        print(f"{at} {p['id']} p. {p['page']}: not printed: {q!r}"); problems += 1
            print(f'{at}: PDF unchanged, {found} of {total} quotes found on their pages')
    return 1 if problems else 0


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    sys.exit(main(Path(sys.argv[1])))
