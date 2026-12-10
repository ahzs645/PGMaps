"""Unit tests for the glTF/GLB and USD SmartImposter model importers."""

import importlib.util
import json
import math
import struct
import tempfile
import unittest
from pathlib import Path

import numpy as np

SCRIPTS_DIR = Path(__file__).resolve().parent


def load_module(filename: str, name: str):
    spec = importlib.util.spec_from_file_location(name, SCRIPTS_DIR / filename)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


gltf_mod = load_module("smartimposter-gltf.py", "smartimposter_gltf")


def make_tree_gltf_bytes():
    """Create a synthetic Y-up glTF 2.0 tree (bark trunk prism + foliage crown pyramid)."""
    # Trunk: 4 vertices around base y=0..4, radius 0.25
    trunk_v = np.array(
        [
            [-0.25, 0.0, -0.25],
            [0.25, 0.0, -0.25],
            [0.25, 0.0, 0.25],
            [-0.25, 0.0, 0.25],
            [-0.15, 4.0, -0.15],
            [0.15, 4.0, -0.15],
            [0.15, 4.0, 0.15],
            [-0.15, 4.0, 0.15],
        ],
        dtype="<f4",
    )
    trunk_i = np.array(
        [0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7],
        dtype="<u2",
    )
    # Crown: pyramid from y=3..10, width 4 (-2..2 in X/Z)
    crown_v = np.array(
        [
            [-2.0, 3.0, -2.0],
            [2.0, 3.0, -2.0],
            [2.0, 3.0, 2.0],
            [-2.0, 3.0, 2.0],
            [0.0, 10.0, 0.0],
        ],
        dtype="<f4",
    )
    crown_i = np.array(
        [0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4, 0, 2, 1, 0, 3, 2],
        dtype="<u2",
    )

    chunks = [trunk_v.tobytes(), trunk_i.tobytes(), crown_v.tobytes(), crown_i.tobytes()]
    offsets = []
    pos = 0
    padded = bytearray()
    for ch in chunks:
        offsets.append((pos, len(ch)))
        padded.extend(ch)
        while len(padded) % 4:
            padded.append(0)
        pos = len(padded)
    bin_bytes = bytes(padded)

    doc = {
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [
            {"name": "root", "scale": [1.0, 1.5, 1.0], "children": [1]},
            {"name": "conifer", "mesh": 0, "translation": [0.0, 0.0, 0.0]},
        ],
        "materials": [
            {
                "name": "spruce_bark",
                "pbrMetallicRoughness": {"baseColorFactor": [0.18, 0.12, 0.08, 1.0]},
            },
            {
                "name": "spruce_needles",
                "alphaMode": "MASK",
                "doubleSided": True,
                "pbrMetallicRoughness": {"baseColorFactor": [0.04, 0.16, 0.05, 1.0]},
            },
        ],
        "meshes": [
            {
                "name": "tree",
                "primitives": [
                    {"attributes": {"POSITION": 0}, "indices": 1, "material": 0},
                    {"attributes": {"POSITION": 2}, "indices": 3, "material": 1},
                ],
            }
        ],
        "bufferViews": [
            {"buffer": 0, "byteOffset": offsets[0][0], "byteLength": offsets[0][1]},
            {"buffer": 0, "byteOffset": offsets[1][0], "byteLength": offsets[1][1]},
            {"buffer": 0, "byteOffset": offsets[2][0], "byteLength": offsets[2][1]},
            {"buffer": 0, "byteOffset": offsets[3][0], "byteLength": offsets[3][1]},
        ],
        "accessors": [
            {"bufferView": 0, "componentType": 5126, "count": len(trunk_v), "type": "VEC3"},
            {"bufferView": 1, "componentType": 5123, "count": len(trunk_i), "type": "SCALAR"},
            {"bufferView": 2, "componentType": 5126, "count": len(crown_v), "type": "VEC3"},
            {"bufferView": 3, "componentType": 5123, "count": len(crown_i), "type": "SCALAR"},
        ],
        "buffers": [{"byteLength": len(bin_bytes)}],
    }
    return doc, bin_bytes


