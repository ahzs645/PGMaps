"""Compare both flags separately and together on small synthetic LAZ files."""

from pathlib import Path
import json
import sys
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from compare_readers import run, write_points

MODES = (
    dict(PGMAPS_GUARDED_CM="1"),
    dict(PGMAPS_CANOPY_BOUNDS="1"),
    dict(PGMAPS_GUARDED_CM="1", PGMAPS_CANOPY_BOUNDS="1"),
)
CASES = (
    (True, {}),
    (False, {}),
    (True, {"ROUND_AFTER": "1", "QUANTIZE_Z": "0.01", "DROP_OVERLAP": "chm"}),
    (True, {"QUANTIZE": "0", "DROP_OVERLAP": "keep"}),
    (False, {"CHM_DROP_CLASSES": "2,9", "DROP_OVERLAP": "chm"}),
    (False, {"EDGE_OUT": "1"}),
    (True, {"KILL_M": "2", "BEM_KILL_M": "1"}),
    (True, {"EXACT": "0", "CELL_EDGE": "down"}),
    (True, {"TIN_F32_ABS": "1"}),
    (True, {"ALBERS_SHIFT": "0.002,0.003"}),
)


def main(control, candidate):
    assert not control.samefile(candidate)
    count = 0
    with TemporaryDirectory() as tmp:
        base = Path(tmp)
        for fmt in (3, 6):
            for cm in (False, True):
                source = base / "check.laz"
                write_points(source, fmt, cm)
                for albers, extra in CASES:
                    settings = {"READ_BATCH_POINTS": "60000", **extra}
                    ref = run(control, source, base / "baseline", albers, settings, 1, axes=True)
                    for mode in MODES:
                        flags = {**settings, **mode}
                        trial = run(candidate, source, base / "trial", albers, flags, 4, axes=True)
                        assert ref == trial, (fmt, cm, albers, flags, ref, trial)
                        info = json.loads((base / "trial/rs_tile.json").read_bytes())
                        guarded = (
                            albers
                            and "PGMAPS_GUARDED_CM" in mode
                            and not ({"QUANTIZE", "ROUND_AFTER", "ALBERS_SHIFT"} & extra.keys())
                        )
                        assert ("guarded_cm_setup_s" in info["timings_s"]) == guarded
                        count += 1
                        if not extra:
                            again = run(
                                candidate,
                                base / "trial/r.ret",
                                base / "reload",
                                albers,
                                flags,
                                4,
                                axes=True,
                                reload=True,
                            )
                            assert again == ref, (fmt, cm, albers, flags, "reload")
                            count += 1
    print("Identical synthetic comparisons:", count)


if __name__ == "__main__":
    if not __debug__ or len(sys.argv) != 3:
        raise SystemExit("Pass control and candidate binaries with assertions enabled")
    main(*(Path(v).resolve() for v in sys.argv[1:]))
