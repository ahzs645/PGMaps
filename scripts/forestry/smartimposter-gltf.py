"""Convert a CC0 or licensed glTF 2.0 (.gltf / .glb) mesh for PGMaps' SmartImposter baker.

Works cleanly with Poly Haven CC0 nature models (e.g. fir_tree_01, pine_tree_01,
tree_stump_01, dead_tree_trunk, fern_02, shrub_01, grass_medium_01, boulder_01,
rock_moss_set_01) or any other standard Y-up glTF 2.0 asset.

Requires only Python 3 and numpy (optional `fast_simplification` improves decimation
on high-poly scans; otherwise falls back to deterministic voxel vertex clustering).
Write outputs into a local directory outside git and point `PGMAPS_SMARTIMPOSTER_MODELS_DIR`
at that directory when running `npm run engines:build -- --engine=smartimposter`.
"""

import argparse
import base64
import json
import math
import re
import struct
from pathlib import Path
from typing import Any

import numpy as np

try:
    import fast_simplification  # type: ignore
except ImportError:
    fast_simplification = None

VALID_MODEL_ID = re.compile(r"^\w+$")

FOLIAGE_HINTS = (
    "foliage",
    "leaf",
    "leaves",
    "needle",
    "needles",
    "frond",
    "fern",
    "grass",
    "blade",
    "sedge",
    "flower",
    "petal",
    "moss",
    "twig",
    "canopy",
    "crown",
    "twosided",
    "alpha",
)

WOOD_OR_ROCK_HINTS = (
    "bark",
    "trunk",
    "stem",
    "wood",
    "log",
    "stump",
    "root",
    "rock",
    "stone",
    "boulder",
    "cliff",
    "soil",
    "dirt",
)

COMPONENT_DTYPES: dict[int, np.dtype[Any]] = {
    5120: np.dtype("<i1"),
    5121: np.dtype("<u1"),
    5122: np.dtype("<i2"),
    5123: np.dtype("<u2"),
    5125: np.dtype("<u4"),
    5126: np.dtype("<f4"),
}

TYPE_COUNTS: dict[str, int] = {
    "SCALAR": 1,
    "VEC2": 2,
    "VEC3": 3,
    "VEC4": 4,
    "MAT2": 4,
    "MAT3": 9,
    "MAT4": 16,
}


def parse_model_id(value: str) -> str:
    if not VALID_MODEL_ID.match(value):
        raise argparse.ArgumentTypeError(
            f"Invalid SmartImposter model id {value!r}; expected word characters only"
        )
    return value


def parse_rgb_triplet(value: str) -> list[float]:
    parts = [float(p.strip()) for p in value.split(",")]
    if len(parts) != 3:
        raise argparse.ArgumentTypeError(f"Expected 3 comma-separated channels, got {value!r}")
    if any(p > 1.0 for p in parts):
        parts = [p / 255.0 for p in parts]
    if any(not (0.0 <= p <= 1.0) or not math.isfinite(p) for p in parts):
        raise argparse.ArgumentTypeError(f"RGB channels out of range: {value!r}")
    return [round(p, 4) for p in parts]


def linear_to_srgb(x: float) -> float:
    x = max(0.0, min(1.0, float(x)))
    return 12.92 * x if x <= 0.0031308 else 1.055 * (x ** (1.0 / 2.4)) - 0.055