def pack_glb(doc: dict, bin_bytes: bytes) -> bytes:
    json_bytes = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4:
        json_bytes += b" "
    padded_bin = bin_bytes + b"\x00" * ((4 - len(bin_bytes) % 4) % 4)
    total = 12 + 8 + len(json_bytes) + 8 + len(padded_bin)
    header = struct.pack("<4sII", b"glTF", 2, total)
    j_chunk = struct.pack("<II", len(json_bytes), 0x4E4F534A) + json_bytes
    b_chunk = struct.pack("<II", len(padded_bin), 0x004E4942) + padded_bin
    return header + j_chunk + b_chunk


class SmartImposterImporterTests(unittest.TestCase):
    def test_gltf_external_bin_normalizes_and_classifies_bark_vs_foliage(self):
        doc, bin_bytes = make_tree_gltf_bytes()
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            doc["buffers"][0]["uri"] = "tree.bin"
            (root / "tree.bin").write_bytes(bin_bytes)
            gltf_path = root / "tree.gltf"
            gltf_path.write_text(json.dumps(doc), encoding="utf-8")

            model = gltf_mod.gltf_to_model(gltf_path, "westernRedcedar")
            self.assertEqual(model["id"], "westernRedcedar")
            self.assertEqual(model["kind"], 0)
            # Parent scale Y=1.5 scaled height 10 -> 15 m, width stays 4 m.
            self.assertAlmostEqual(model["height"], 15.0, places=3)
            self.assertAlmostEqual(model["width"], 4.0, places=3)
            pts = np.asarray(model["positions"]).reshape((-1, 3))
            self.assertAlmostEqual(float(pts[:, 2].min()), 0.0, places=5)
            self.assertAlmostEqual(float(pts[:, 2].max()), 1.0, places=5)
            self.assertAlmostEqual(float(np.ptp(pts[:, 0])), 1.0, places=5)
            # Both bark (1) and foliage (0) vertices exist.
            self.assertIn(0, model["bark"])
            self.assertIn(1, model["bark"])
            # Foliage sRGB green > red; bark sRGB red > blue.
            f_rgb = model["palette"]["foliage"]
            b_rgb = model["palette"]["bark"]
            self.assertGreater(f_rgb[1], f_rgb[0])
            self.assertGreater(b_rgb[0], b_rgb[2])
            # Unit normals.
            nrms = np.asarray(model["normals"]).reshape((-1, 3))
            lengths = np.linalg.norm(nrms, axis=1)
            self.assertTrue(np.allclose(lengths, 1.0, atol=1e-4))

    def test_glb_solid_rock_sets_kind_4_and_solid_flag(self):
        doc, bin_bytes = make_tree_gltf_bytes()
        glb_bytes = pack_glb(doc, bin_bytes)
        with tempfile.TemporaryDirectory() as tmp:
            glb_path = Path(tmp) / "boulder.glb"
            glb_path.write_bytes(glb_bytes)
            model = gltf_mod.gltf_to_model(
                glb_path,
                "boulder",
                solid=True,
                cull=350,
                lod_scale=0.4,
                atlas_resolution=32,
                bark_color=[0.5, 0.49, 0.47],
            )
            self.assertEqual(model["id"], "boulder")
            self.assertEqual(model["kind"], 4)
            self.assertTrue(model["solid"])
            self.assertEqual(model["cull"], 350.0)
            self.assertEqual(model["atlasResolution"], 32)
            self.assertTrue(all(w == 1 for w in model["bark"]))

    def test_rgb_and_model_id_parsers(self):
        self.assertEqual(gltf_mod.parse_model_id("pine_v1"), "pine_v1")
        with self.assertRaises(Exception):
            gltf_mod.parse_model_id("../bad-id")
        self.assertEqual(gltf_mod.parse_rgb_triplet("128,64,32"), [0.502, 0.251, 0.1255])
        self.assertEqual(gltf_mod.parse_rgb_triplet("0.2,0.4,0.6"), [0.2, 0.4, 0.6])

    def test_usd_script_accepts_any_word_model_id(self):
        source = (SCRIPTS_DIR / "smartimposter-usd.py").read_text(encoding="utf-8")
        self.assertNotIn('choices=("pine", "spruce")', source)
        self.assertIn("parse_model_id", source)
        self.assertIn("--solid", source)


if __name__ == "__main__":
    unittest.main()
