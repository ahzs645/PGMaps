"""Build a public timing summary without inventory paths, boundaries, points or receipts."""

from statistics import mean
from checkpoint import digest, get, release, store
from smt_decision import ORDER, choose


def main():
    rows = [get(release / f"block-{j}-{n}.json") for j, seq in enumerate(ORDER) for n in seq]
    selected = choose(rows)
    assert selected == get(release / "decision.json")
    inputs = get(release / "inputs.json")
    assert len(inputs) == 85
    samples = []
    for row in rows:
        assert row["inputs"] == digest(release / "inputs.json")
        samples.append(
            dict(
                block=row["block"] + 1,
                threads=row["threads"],
                baseline_cpu_percent=round(mean(row["quiet"]), 2),
                **{
                    k: row[k]
                    for k in (
                        "tiles_s",
                        "seconds",
                        "rss",
                        "mean_cpu",
                        "max_cpu",
                        "samples",
                        "full_samples",
                        "min_workers",
                        "throttled_samples",
                        "holds",
                        "rust_peak",
                    )
                },
            )
        )
    summary = dict(
        previous=digest(release / "previous/engine.json"),
        binary=rows[0]["build"]["rs_tile"],
        sources={
            k: digest(release / k)
            for k in ("cache_smt.py", "smt_decision.py", "smt_trial.py", "resume_smt.py")
        },
        input_proof=digest(release / "inputs.json"),
        files=len(inputs),
        bytes=sum(i["bytes"] for i in inputs.values()),
        returns=sum(i["returns"] for i in inputs.values()),
        min_returns=min(i["returns"] for i in inputs.values()),
        samples=samples,
        selected=selected,
    )
    store(release / "smt-results.json", summary)
    print("summary", digest(release / "smt-results.json"))


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Assertions required")
    main()