def load_gltf(path: Path) -> tuple[dict[str, Any], list[bytes]]:
    raw = path.read_bytes()
    if path.suffix.lower() == ".glb" or raw[:4] == b"glTF":
        if len(raw) < 12 or raw[:4] != b"glTF":
            raise ValueError(f"{path} is not a valid GLB file")
        magic, version, total_length = struct.unpack_from("<4sII", raw, 0)
        if version != 2 or total_length > len(raw):
            raise ValueError(f"Unsupported GLB header in {path} (version {version})")
        offset = 12
        doc: dict[str, Any] | None = None
        bin_chunk: bytes = b""
        while offset + 8 <= total_length:
            chunk_len, chunk_type = struct.unpack_from("<II", raw, offset)
            chunk_data = raw[offset + 8 : offset + 8 + chunk_len]
            offset += 8 + chunk_len
            if chunk_type == 0x4E4F534A:  # JSON
                doc = json.loads(chunk_data.decode("utf-8"))
            elif chunk_type == 0x004E4942:  # BIN
                bin_chunk = chunk_data
        if doc is None:
            raise ValueError(f"Missing JSON chunk in {path}")
        buffers: list[bytes] = []
        for idx, buf in enumerate(doc.get("buffers", [])):
            uri = buf.get("uri")
            if uri is None and idx == 0:
                buffers.append(bin_chunk)
            elif uri is not None:
                buffers.append(_resolve_buffer_uri(path.parent, uri))
            else:
                raise ValueError(f"Buffer {idx} in {path} has no URI or BIN chunk")
        return doc, buffers

    doc = json.loads(raw.decode("utf-8"))
    buffers = []
    for idx, buf in enumerate(doc.get("buffers", [])):
        uri = buf.get("uri")
        if not uri:
            raise ValueError(f"Buffer {idx} in {path} is missing a URI")
        buffers.append(_resolve_buffer_uri(path.parent, uri))
    return doc, buffers


def _resolve_buffer_uri(base_dir: Path, uri: str) -> bytes:
    if uri.startswith("data:"):
        _, encoded = uri.split(",", 1)
        return base64.b64decode(encoded)
    target = (base_dir / uri).resolve()
    if not target.is_file():
        raise FileNotFoundError(f"Referenced glTF buffer not found: {target}")
    return target.read_bytes()


def read_accessor(doc: dict[str, Any], buffers: list[bytes], accessor_index: int) -> np.ndarray:
    acc = doc["accessors"][accessor_index]
    if "sparse" in acc:
        raise ValueError("Sparse glTF accessors are not supported")
    count = int(acc["count"])
    comp_dtype = COMPONENT_DTYPES[int(acc["componentType"])]
    num_comps = TYPE_COUNTS[acc["type"]]
    item_bytes = comp_dtype.itemsize * num_comps

    bv_index = acc.get("bufferView")
    if bv_index is None:
        arr = np.zeros((count, num_comps), dtype=comp_dtype)
    else:
        bv = doc["bufferViews"][bv_index]
        buf = buffers[int(bv["buffer"])]
        base_offset = int(bv.get("byteOffset", 0)) + int(acc.get("byteOffset", 0))
        stride = int(bv.get("byteStride", item_bytes))
        if stride == item_bytes:
            arr = np.frombuffer(buf, dtype=comp_dtype, count=count * num_comps, offset=base_offset)
            arr = arr.reshape((count, num_comps)).copy()
        else:
            out = np.empty((count, num_comps), dtype=comp_dtype)
            for row in range(count):
                row_off = base_offset + row * stride
                out[row] = np.frombuffer(buf, dtype=comp_dtype, count=num_comps, offset=row_off)
            arr = out

    if acc.get("normalized"):
        info = np.iinfo(comp_dtype)
        arr = arr.astype(np.float64) / (float(info.max) if info.min == 0 else float(info.max))
        if comp_dtype.kind == "i":
            arr = np.clip(arr, -1.0, 1.0)
    return arr[:, 0] if num_comps == 1 else arr


def node_matrix(node: dict[str, Any]) -> np.ndarray:
    if "matrix" in node:
        # glTF matrices are column-major 4x4.
        return np.asarray(node["matrix"], dtype=np.float64).reshape((4, 4)).T
    t = np.asarray(node.get("translation", [0.0, 0.0, 0.0]), dtype=np.float64)
    q = np.asarray(node.get("rotation", [0.0, 0.0, 0.0, 1.0]), dtype=np.float64)
    s = np.asarray(node.get("scale", [1.0, 1.0, 1.0]), dtype=np.float64)
    qx, qy, qz, qw = q
    norm = math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw) or 1.0
    qx, qy, qz, qw = qx / norm, qy / norm, qz / norm, qw / norm
    rot = np.array(
        [
            [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qz * qw), 2 * (qx * qz + qy * qw)],
            [2 * (qx * qy + qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * qw)],
            [2 * (qx * qz - qy * qw), 2 * (qy * qz + qx * qw), 1 - 2 * (qx * qx + qy * qy)],
        ],
        dtype=np.float64,
    )
    m = np.eye(4, dtype=np.float64)
    m[:3, :3] = rot * s[None, :]
    m[:3, 3] = t
    return m


