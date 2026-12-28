"""Check the deployed canopy merge with synthetic overlapping tiles and uneven windows."""

from pathlib import Path
import runpy
import tempfile
import numpy as np
import rasterio
from rasterio.transform import from_origin
from shapely.geometry import box

mosaic = runpy.run_path(str(Path(__file__).resolve().parents[1] / "app/canopy_only.py"))[
    "mosaic_in_windows"
]


def main():
    if not __debug__:
        raise SystemExit("Enable assertions.")
    with tempfile.TemporaryDirectory() as d:
        root = Path(d)
        tiles = []
        out = root / "out"
        out.mkdir()
        for i in range(2):
            name = f"t{i}"
            tiles.append(dict(sheet=name, centre=(24 + i * 16, 24)))
            a = np.full((32, 32), [2, 5][i], dtype="float32")
            a[0, :] = np.nan
            a[1, 16 if not i else 0] = [7, 4][i]
            a[2, 20 if not i else 4] = [0, np.nan][i]
            with rasterio.open(
                root / (name + "_bem_chm.tif"),
                "w",
                driver="GTiff",
                height=32,
                width=32,
                count=2,
                dtype="float32",
                transform=from_origin(900000 + 16 * i, 900032, 1, 1),
                crs="EPSG:3153",
                nodata=np.nan,
            ) as f:
                f.write(np.full_like(a, 970.0), 1)
                f.write(a, 2)
        area = box(900000, 900000, 900048, 900032)
        outputs = []
        for order in [tiles, tiles[::-1]]:
            meta = mosaic(
                order, root, area, 0, out, {"compress": "LERC_DEFLATE", "max_z_error": 0.005}, block=13
            )
            assert meta["chm_filled"] == 31 * 48 and not (out / "bem.tif").exists()
            with rasterio.open(out / "chm.tif") as f:
                z = f.read(1)
                assert f.crs.to_epsg() == 3153 and np.isnan(z[0]).all()
                assert (
                    f.count == 1
                    and np.isnan(f.nodata)
                    and z[1, 16] == 7
                    and z[2, 20] == 0
                    and z[6, 0] == 2
                    and z[6, 17] == 5
                )
            outputs.append((out / "chm.tif").read_bytes())
        assert outputs[0] == outputs[1]
        print("Byte-identical mosaics in both tile orders. Correct zero, no-data and higher-canopy seam.")


if __name__ == "__main__":
    main()
