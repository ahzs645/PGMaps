#!/usr/bin/env python3
"""Extend a law history with a dated confirmation of BC Laws' whole current text.

The HTML page's printed currency date, never retrieval time, dates the confirmation.
The same whole-XML index and section fingerprints as the archive importer are used.
This does NOT create an archived version or add the mutable URL to versions/index.json:
releases still cite the stored archived text. Only sections which compare unchanged
can have their textWindow extended. Existing stored whole-version windows must remain
unchanged; otherwise a separate reviewed history revision is needed.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import re
from datetime import datetime, timezone
from pathlib import Path

spec = importlib.util.spec_from_file_location('versions', Path(__file__).with_name('import_bclaws_versions.py'))
versions = importlib.util.module_from_spec(spec)
spec.loader.exec_module(versions)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', required=True)
    parser.add_argument('--cache', type=Path, required=True)
    args = parser.parse_args()
    catalogue = json.loads((versions.CATALOGUE / 'sources.json').read_text())
    source = next(s for s in catalogue['sources'] if s['id'] == args.source and s.get('civix'))
    path = versions.HISTORY / (args.source + '.history.json')
    history = json.loads(path.read_text())
    page = versions.fetch(source['url'], args.cache)
    xml = versions.fetch(source['civix']['xmlUrl'], args.cache)
    if not page or not xml:
        raise ValueError('The complete source and its currency statement must both be read')
    printed = re.sub(r'<[^>]*>', ' ', page.decode('utf-8'))
    printed = ' '.join(printed.split())
    match = re.search(r'(?:Act|Regulation|regulation|consolidation) is current to ([A-Z][a-z]+ \d{1,2}, \d{4})', printed)
    if not match:
        raise ValueError('No printed currency date; no history changed')
    as_of = versions.parse_date(match.group(1))
    if not as_of:
        raise ValueError('Invalid printed currency date')
    if as_of < history['consolidations'][-1]['date']:
        raise ValueError('Current page predates the last archived confirmation')
    sections = versions.index(xml, args.source)
    now = datetime.now(timezone.utc).isoformat()
    row = {
        'collection': 'current-confirmation-' + as_of,
        'title': 'BC Laws whole current text, confirmed current to ' + match.group(1),
        'date': as_of,
        'documentUrl': source['url'],
        'xmlSha256': hashlib.sha256(xml).hexdigest(),
        'sectionCount': len(sections),
        'sections': versions.section_hashes(sections),
        'method': 'current-whole-xml-confirmation',
        'retrievedAt': now,
        'currencyEvidence': {'url': source['url'], 'htmlSha256': hashlib.sha256(page).hexdigest(), 'printed': match.group(0)},
        'note': 'Confirms unchanged sections through the printed currency date; not an archived source and never a release citation.',
    }
    old_rows = history['consolidations']
    same_date = next((r for r in old_rows if r['date'] == as_of), None)
    if same_date:
        if same_date.get('sections') != row['sections']:
            raise ValueError('The text already confirmed on this date changed; inspect before replacing')
        print('Already confirmed', args.source, as_of)
        return 0
    pit_url, pit_sha, changes, _ = versions.pit_changes(source, args.cache)
    after = {**history, 'retrievedAt': now,
             'pointInTime': {'url': pit_url.removesuffix('/xml'), 'xmlSha256': pit_sha, 'changes': changes},
             'consolidations': [*old_rows, row]}
    for file in versions.VERSIONS.glob(args.source + '.*.sections.json'):
        stored = json.loads(file.read_text())
        if stored.get('method') != 'archived-consolidation-xml':
            continue
        at = stored['version']['consolidation']['date']
        before_window = versions.window(history, at)
        after_window = versions.window(after, at)
        if any(before_window[k] != after_window[k] for k in ('from', 'through')):
            raise ValueError('Confirmation would rename a stored whole version: ' + file.name)
    path.write_text(versions.dump_history(after), encoding='utf-8')
    print('Confirmed', args.source, 'through', as_of, 'with', len(sections), 'sections')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
