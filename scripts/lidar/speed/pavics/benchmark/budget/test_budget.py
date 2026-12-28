"""Exercise the published-product decision and replay gates without private plans."""

import ast
from collections import Counter
import csv
import os
import io
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
import zipfile

import check_faib as faib

HERE = Path(__file__).resolve().parent
BASE = HERE.parents[1]
sys.path.insert(0, str(BASE / "release"))
import budget_trial


def read(path):
    return json.loads(path.read_bytes())


def functions(*names, **env):
    path = BASE / "app/parallel.py"
    tree = ast.parse(path.read_bytes())
    tree.body = [node for node in tree.body if getattr(node, "name", None) in names]
    exec(compile(tree, str(path), "exec"), env)
    return env


class TestCoverage(unittest.TestCase):
    def test_priority_retries_then_general_queue(self):
        specs = {i: dict(business="TSN" if i % 2 else "OTHER") for i in range(11)}
        finished = {1: "no_data", 2: "complete", 3: "complete"}
        env = functions(
            "area_passes",
            "remaining",
            PRIORITY_BUSINESS="TSN",
            specs=specs,
            finished=finished,
            deferred={4, 7},
        )
        passes = env["area_passes"]()
        self.assertEqual(next(passes), (0, [5, 9]))
        finished[5] = "no_data"
        self.assertEqual(next(passes), (1, [9]))
        # An unresolved failure stays visible and must not block other areas.
        self.assertEqual(next(passes), (0, [0, 6, 8, 10]))
        finished.update({6: "complete", 8: "no_data"})
        self.assertEqual(next(passes), (1, [0, 10]))
        self.assertEqual(list(passes), [])
        finished[9] = "complete"
        self.assertEqual(next(env["area_passes"]()), (0, [0, 10]))

    def test_status_separates_coverage_from_processed_and_deferred(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            records = {
                i: dict(business_area="Team", field_team="Test", name=str(i), area_ha=100, pointcloud_ha=20)
                for i in range(6)
            }
            specs = {i: dict(name=str(i), business="TSN" if i % 2 else "OTHER", tiles=3) for i in records}
            finished = {
                i: dict(state=state, spec=specs[i], verification=dict(inside_valid_ha=ha, percent=ha))
                for i, state, ha in ((0, "complete", 5), (1, "no_data", 0))
            }
            env = functions(
                "snapshot",
                "remaining",
                PRIORITY_BUSINESS="TSN",
                specs=specs,
                finished=finished,
                deferred={2},
                problems={4: "Invalid footprint"},
                records=records,
                prior={},
                queue=list(specs.values()),
                R=root,
                Counter=Counter,
                os=os,
                csv=csv,
                now=lambda: "test",
                dest=lambda i: root / str(i),
                save=lambda f, data: f.write_text(json.dumps(data)),
            )
            env["snapshot"]("processing", (3,))
            summary = read(root / "summary.json")
            self.assertEqual(
                [summary[k] for k in ("verified", "no_points_inside", "failures", "pending")], [1, 1, 1, 2]
            )
            self.assertEqual(summary["deferred_faib_ids"], [2])
            self.assertEqual(summary["priority_pending_ids"], [3, 5])
            self.assertEqual(summary["checked_tile_entries"], 6)
            with (root / "areas.csv").open(encoding="utf-8-sig") as f:
                rows = list(csv.DictReader(f))
            self.assertEqual(
                [r["status"] for r in rows],
                ["complete", "no_data", "deferred_faib", "active", "failed", "queued"],
            )
            self.assertEqual(rows[2]["location"], "")

    def test_range_and_vintage(self):
        sheet = "093B076422"
        dates = "20240508_20240508"
        file = f"bc_093b076_4_2_2_xyes_8_utm10_{dates}.laz"
        prefix = f"bc_{sheet}_xli_bcalb_{dates}"
        url = f"{faib.BASE}{prefix}_FAIB.zip"
        member = f"{prefix}_bem_chm_202506070514.tif"

        def response(name, status=206):
            f = io.BytesIO()
            with zipfile.ZipFile(f, "w") as z:
                z.writestr("unused.bin", b"A" * 40000)
                z.writestr(name, b"012345")
            size = f.tell()
            reply = io.BytesIO(f.getvalue()[-32768:])
            reply.headers = {"Content-Range": f"bytes {size - 32768}-{size - 1}/{size}"}
            reply.status = status
            reply.url = url
            return reply

        with patch.object(faib, "urlopen", return_value=response(member)) as request:
            with self.assertRaises(ValueError):
                faib.archive_member(url, sheet, file.replace("2024", "2023"))
            request.assert_not_called()
            self.assertEqual(faib.archive_member(url, sheet, file)["bytes"], 6)
            self.assertEqual(request.call_args.args[0].get_header("Range"), "bytes=-32768")
        for invalid in (response(member, 200), response(member.replace("_chm_", "_dem_"))):
            with patch.object(faib, "urlopen", return_value=invalid), self.assertRaises(ValueError):
                faib.archive_member(url, sheet, file)

    def test_buffer_partial_resume_and_opt_in(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "plans").mkdir()
            spec = dict(id=1, name="test", tiles=2)
            folder = root / "products/OA-0001"
            plan = root / "plans/1.json"
            tiles = [
                dict(sheet="001_a", filename="a.laz", inside=True),
                dict(sheet="002_b", filename="b.laz", inside=False),
            ]
            plan.write_text(json.dumps(dict(tiles=tiles)))
            (root / "queue.json").write_text(json.dumps([spec]))
            rows = [["001A", "a.laz", "a"], ["002B", "b.laz", "b"]]
            source = root / "completed.json"
            source.write_text(json.dumps(rows[:1]))
            with patch.object(
                faib, "archive_member", return_value=dict(bytes=50, member="sheet_bem_chm_1.tif")
            ) as lookup:
                result = faib.audit(root, root)
                self.assertEqual((result["counts"]["partial"], result["areas"]), (1, {}))
                lookup.assert_not_called()
                source.write_text(json.dumps(rows))
                audit = faib.audit(root, root)
                self.assertEqual(lookup.call_count, 2)
            evidence = root / "faib.json"
            evidence.write_text(json.dumps(audit))
            manifest = {"validation": {evidence.name: faib.sha(evidence)}}
            finished = {}
            defer = functions(
                "faib_deferrals",
                APP=root / "app",
                R=root,
                read=read,
                specs={1: spec},
                finished=finished,
                dest=lambda i: folder,
                plan=lambda i: read(plan),
                sha=faib.sha,
                log=lambda *args: None,
            )["faib_deferrals"]
            self.assertEqual(defer(manifest), {1})
            include = root / "INCLUDE_FAIB"
            include.touch()
            self.assertFalse(defer(manifest))
            include.unlink()
            finished[1] = dict(state="no_data")
            self.assertFalse(defer(manifest))
            finished.clear()
            folder.mkdir(parents=True)
            self.assertFalse(defer(manifest))
            folder.rmdir()
            plan.write_text(plan.read_text() + " ")
            self.assertFalse(defer(manifest))
            plan.write_text(plan.read_text().rstrip())
            self.assertEqual(defer(manifest), {1})
            audit["areas"]["1"]["products"].pop("002_b")
            evidence.write_text(json.dumps(audit))
            self.assertFalse(defer(manifest))
            manifest["validation"][evidence.name] = faib.sha(evidence)
            self.assertFalse(defer(manifest))

    def test_compare_rejects_changes_and_ties(self):
        previous = read(HERE / "previous-engine.json")
        baseline = dict(
            build=previous["sha256"],
            hashes=dict.fromkeys(range(32), "a"),
            products={1: "a", 2: "b"},
            block=3,
            mode="both",
            inputs="h",
            flags=[1, 1],
            binaries=["x", "y"],
            peak=2,
            rss=20,
            account_mean=5.6,
            seconds=900,
            tiles_s=870,
        )
        faster = dict(baseline, build={**baseline["build"], "parallel.py": "new"}, seconds=760, tiles_s=750)
        with (
            patch.object(budget_trial, "get", return_value=previous),
            patch.object(budget_trial, "digest", return_value="new"),
        ):
            for bad in (
                dict(hashes={}),
                dict(products={1: "a", 2: "c"}),
                dict(seconds=900),
                dict(tiles_s=880),
                dict(account_mean=11),
                dict(peak=11),
            ):
                with self.subTest(bad=bad), self.assertRaises(AssertionError):
                    budget_trial.compare(baseline, {**faster, **bad})


if __name__ == "__main__":
    unittest.main()
