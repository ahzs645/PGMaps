"""Flatten a licensed Quixel Megaplant USD export for the PGMaps SmartImposter baker.

Requires usd-core, numpy and fast-simplification. Keep the export beside its
referenced foliage USD. The resulting JSON contains the source geometry and
belongs outside version control.
"""

import argparse
import json
import re
from pathlib import Path

import fast_simplification
import numpy as np
from pxr import Usd, UsdGeom, UsdShade

VALID_MODEL_ID = re.compile(r"^\w+$")


def parse_model_id(value: str) -> str:
    if not VALID_MODEL_ID.match(value):
        raise argparse.ArgumentTypeError(f"Invalid SmartImposter model id {value!r}; expected word characters only")
    return value


def reduce_mesh(points, triangles, target):
    if len(triangles) > target * 20:
        # Weld the exported needles and bark before quadric reduction. The
        # source prototypes can contain hundreds of thousands of tiny faces.
        origin = points.min(axis=0)
        size = np.ptp(points, axis=0).max() / 72
        cells = np.floor((points - origin) / size).astype(np.int32)
        _, cell_index = np.unique(cells, axis=0, return_inverse=True)
        counts = np.bincount(cell_index)
        clustered = np.column_stack([
            np.bincount(cell_index, weights=points[:, axis]) / counts for axis in range(3)
        ])
        welded = cell_index[triangles]
        a, b, c = welded.T
        welded = welded[(a != b) & (a != c) & (b != c)]
        if len(welded):
            _, unique = np.unique(np.sort(welded, axis=1), axis=0, return_index=True)
            points, triangles = clustered, welded[np.sort(unique)]
    selected, reindex = np.unique(triangles, return_inverse=True)
    vertices = np.ascontiguousarray(points[selected], dtype=np.float64)
    faces = np.ascontiguousarray(reindex.reshape(-1, 3), dtype=np.int32)
    if len(faces) <= target:
        return vertices, faces
    vertices, faces = fast_simplification.simplify(vertices, faces, target_count=target, agg=7)
    if not len(faces):
        raise ValueError("Mesh reduction removed an entire material")
    return vertices, faces


def mesh_materials(prim, triangle_budget):
    mesh = UsdGeom.Mesh(prim)
    points = np.asarray(mesh.GetPointsAttr().Get())
    counts = np.asarray(mesh.GetFaceVertexCountsAttr().Get())
    if np.any((counts != 3) & (counts != 4)):
        raise ValueError(f"{prim.GetPath()} has faces other than triangles and quads")
    starts = np.cumsum(counts) - counts
    corners = np.asarray(mesh.GetFaceVertexIndicesAttr().Get())
    bark = np.ones(len(counts), dtype=bool)
    for subset in UsdGeom.Subset.GetAllGeomSubsets(mesh):
        material, _ = UsdShade.MaterialBindingAPI(subset.GetPrim()).ComputeBoundMaterial()
        name = material.GetPrim().GetName().lower() if material else subset.GetPrim().GetName().lower()
        bark[np.asarray(subset.GetIndicesAttr().Get(), dtype=int)] = not any(
            label in name for label in ("twosided", "foliage", "leaf", "needle")
        )

    for woody in (False, True):
        selected = bark == woody
        if not np.any(selected):
            continue
        triangles = corners[starts[selected, None] + [0, 1, 2]]
        second = corners[starts[selected & (counts == 4), None] + [0, 2, 3]]
        triangles = np.concatenate((triangles, second))
        if mesh.GetOrientationAttr().Get() == UsdGeom.Tokens.leftHanded:
            triangles = triangles[:, [0, 2, 1]]
        vertices, triangles = reduce_mesh(points, triangles, triangle_budget[woody])
        yield woody, vertices, triangles


def transformed(meshes, transform):
    matrix = np.asarray(transform)
    reverse = np.linalg.det(matrix[:3, :3]) < 0
    for woody, vertices, triangles in meshes:
        yield woody, vertices @ matrix[:3, :3] + matrix[3, :3], triangles[:, [0, 2, 1]] if reverse else triangles


def collect(stage):
    frame = Usd.TimeCode.Default()
    cache = UsdGeom.XformCache(frame)
    instancers = [prim for prim in stage.Traverse() if prim.IsA(UsdGeom.PointInstancer)]
    prototype_paths = set()
    for prim in instancers:
        instancer = UsdGeom.PointInstancer(prim)
        roots = [stage.GetPrimAtPath(path) for path in instancer.GetPrototypesRel().GetTargets()]
        prototype_paths.update(root.GetPath() for root in roots)
        branches = []
        for root in roots:
            inverse = cache.GetLocalToWorldTransform(root).GetInverse()
            branches.append([
                part
                for child in Usd.PrimRange(root)
                if child.IsA(UsdGeom.Mesh)
                for part in transformed(mesh_materials(child, (190, 50)), cache.GetLocalToWorldTransform(child) * inverse)
            ])
        transforms = instancer.ComputeInstanceTransformsAtTime(frame, frame)
        for slot, instance in zip(instancer.GetProtoIndicesAttr().Get(), transforms):
            yield from transformed(branches[slot], instance * cache.GetLocalToWorldTransform(prim))
    for prim in stage.Traverse():
        if prim.IsA(UsdGeom.Mesh) and not any(prim.GetPath().HasPrefix(path) for path in prototype_paths):
            yield from transformed(mesh_materials(prim, (2600, 2600)), cache.GetLocalToWorldTransform(prim))


