#!/usr/bin/env python3
"""Read the current text of the sources a rule release cites, for check-current-law.ts. No interpretation.

For a statute or regulation (a catalogue source with a CiviX document) it reads BC Laws' whole
current XML, indexes it with import_bclaws.index_xml (exactly as the stored current text under
catalogue/generated/ was indexed) and reports, for every section, a hash of its blocks next to
the same hash of the stored text; with the page's printed currency date and the dates the
point-in-time record lists a change to each section. For an order it reads the signed PDF the
catalogue names and reports its SHA-256 and how many of the transcription's quotes its text
layer prints (Poppler's pdftotext; a scanned order has none).

Writes nothing under the repository: downloads go to --cache, a folder outside it, and the
report to standard output. check-current-law.ts decides what the report confirms.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import re
import subprocess
import tempfile
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent


def load(name: str, file: str):
    spec = importlib.util.spec_from_file_location(name, HERE / file)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


versions = load('versions', 'import_bclaws_versions.py')
bclaws = versions.bclaws
CATALOGUE = versions.CATALOGUE
ORDER_HOSTS = ('https://www2.gov.bc.ca/', 'https://www.bclaws.gov.bc.ca/')
CURRENCY = re.compile(r'(?:Act|Regulation|regulation|consolidation) is current to ([A-Z][a-z]+ \d{1,2}, \d{4})')


def blocks_hash(section: dict) -> str:
    """A section's numbered blocks, references and text together, as a short SHA-256."""
    text = json.dumps(section['blocks'], ensure_ascii=False, sort_keys=True, separators=(',', ':'))
    return hashlib.sha256(text.encode('utf-8')).hexdigest()[:16]


REPEALED = re.compile(r'\[?Repealed\b')


def repealed_parts(section: dict) -> set[str]:
    """The subsections and paragraphs a section prints as repealed: "(3)", "(2)(a)"; "(4)-(5)" and "(2) and (3)" name each."""
    parts = set()
    for block in section['blocks']:
        if not REPEALED.match(block['text']):
            continue
        for ref in block['ref'].split(' and '):
            span = re.fullmatch(r'\((\d+)\)-\((\d+)\)', ref)
            parts.update([f'({n})' for n in range(int(span[1]), int(span[2]) + 1)] if span else [ref] if ref else [])
    return parts


def civix(source: dict, cache: Path) -> dict:
    page = versions.fetch(source['url'], cache)
    xml = versions.fetch(source['civix']['xmlUrl'], cache)
    if not page or not xml:
        return {'error': 'The current text or its page was not read'}
    printed = ' '.join(re.sub(r'<[^>]*>', ' ', page.decode('utf-8', 'replace')).split())
    match = CURRENCY.search(printed)
    current = bclaws.index_xml(xml, source['id'])
    live = {s['number']: blocks_hash(s) for s in current}
    repealed = {s['number'] for s in current if s['repealed']}
    stored_file = CATALOGUE / 'generated' / (source['id'] + '.sections.json')
    kept = json.loads(stored_file.read_text())['sections']
    stored = {s['number']: blocks_hash(s) for s in kept}
    had = {s['number']: repealed_parts(s) for s in kept}
    parts = {s['number']: sorted(repealed_parts(s) - had.get(s['number'], set())) for s in current}
    _, pit_sha, changes, _ = versions.pit_changes(source, cache)
    return {
        'printedCurrentTo': versions.parse_date(match.group(1)) if match else None,
        'xmlSha256': hashlib.sha256(xml).hexdigest(),
        'pointInTimeSha256': pit_sha,
        'sections': {n: {'live': live.get(n), 'stored': stored.get(n), 'repealed': n in repealed,
                         'repealedParts': parts.get(n, [])} for n in sorted(set(live) | set(stored))},
        'pointInTimeChanges': changes,
    }


def fetch_order(url: str, cache: Path) -> bytes | None:
    if not url.startswith(ORDER_HOSTS):
        raise ValueError('Refusing unexpected host: ' + url)
    cache.mkdir(parents=True, exist_ok=True)
    path = cache / hashlib.sha256(url.encode()).hexdigest()[:24]
    if path.exists():
        return path.read_bytes() or None
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=versions.AGENT), timeout=90) as r:
            data = r.read(60_000_001)
    except urllib.error.HTTPError:
        return None
    if len(data) > 60_000_000:
        raise ValueError('Excessive size; inspect ' + url)
    path.write_bytes(data)
    return data or None


def plain(text: str) -> str:
    """Words only, so a quote matches across line breaks, hyphenated line ends and typographic marks."""
    text = text.replace('­', '').replace('ﬁ', 'fi').replace('ﬂ', 'fl')
    text = re.sub(r'[‘’“”"\'`]', '', text)
    text = re.sub(r'[‐-―]', '-', text)
    text = re.sub(r'-\s*\n\s*', '', text)
    return re.sub(r'\W+', ' ', text).strip().lower()


def order(source: dict, cache: Path) -> dict:
    transcription = CATALOGUE / 'orders' / (source['id'] + '.json')
    quotes = []
    if transcription.exists():
        quotes = [q for p in json.loads(transcription.read_text())['provisions'] for q in p.get('quotes', [])]
    data = fetch_order(source['url'], cache)
    if not data:
        return {'url': source['url'], 'error': 'The signed PDF was not read'}
    with tempfile.TemporaryDirectory() as tmp:
        pdf = Path(tmp) / 'order.pdf'
        pdf.write_bytes(data)
        out = subprocess.run(['pdftotext', '-layout', str(pdf), '-'], capture_output=True)
        if out.returncode != 0:
            return {'error': 'PDF text extraction failed'}
        text = out.stdout.decode('utf-8', 'replace')
    words = plain(text)
    missing = [q for q in quotes if plain(q) not in words]
    return {
        'url': source['url'],
        'pdfSha256': hashlib.sha256(data).hexdigest(),
        'bytes': len(data),
        'textLayer': len(words) > 200,
        'quotes': len(quotes),
        'quotesFound': len(quotes) - len(missing),
        'missing': missing,
    }


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--cache', type=Path, required=True, help='Download folder for this check, outside the repository')
    p.add_argument('--source', action='append', default=[], help='Catalogue source id (repeat)')
    args = p.parse_args()
    catalogue = {s['id']: s for s in json.loads((CATALOGUE / 'sources.json').read_text())['sources']}
    report = {}
    for sid in args.source:
        source = catalogue[sid]
        try:
            report[sid] = civix(source, args.cache) if source.get('civix') else order(source, args.cache)
        except Exception as e:  # a source not read is reported as not read, never as unchanged
            report[sid] = {'error': f'{type(e).__name__}: {e}'[:300]}
    print(json.dumps(report, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
