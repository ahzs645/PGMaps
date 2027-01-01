"""Anonymous path-style S3 and HTTPS on the same objects, with at most six active requests."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
from urllib.parse import unquote, urlsplit

import boto3
import botocore
from botocore.config import Config
from checkpoint import digest, get, guard, now, release, root, store
from range_checkpoint import baseline
from range_decision import BLOCKS, ORDER, decide

ENDPOINT = "https://nrs.objectstore.gov.bc.ca"
MODES = ("https", "s3", "split")
CHUNK = 1024**2


def source(t):
    url = t["laz"].replace(" ", "%20")
    parsed = urlsplit(url)
    assert url.startswith(ENDPOINT + "/gdwuts/") and not parsed.query and not parsed.fragment
    return url, dict(Bucket="gdwuts", Key=unquote(parsed.path.split("/", 2)[-1]))


def compare(j, mode, items, destination):
    config = Config(
        signature_version=botocore.UNSIGNED,
        s3={"addressing_style": "path"},
        max_pool_connections=6,
        connect_timeout=30,
        read_timeout=120,
        retries={"total_max_attempts": 1},
    )
    failures = []
    attempts = []

    def save_range(args, output, expected, span=None, tag=None):
        start, end = span or (0, expected - 1)
        length = end - start + 1
        extra = dict(Range=f"bytes={start}-{end}", IfMatch=tag) if span else {}
        response = client.get_object(**args, **extra)
        with closing(response["Body"]) as body, output.open("r+b") as stream:
            assert response["ResponseMetadata"]["HTTPStatusCode"] == (206 if span else 200)
            assert response["ContentLength"] == length
            if span:
                assert (
                    response["ETag"] == tag and response["ContentRange"] == f"bytes {start}-{end}/{expected}"
                )
            stream.seek(start)
            for chunk in body.iter_chunks(chunk_size=CHUNK):
                stream.write(chunk)
            assert stream.tell() == end + 1

    def transfer(item):
        sheet, t, ref = item
        url, args = source(t)
        expected = ref["bytes"]
        output = destination / sheet
        for attempt in range(4):
            output.unlink(missing_ok=True)
            attempts.append(sheet)
            try:
                if mode == "https":
                    p = subprocess.run(
                        [
                            "curl",
                            "-fsS",
                            "--connect-timeout",
                            "30",
                            "--max-time",
                            "1200",
                            "--write-out",
                            "%{http_code} %{size_download}",
                            "-o",
                            output,
                            url,
                        ],
                        capture_output=True,
                        text=True,
                        timeout=1220,
                    )
                    if p.returncode or p.stdout.split() != ["200", str(expected)]:
                        raise OSError("incomplete HTTPS download")
                else:
                    output.touch(exist_ok=False)
                    if mode == "s3":
                        save_range(args, output, expected)
                    else:
                        info = client.head_object(**args)
                        assert info["ContentLength"] == expected and info["ETag"].startswith('"')
                        mid = expected // 2
                        with ThreadPoolExecutor(2) as halves:
                            jobs = [
                                halves.submit(save_range, args, output, expected, s, info["ETag"])
                                for s in ((0, mid - 1), (mid, expected - 1))
                            ]
                            for job in jobs:
                                job.result()
                assert output.stat().st_size == expected
                return
            except (
                OSError,
                subprocess.TimeoutExpired,
                botocore.exceptions.BotoCoreError,
                botocore.exceptions.ClientError,
            ) as exc:
                failures.append(type(exc).__name__)
                if attempt == 3:
                    raise
                time.sleep((2, 6, 18)[attempt])

    assert shutil.disk_usage(root).free > 500e9
    start = time.monotonic()
    with closing(boto3.client("s3", endpoint_url=ENDPOINT, region_name="us-east-1", config=config)) as client:
        with ThreadPoolExecutor(3 if mode == "split" else 6) as pool:
            list(pool.map(transfer, items))
    seconds = round(time.monotonic() - start, 3)
    for sheet, t, ref in items:
        assert digest(destination / sheet) == ref["sha256"], sheet
    assert len(attempts) == len(items) + len(failures)
    return dict(
        block=j,
        mode=mode,
        seconds=seconds,
        retries=len(failures),
        files=len(items),
        bytes=sum(ref["bytes"] for _, _, ref in items),
    )


def main():
    records = [get(release / f"{j}-{m}.json") for j, seq in enumerate(ORDER) for m in seq]
    assert decide(records) == get(release / "decision.json")
    results = []
    for j, order in enumerate((MODES, MODES[::-1])):
        proof = records[j * 5]["inputs"]
        tiles = {t["sheet"]: t for i in BLOCKS[j] for t in get(root / f"plans/{i}.json")["tiles"]}
        names = sorted(tiles, key=lambda k: (-proof[k]["bytes"], k))[:12]
        items = [(k, tiles[k], proof[k]) for k in names]
        assert all(t["filename"] == ref["file"] for _, t, ref in items)
        for mode in order:
            assert (root / "PAUSE").read_text() == release.name
            path = release / f"s3-{j}-{mode}.json"
            if not path.exists():
                print(now(), "START", j, mode, flush=True)
                with TemporaryDirectory(dir=release) as temp:
                    row = compare(j, mode, items, Path(temp))
                    store(path, row)
            row = get(path)
            assert row["files"] == 12 and row["mode"] == mode and row["block"] == j
            assert row["bytes"] == sum(ref["bytes"] for _, _, ref in items)
            print(now(), "MATCHED", row, flush=True)
            results.append(row)
    summary = dict(source=digest(Path(__file__)), boto3=boto3.__version__, samples=results)
    store(release / "s3-results.json", summary)
    print(now(), "FINISHED", digest(release / "s3-results.json"), flush=True)


if __name__ == "__main__":
    if sys.argv[1:] == ["--after"]:
        limit = time.monotonic() + 14400
        while not (release / "decision.json").exists():
            assert time.monotonic() < limit and (root / "PAUSE").read_text() == release.name
            time.sleep(10)
        time.sleep(2)
    with (root / "queue.lock").open("a") as lock:
        guard(lock, baseline=baseline)
        main()