def iter_scene_meshes(doc: dict[str, Any]):
    nodes = doc.get("nodes", [])
    scenes = doc.get("scenes", [])
    if scenes:
        scene_index = int(doc.get("scene", 0))
        roots = scenes[scene_index].get("nodes", [])
    else:
        referenced = {child for n in nodes for child in n.get("children", [])}
        roots = [i for i in range(len(nodes)) if i not in referenced]

    def walk(node_idx: int, parent_xform: np.ndarray):
        node = nodes[node_idx]
        world = parent_xform @ node_matrix(node)
        if "mesh" in node:
            yield int(node["mesh"]), node.get("name", ""), world
        for child in node.get("children", []):
            yield from walk(int(child), world)

    identity = np.eye(4, dtype=np.float64)
    for root in roots:
        yield from walk(int(root), identity)


def classify_woody(material: dict[str, Any] | None, mesh_name: str, node_name: str, solid: bool) -> bool:
    if solid:
        return True
    mat_name = (material or {}).get("name", "").lower()
    combined = f"{mat_name} {mesh_name.lower()} {node_name.lower()}"
    if any(hint in combined for hint in FOLIAGE_HINTS):
        return False
    if any(hint in combined for hint in WOOD_OR_ROCK_HINTS):
        return True
    if material:
        alpha_mode = material.get("alphaMode", "OPAQUE")
        if alpha_mode in ("MASK", "BLEND") or material.get("doubleSided") is True:
            return False
        pbr = material.get("pbrMetallicRoughness", {})
        base = pbr.get("baseColorFactor")
        if base and len(base) >= 3 and base[1] > max(base[0], base[2]) * 1.12:
            return False
    return True


def material_srgb(material: dict[str, Any] | None) -> list[float] | None:
    if not material:
        return None
    pbr = material.get("pbrMetallicRoughness", {})
    base = pbr.get("baseColorFactor")
    if not base or len(base) < 3:
        return None
    # Treat pure white [1, 1, 1] with a texture as unspecified so defaults or CLI colour win.
    if "baseColorTexture" in pbr and all(abs(float(c) - 1.0) < 1e-3 for c in base[:3]):
        return None
    return [round(linear_to_srgb(c), 4) for c in base[:3]]


def voxel_weld(points: np.ndarray, triangles: np.ndarray, resolution: int) -> tuple[np.ndarray, np.ndarray]:
    origin = points.min(axis=0)
    span = float(np.ptp(points, axis=0).max())
    if span <= 0:
        return points, triangles
    cell_size = span / max(8, resolution)
    cells = np.floor((points - origin) / cell_size).astype(np.int32)
    _, cell_index = np.unique(cells, axis=0, return_inverse=True)
    counts = np.bincount(cell_index)
    clustered = np.column_stack(
        [np.bincount(cell_index, weights=points[:, axis]) / counts for axis in range(3)]
    )
    welded = cell_index[triangles]
    a, b, c = welded.T
    welded = welded[(a != b) & (a != c) & (b != c)]
    if not len(welded):
        return points, triangles
    _, unique = np.unique(np.sort(welded, axis=1), axis=0, return_index=True)
    return clustered, welded[np.sort(unique)]


def reduce_mesh(points: np.ndarray, triangles: np.ndarray, target: int) -> tuple[np.ndarray, np.ndarray]:
    if len(triangles) > target * 20:
        points, triangles = voxel_weld(points, triangles, 72)
    selected, reindex = np.unique(triangles, return_inverse=True)
    vertices = np.ascontiguousarray(points[selected], dtype=np.float64)
    faces = np.ascontiguousarray(reindex.reshape(-1, 3), dtype=np.int32)
    if len(faces) <= target:
        return vertices, faces
    if fast_simplification is not None:
        vertices, faces = fast_simplification.simplify(vertices, faces, target_count=target, agg=7)
        if len(faces):
            return vertices, faces
    # Deterministic numpy fallback when `fast_simplification` is not installed.
    for res in (96, 64, 48, 36, 28, 20):
        cand_v, cand_f = voxel_weld(vertices, faces, res)
        if len(cand_f) <= target and len(cand_f) > 0:
            sel, reidx = np.unique(cand_f, return_inverse=True)
            return np.ascontiguousarray(cand_v[sel], dtype=np.float64), np.ascontiguousarray(
                reidx.reshape(-1, 3), dtype=np.int32
            )
    return vertices, faces


