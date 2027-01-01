# Branch models in LiDAR Explorer

Open **More views → Branch models** or use `/dev/lidar/explorer/#panel=structure`. The side panel and 3D scene use the file selected in this view. Changing Explorer plots or leaving this view closes the local product. No file contents are uploaded, stored in a share link or merged with an active survey.

The Nazko capture returned no fitted branch product. The built-in scene uses three **synthetic teaching trees**. The **Example** button downloads their cylinder models and indexed meshes as a JSON file. The cylinder and mesh surfaces differ intentionally. The example mesh has tapered ends. Its dimensions and tree attributes are invented.

## Inspect a model

- Choose **Cylinders** for closed, constant-radius surfaces, **Axes** for their centrelines, or **Mesh** for the supplied indexed triangles. Each mode lists the trees that have that representation. The tree table and 3D pick use tree IDs within the open file only.
- Click geometry or choose a tree ID in the table. Amber marks the selected tree. Coral and a ring locate the selected cylinder or triangle. **Isolate tree** fits just that tree in the scene. **Show context** restores the other eligible trees. The table remains available for changing trees.
- Drag to orbit, hold Shift and drag to pan, and scroll to zoom. Two fingers pan and pinch. With the canvas focused, use the arrow keys to orbit, Shift and arrows to pan, + and − to zoom, Home to reset, Enter to inspect the centre and Escape to clear the selection. The camera menu offers fixed views. The grid shows metric intervals under the displayed geometry.
- Use the inspection arrows or enter a one-based part number to step through the file order. A cylinder's parent link jumps to that cylinder. Mesh inspection reports original zero-based vertex indices. Changing between axes and cylinders retains the part. Switching to or from the mesh clears the part because the file defines no face-to-cylinder correspondence.
- Click column names to sort. Missing values sort last. Enter either or both endpoints and choose **Apply**. Multiple ranges use an inclusive intersection on unrounded values. A missing measurement fails a range on that field. Clear **Filter 3D view** to restrict just the table. A selection removed from a linked scene clears automatically.

## Local JSON format

Choose **Open JSON** with a UTF-8 JSON file up to 8 MiB. Use format `pgmaps-tree-structure-v1`, units `m` and a source label identifying the original survey and processing run. X points east, Y north and Z up in one Cartesian frame. Provide coordinates in metres, including elevation. The viewer subtracts a local origin before GPU conversion and retains input coordinates for inspection. It does no reprojection or point-cloud fitting.

```json
{
  "format": "pgmaps-tree-structure-v1",
  "source": "Synthetic file format illustration",
  "units": "m",
  "synthetic": true,
  "trees": [
    {
      "id": "A01",
      "metrics": { "dbhCm": 24, "crownRadius": 1.4 },
      "cylinders": [
        { "id": 0, "parent": null, "start": [0, 0, 0], "end": [0, 0, 2], "radius": 0.12 },
        { "id": 1, "parent": 0, "start": [0, 0, 2], "end": [0.5, 0.5, 3], "radius": 0.06 }
      ]
    },
    {
      "id": "B01",
      "mesh": {
        "vertices": [
          [2, 0, 0],
          [3, 0, 0],
          [2, 1, 0],
          [2, 0, 2]
        ],
        "faces": [
          [0, 2, 1],
          [0, 1, 3],
          [1, 2, 3],
          [2, 0, 3]
        ]
      }
    }
  ]
}
```

- Use `synthetic: true` for instructional or simulated data. The optional flag controls the provenance badge. Local provenance and physical accuracy remain the file author's responsibility.
- Supply 1 to 1,000 trees with distinct IDs. IDs can be trimmed, nonempty strings up to 128 characters or safe integers. Numeric ID 1 and the string `"1"` identify the same object.
- A tree can have cylinders, a mesh, or both. Each cylinder has a unique ID within its tree, a parent ID, two distinct XYZ triples and a positive radius in metres. Include exactly one null parent per cylinder tree. Forward references are allowed. Missing links and cycles reject the file. Joints are drawn at supplied endpoints. The viewer checks parentage and does no snapping or physical connectivity tests.
- A mesh needs vertices and faces. Each face lists three valid zero-based indices and must have positive area. All vertices must be referenced. Open surfaces are allowed. No manifold or watertightness claim is made.
- Limits across all trees are 12,000 cylinders, 100,000 indexed vertices and 100,000 triangle faces. Measurements must be finite numbers with absolute value at most 100,000,000. Keep the spatial extent local enough for single-precision graphics. Invalid files leave the last valid scene intact.

## Measurements

Height is the difference between the greatest and smallest axis endpoint Z, using mesh vertex Z for mesh-only trees. The base is the start of the root cylinder. Maximum diameter uses the largest cylinder diameter. Total axis length adds Euclidean segment lengths. Gross QSM volume adds π × radius² × length over every cylinder, including overlaps and branches. Tessellation uses 12 sides, or 8 when more than 3,000 cylinders are shown, without changing these measurements. Surface area sums triangle cross-product areas once per face. The viewer computes no volume from an arbitrary mesh.

Optional per-tree `metrics` retain the fitting software's supplied values. Absent values remain unavailable.

| Field         | Intended meaning                                    |
| ------------- | --------------------------------------------------- |
| `dbhCm`       | Diameter at breast height in centimetres, positive  |
| `crownRadius` | Approximate crown radius in metres, zero or greater |
| `dimension`   | Branch-length scaling dimension                     |
| `monocotal`   | Palm-like form score                                |
| `bend`        | Relative stem bend                                  |
| `branchSlope` | Model-specific slope or lean descriptor             |
| `dominance`   | Mean branch dominance                               |
| `branchAngle` | Mean branching angle in degrees, 0 to 180           |
| `children`    | Mean number of child branches                       |

The viewer never derives DBH, branch descriptors or crown dimensions from an airborne return sample. Compare supplied descriptors only when their underlying definitions match.
