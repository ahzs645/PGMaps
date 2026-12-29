"""Jobs by census tract of work, from Statistics Canada table 98-10-0504-01.

    python3 -I scripts/city-access/jobs/read-census.py 98100504-eng.zip 970 out.json

The zip is https://www150.statcan.gc.ca/n1/tbl/csv/98100504-eng.zip (20 MB) and 970 is Prince George's
census agglomeration. Counts people with a usual place of work; docs/city-access.md has the limits.
"""
import csv
import io
import json
import sys
import zipfile

archive, city, out = sys.argv[1:]
WAYS = {
    'Total - Main mode of commuting': 'all',
    'Public transit': 'bus',
    'Walked': 'walked',
    'Bicycle': 'cycled',
}
jobs, commute = {}, {}
with zipfile.ZipFile(archive).open('98100504.csv') as file:
    for row in csv.reader(io.TextIOWrapper(file, 'utf-8-sig')):
        if len(row) < 7 or not row[3].startswith('Total'):
            continue
        way = WAYS.get(row[4].strip())
        if not way:
            continue
        if row[2] == f'2021S0504{city}':
            commute[way] = int(row[6] or 0)
        elif row[2].startswith(f'2021S0507{city}') and way == 'all':
            # An area too small to publish is blank, and counts as none.
            jobs[row[2][9:]] = int(row[6] or 0)
with open(out, 'w') as file:
    json.dump(
        {
            'source': 'Statistics Canada, 2021 Census, table 98-10-0504-01',
            'url': 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=9810050401',
            'commute': commute,
            'jobs': jobs,
        },
        file,
        indent=2,
    )
    file.write('\n')
print(len(jobs), 'tracts,', sum(jobs.values()), 'jobs')