def colour(stage, needles, fallback=None):
    for prim in stage.Traverse():
        if not prim.IsA(UsdShade.Shader):
            continue
        name = prim.GetName().lower()
        if any(key in name for key in ("twosided", "foliage", "needle")) != needles:
            continue
        value = UsdShade.Shader(prim).GetInput("diffuseColor").Get()
        if value is not None:
            return [12.92 * x if x <= 0.0031308 else 1.055 * x ** (1 / 2.4) - 0.055 for x in value]
    if fallback is not None:
        return fallback
    raise ValueError(f"Missing USD {'foliage' if needles else 'bark'} colour")


def as_model(
    stage,
    name,
    *,
    kind=None,
    height_m=None,
    width_m=None,
    cull=None,
    lod_scale=None,
    atlas_resolution=None,
    solid=False,
):
    if UsdGeom.GetStageUpAxis(stage) != UsdGeom.Tokens.y:
        raise ValueError("Expected a Y-up Megaplant USD archive")
    grouped = {False: [], True: []}
    for woody, points, triangles in collect(stage):
        grouped[True if solid else woody].append((points, triangles))

    if solid:
        if not grouped[True]:
            raise ValueError("Expected geometry in the USD")
    elif not all(grouped.values()):
        raise ValueError("Expected both bark and foliage in the USD (pass --solid for bark/rock-only props)")
    vertices, triangles, bark = [], [], []
    for woody, parts in grouped.items():
        if not parts:
            continue
        count = 0
        adjusted = []
        for points, faces in parts:
            adjusted.append(faces + count)
            count += len(points)
        points, faces = reduce_mesh(
            np.concatenate([points for points, _ in parts]),
            np.concatenate(adjusted),
            3200 if woody else 10500,
        )
        triangles.append(faces + sum(len(part) for part in vertices))
        vertices.append(points)
        bark.extend([int(woody)] * len(points))

    points = np.concatenate(vertices)
    points = np.column_stack((points[:, 0], -points[:, 2], points[:, 1]))
    raw_width = float(np.ptp(points[:, :2], axis=0).max())
    raw_height = float(np.ptp(points[:, 2]))
    if min(raw_width, raw_height) <= 0 or not np.isfinite(points).all():
        raise ValueError("Invalid mesh bounds")
    points[:, :2] = (points[:, :2] - (points[:, :2].min(axis=0) + points[:, :2].max(axis=0)) * 0.5) / raw_width
    points[:, 2] = (points[:, 2] - points[:, 2].min()) / raw_height
    faces = np.concatenate(triangles)
    normals = np.zeros_like(points)
    a, b, c = points[faces].transpose(1, 0, 2)
    face_normals = np.cross(b - a, c - a)
    for corner in range(3):
        np.add.at(normals, faces[:, corner], face_normals)
    lengths = np.linalg.norm(normals, axis=1)
    normals /= np.where(lengths > 0, lengths, 1)[:, None]
    bark_colour = colour(stage, False, fallback=[0.42, 0.36, 0.30] if solid else None)
    foliage_colour = colour(stage, True, fallback=bark_colour if solid else None)
    result = {
        "id": name,
        "kind": (4 if solid else 0) if kind is None else kind,
        "height": round(raw_height, 4) if height_m is None else height_m,
        "width": round(raw_width, 4) if width_m is None else width_m,
        "cull": 0 if cull is None else cull,
        "lodScale": 1 if lod_scale is None else lod_scale,
        "positions": points.round(6).ravel().tolist(),
        "normals": normals.round(6).ravel().tolist(),
        "bark": bark,
        "indices": faces.ravel().tolist(),
        "palette": {"foliage": foliage_colour, "bark": bark_colour},
    }
    if solid:
        result["solid"] = True
    if atlas_resolution is not None:
        result["atlasResolution"] = atlas_resolution
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("model", type=parse_model_id, help="Target SmartImposter model ID (e.g. pine, westernRedcedar, stump)")
    parser.add_argument("output", type=Path)
    parser.add_argument("--kind", type=int, choices=(0, 1, 2, 3, 4), default=None, help="SIPL kind: 0 tree, 1 shrub, 2 plant, 3 grass, 4 rock/solid")
    parser.add_argument("--height", type=float, default=None, help="Override physical reference height in metres")
    parser.add_argument("--width", type=float, default=None, help="Override physical reference width in metres")
    parser.add_argument("--cull", type=float, default=None, help="Draw distance in metres (0 = unlimited)")
    parser.add_argument("--lod-scale", type=float, default=None, help="Near-mesh <-> impostor LOD distance multiplier")
    parser.add_argument("--atlas-resolution", type=int, choices=(32, 64), default=None, help="Atlas cell resolution (32 or 64)")
    parser.add_argument("--solid", action="store_true", help="Treat the asset as solid wood/rock (kind 4 by default, no foliage required)")
    args = parser.parse_args()
    model = as_model(
        Usd.Stage.Open(str(args.source)),
        args.model,
        kind=args.kind,
        height_m=args.height,
        width_m=args.width,
        cull=args.cull,
        lod_scale=args.lod_scale,
        atlas_resolution=args.atlas_resolution,
        solid=args.solid,
    )
    args.output.write_text(json.dumps(model, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{args.source.name}: {len(model['indices']) // 3:,} triangles for {args.model}")


if __name__ == "__main__":
    main()
