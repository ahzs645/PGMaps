"""Writes the small Parquet fixtures `wetFlow.test.ts` and `parquetRanges.test.ts` read.

They hold real rows of wet's published `discharge/fwa/v1/segment_monthly` (MIT; build of 2026-12-05):
a few segments of watershed groups BULK and KISP from drainage 400 (Skeena), around the Bulkley River
at Quick (linear_feature_id 17057325, wet's README example), rewritten the way wet writes them
(Arrow, ZSTD, dictionaries, page index), with small pages so a read must pick pages, and a small dictionary limit so a column's
later pages fall back from dictionary to PLAIN encoding as large columns do. The balance file
uses data page v1, the routed one v2, so both page kinds are tested.

    python3 -m venv venv && venv/bin/pip install pyarrow
    curl -o part-balance.parquet https://fresh-bc.s3.us-west-2.amazonaws.com/discharge/fwa/v1/segment_monthly/scenario=historical/forcing=climr/source=wet_balance/part-400.parquet
    curl -o part-routed.parquet https://fresh-bc.s3.us-west-2.amazonaws.com/discharge/fwa/v1/segment_monthly/scenario=historical/forcing=PNWNAmet/source=pcic_routed/part-400.parquet
    venv/bin/python -I scripts/wet/make-wet-fixture.py part-balance.parquet part-routed.parquet src/lib/watershed/fixtures
"""
import sys
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

TARGET = 17057325


def subset(path):
    f = pq.ParquetFile(path)
    tables = []
    for i in range(f.metadata.num_row_groups):
        t = f.read_row_group(i)
        group = t["watershed_group_code"][0].as_py()
        if group == "BULK":
            ids = sorted(set(t["linear_feature_id"].to_pylist()))
            at = ids.index(TARGET)
            keep = ids[at - 12 : at + 12]
        elif group == "KISP":
            keep = sorted(set(t["linear_feature_id"].to_pylist()))[:8]
        else:
            continue
        tables.append(t.filter(pc.is_in(t["linear_feature_id"], pa.array(keep, pa.int32()))))
    return tables


def write(tables, out, version):
    with pq.ParquetWriter(
        out,
        tables[0].schema,
        compression="zstd",
        use_dictionary=True,
        write_page_index=True,
        data_page_size=256,
        write_batch_size=64,
        dictionary_pagesize_limit=512,
        data_page_version=version,
    ) as w:
        for t in tables:
            w.write_table(t, row_group_size=len(t))


balance, routed, outdir = sys.argv[1:4]
write(subset(balance), f"{outdir}/wet-balance-400-subset.parquet", "1.0")
write(subset(routed), f"{outdir}/wet-routed-400-subset.parquet", "2.0")