def gltf_to_model(
    source: Path,
    model_id: str,
    *,
    kind: int | None = None,
    height_m: float | None = None,
    width_m: float | None = None,
    cull: float = 0.0,
    lod_scale: float = 1.0,
    atlas_resolution: int | None = None,
    solid: bool = False,
    bark_triangles: int = 3200,
    foliage_triangles: int = 10500,
    foliage_color: list[float] | None = None,
    bark_color: list[float] | None = None,
) -> dict[str, Any]:
    doc, buffers = load_gltf(source)
    meshes = doc.get("meshes", [])
    materials = doc.get("materials", [])
    grouped: dict[bool, list[tuple[np.ndarray, np.ndarray]]] = {False: [], True: []}
    detected_colors: dict[bool, list[float]] = {}

    for mesh_idx, node_name, world in iter_scene_meshes(doc):
        mesh = meshes[mesh_idx]
        mesh_name = mesh.get("name", "")
        linear_part = world[:3, :3]
        translation = world[:3, 3]
        flip_winding = float(np.linalg.det(linear_part)) < 0.0
        for prim in mesh.get("primitives", []):
            mode = int(prim.get("mode", 4))
            if mode != 4:
                continue  # Triangles only
            attrs = prim.get("attributes", {})
            if "POSITION" not in attrs:
                continue
            pos = read_accessor(doc, buffers, int(attrs["POSITION"])).astype(np.float64)
            if "indices" in prim:
                idx = read_accessor(doc, buffers, int(prim["indices"])).astype(np.int64)
                faces = idx.reshape((-1, 3))
            else:
                n = (len(pos) // 3) * 3
                faces = np.arange(n, dtype=np.int64).reshape((-1, 3))
            if not len(faces):
                continue
            world_pos = pos @ linear_part.T + translation
            if flip_winding:
                faces = faces[:, [0, 2, 1]]
            mat = materials[int(prim["material"])] if "material" in prim else None
            woody = classify_woody(mat, mesh_name, node_name, solid)
            grouped[woody].append((world_pos, faces))
            if woody not in detected_colors:
                c = material_srgb(mat)
                if c is not None:
                    detected_colors[woody] = c

    if not grouped[False] and not grouped[True]:
        raise ValueError(f"No triangle geometry found in {source}")

    vertices_list: list[np.ndarray] = []
    faces_list: list[np.ndarray] = []
    bark_list: list[int] = []
    vertex_offset = 0
    for woody, target in ((False, foliage_triangles), (True, bark_triangles)):
        parts = grouped[woody]
        if not parts:
            continue
        part_offset = 0
        merged_pos = []
        merged_faces = []
        for pos, faces in parts:
            merged_pos.append(pos)
            merged_faces.append(faces + part_offset)
            part_offset += len(pos)
        verts, tris = reduce_mesh(np.concatenate(merged_pos), np.concatenate(merged_faces), target)
        vertices_list.append(verts)
        faces_list.append(tris + vertex_offset)
        bark_list.extend([int(woody)] * len(verts))
        vertex_offset += len(verts)

    # Convert glTF Y-up (+X right, +Y up, +Z forward) to PGMaps Z-up (+X east, +Y north, +Z up).
    raw_points = np.concatenate(vertices_list)
    points = np.column_stack((raw_points[:, 0], -raw_points[:, 2], raw_points[:, 1]))
    raw_width = float(np.ptp(points[:, :2], axis=0).max())
    raw_height = float(np.ptp(points[:, 2]))
    if min(raw_width, raw_height) <= 0.0 or not np.isfinite(points).all():
        raise ValueError(f"Invalid bounds in {source} (width={raw_width}, height={raw_height})")

    # Center horizontally and rest the base on z = 0 with unit height.
    xy_center = (points[:, :2].min(axis=0) + points[:, :2].max(axis=0)) * 0.5
    points[:, :2] = (points[:, :2] - xy_center) / raw_width
    points[:, 2] = (points[:, 2] - points[:, 2].min()) / raw_height

    faces = np.concatenate(faces_list)
    normals = np.zeros_like(points)
    a, b, c = points[faces].transpose(1, 0, 2)
    face_normals = np.cross(b - a, c - a)
    for corner in range(3):
        np.add.at(normals, faces[:, corner], face_normals)
    lengths = np.linalg.norm(normals, axis=1)
    normals /= np.where(lengths > 1e-12, lengths, 1.0)[:, None]
    degenerate = lengths <= 1e-12
    if np.any(degenerate):
        normals[degenerate] = np.array([0.0, 0.0, 1.0])

    resolved_bark = bark_color or detected_colors.get(True) or [0.42, 0.36, 0.30]
    resolved_foliage = (
        foliage_color
        or detected_colors.get(False)
        or (resolved_bark if solid else [0.24, 0.39, 0.21])
    )
    resolved_kind = (4 if solid else 0) if kind is None else kind
    model: dict[str, Any] = {
        "id": model_id,
        "kind": resolved_kind,
        "height": round(raw_height, 4) if height_m is None else float(height_m),
        "width": round(raw_width, 4) if width_m is None else float(width_m),
        "cull": float(cull),
        "lodScale": float(lod_scale),
        "positions": points.round(6).ravel().tolist(),
        "normals": normals.round(6).ravel().tolist(),
        "bark": bark_list,
        "indices": faces.ravel().tolist(),
        "palette": {"foliage": resolved_foliage, "bark": resolved_bark},
    }
    if solid:
        model["solid"] = True
    if atlas_resolution is not None:
        model["atlasResolution"] = atlas_resolution
    return model


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Path to a .gltf or .glb asset")
    parser.add_argument(
        "model",
        type=parse_model_id,
        help="Target SmartImposter model ID (e.g. fir, stump, swordFern, boulder)",
    )
    parser.add_argument("output", type=Path, help="Output JSON path inside PGMAPS_SMARTIMPOSTER_MODELS_DIR")
    parser.add_argument(
        "--kind",
        type=int,
        choices=(0, 1, 2, 3, 4),
        default=None,
        help="SIPL kind: 0 tree, 1 shrub, 2 plant, 3 grass, 4 rock/deadwood",
    )
    parser.add_argument("--height", type=float, default=None, help="Physical reference height in metres")
    parser.add_argument("--width", type=float, default=None, help="Physical reference width in metres")
    parser.add_argument("--cull", type=float, default=0.0, help="Draw distance in metres (0 = unlimited)")
    parser.add_argument("--lod-scale", type=float, default=1.0, help="Near-mesh <-> impostor LOD distance multiplier")
    parser.add_argument(
        "--atlas-resolution",
        type=int,
        choices=(32, 64),
        default=None,
        help="Baked atlas cell resolution (32 for compact ground props, 64 for trees)",
    )
    parser.add_argument(
        "--solid",
        action="store_true",
        help="Treat every triangle as opaque bark/rock (sets kind=4 by default)",
    )
    parser.add_argument("--bark-triangles", type=int, default=3200, help="Target triangle cap for bark/solid parts")
    parser.add_argument("--foliage-triangles", type=int, default=10500, help="Target triangle cap for foliage parts")
    parser.add_argument(
        "--foliage-color",
        type=parse_rgb_triplet,
        default=None,
        help="Override sRGB foliage colour as r,g,b (0-1 or 0-255)",
    )
    parser.add_argument(
        "--bark-color",
        type=parse_rgb_triplet,
        default=None,
        help="Override sRGB bark/rock colour as r,g,b (0-1 or 0-255)",
    )
    args = parser.parse_args()
    model = gltf_to_model(
        args.source,
        args.model,
        kind=args.kind,
        height_m=args.height,
        width_m=args.width,
        cull=args.cull,
        lod_scale=args.lod_scale,
        atlas_resolution=args.atlas_resolution,
        solid=args.solid,
        bark_triangles=args.bark_triangles,
        foliage_triangles=args.foliage_triangles,
        foliage_color=args.foliage_color,
        bark_color=args.bark_color,
    )
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(model, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{args.source.name}: {len(model['indices']) // 3:,} triangles for {args.model}")


if __name__ == "__main__":
    main()
