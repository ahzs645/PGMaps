"""Measure byte-preserving packaging of isolated LAZ trees with their register."""

import argparse
import io
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED, ZipInfo
import zstandard as zstd
from benchmark_compression import check, fingerprint, run_trials, save


def archives(source, repeats):
    with ZipFile(source) as archive:
        files = {f: archive.read(f) for f in archive.namelist()}
        check(len(files) == len(archive.infolist()), "Duplicate path")

    def pack(method):
        stream = io.BytesIO()
        with ZipFile(stream, "w") as out:
            for filename, data in files.items():
                compress = method in (1, 6) or (
                    method == "text" and not filename.endswith(".laz")
                )
                out.writestr(
                    ZipInfo(filename),
                    data,
                    compress_type=ZIP_DEFLATED if compress else ZIP_STORED,
                    compresslevel=1 if method == 1 else 6,
                )
        return stream.getvalue()

    def unpack(data):
        with ZipFile(io.BytesIO(data)) as z:
            return {k: z.read(k) for k in z.namelist()}

    cases = [
        (label, lambda m=m: pack(m), unpack)
        for label, m in [
            ("ZIP stored", None),
            ("ZIP text only", "text"),
            ("ZIP DEFLATE 1", 1),
            ("ZIP DEFLATE 6", 6),
        ]
    ]
    cases.append(
        (
            "ZIP inside Zstd 3",
            lambda: zstd.ZstdCompressor(level=3).compress(pack(None)),
            lambda b: unpack(zstd.ZstdDecompressor().decompress(b)),
        )
    )

    def verify(name, other):
        check(other == files, name + " changed file")

    return dict(
        name=source.name,
        sha256=fingerprint(source.read_bytes()),
        source_bytes=source.stat().st_size,
        clouds=sum(k.endswith(".laz") for k in files),
        members=len(files),
        stats=run_trials(cases, repeats, verify),
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--repeats", type=int, default=3)
    args = parser.parse_args()
    save(args.output, "clouds", [archives(args.source, args.repeats)])
