# Tree models layer

Open **Layers → Tree models** in the LiDAR explorer, or use a link with `with=branches`. The layer draws fitted stems and branches over the returns of the open plot. `useBranches.tsx` holds its state and `BranchRow.tsx` its controls. The parser, geometry and settings are a separate chunk that loads with the first file.

No plot here ships a fitted branch product, so the layer starts empty and offers **Open file…** and **Show synthetic example**. A link or the row's eye opens those two choices and never draws the example by itself. A local file stays in the tab. It is not uploaded or stored in a link, and choosing another plot closes it.

The example is three **synthetic teaching trees** with cylinder models and indexed meshes. Its dimensions and tree attributes are invented. The two surfaces differ on purpose: the mesh has tapered ends. The row, the scene legend and the inspection card label it. **File options → Download example** saves it.

## Position on the plot

The format has no machine-readable coordinate system, so the layer compares the file's numbers with the plot's. This is never a check of the alignment, and the row says so.

- Coordinates that fall on the plot, or within 1 km of it when the plot has a coordinate system, are read in that system. On a plot without a coordinate system the file must overlap it.
- Any other file is drawn in the middle of the plot. The row and the scene legend say that this is not its real position.
- **Change position** offers the other readings that leave the file near the plot, such as metres from the plot's corner.
- Heights are read as given or as elevations, whichever lands nearer to the plot's heights. On plots with heights above ground, elevations are lowered by one ground height, the one nearest the middle of the file. Slope is not removed. The lowest point can also be set on the ground.
- The synthetic example always stands on the ground in the middle of the plot.
- **Zoom to it** frames the layer. **Hide points** uncovers what stands under the crowns.

## Inspect a model

- Choose **Cylinders** for closed, constant-radius surfaces, **Axes** for their centrelines, or **Mesh** for the supplied indexed triangles. Each mode lists the trees that have that representation.
- Click geometry or choose a tree ID in the table. Amber marks the selected tree. Coral and a white box locate the selected cylinder or triangle. Picking a return or another layer closes the card.
- **Show only** keeps one tree in the scene. **Show other trees** restores the rest. Selecting another tree in the table switches to it.
- Use the inspection arrows or enter a one-based part number to step through the file order. A cylinder's parent link jumps to that cylinder. Mesh inspection reports original zero-based vertex indices. Changing between axes and cylinders retains the part. Switching to or from the mesh clears it because the file defines no face-to-cylinder correspondence.
- The row's table shows height and one more measurement. **All measurements…** opens the full table. Click column names to sort. Missing values sort last. Enter either or both endpoints and choose **Apply**. Multiple ranges use an inclusive intersection on unrounded values. A missing measurement fails a range on that field. Clear **Filter 3D view** to restrict just the table.

## Local JSON format

Choose **Open file…** with a UTF-8 JSON file up to 8 MiB. Use format `pgmaps-tree-structure-v1`, units `m` and a source label identifying the original survey and processing run. X points east, Y north and Z up in one Cartesian frame. Provide coordinates in metres, including elevation. The layer shifts the coordinates before GPU conversion and shows the file's own coordinates in the inspection card. It does no reprojection or point-cloud fitting.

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
- Limits across all trees are 12,000 cylinders, 100,000 indexed vertices and 100,000 triangle faces. Measurements must be finite numbers with absolute value at most 100,000,000. Keep the spatial extent local enough for single-precision graphics. An invalid file leaves the open one in place.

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
