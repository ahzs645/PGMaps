"""Package separate, versioned raster-crown comparisons for the inventory viewer."""

import gzip
import hashlib
import json

import numpy as np
import rasterio
from rasterio.features import shapes
from pyproj import Transformer
from shapely.geometry import shape, mapping, Point
from shapely.ops import transform

from faib_sources import sha


class CrownExport:
    def __init__(self, data, native, sheet, vri):
        self.version = dict(
            native_height=sha(native / "height-1m.tif"),
            native_dtm=sha(native / "dtm-1m.tif"),
            albers=sha(sheet / "bem_chm.tif"),
            tops=sha(sheet / "treetops.shp"),
            heights=sha(sheet / "treetops.dbf"),
        )
        self.data = data
        self.stands = [
            (shape(f["geometry"]), f["properties"]["inventory"])
            for f in json.loads(vri.read_bytes())["stands"]["features"]
        ]
        self.features = []
        with rasterio.open(native / "dtm-1m.tif") as ds:
            self.dem = ds.read(1, masked=True).filled(np.nan)
            self.tr = ds.transform
        self.gy, self.gx = np.gradient(self.dem)

    def add(self, key, method, grid, tr, epsg, tops, inside, a, b):
        coords = Transformer.from_crs(epsg, 4326, always_xy=True)
        proj = Transformer.from_crs(epsg, 3157, always_xy=True)
        geo = Transformer.from_crs(3157, 4326, always_xy=True)
        chosen = inside(tops) & (tops[:, 2] >= 5)
        labels = np.flatnonzero(chosen) + 1
        retained = np.isin(grid, labels)
        for geom, n in shapes(grid.astype("i4"), mask=retained, transform=tr):
            n = int(n)
            poly = shape(geom)
            x, y, h = tops[n - 1]
            lon, lat = geo.transform(x, y)
            inv = next((v for g, v in self.stands if g.covers(Point(lon, lat))), {})
            l, low, r, high = transform(proj.transform, poly).bounds
            i, j = rasterio.transform.rowcol(self.tr, x, y)
            ground = self.dem[i, j]
            dx, dy = self.gx[i, j], self.gy[i, j]

            def finite(z, digits=2):
                return round(float(z), digits) if np.isfinite(z) else None

            local = f"{method}:{key}:{n}"
            prop = dict(
                local_id=local,
                method=method,
                chunk=key,
                label=n,
                lon=lon,
                lat=lat,
                height_m=float(h),
                crown_area_m2=poly.area,
                crown_diameter_m=round(2 * np.sqrt(poly.area / np.pi), 3),
                ground_m=finite(ground),
                slope_deg=finite(np.degrees(np.arctan(np.hypot(dx, dy)))),
                aspect_deg=finite(np.degrees(np.arctan2(-dx, dy)) % 360, 1),
                boundary=bool(l < a or low < b or r > a + 50 or high > b + 50),
                p95_m=None,
                point_count=None,
                breast_height_returns=None,
                stem_band_returns=None,
                texture_entropy=None,
                detection_window_radius_m=None,
                sample_key=None,
                vri_id=inv.get("FEATURE_ID"),
                vri_species=inv.get("SPECIES_CD_1"),
                vri_species_pct=inv.get("SPECIES_PCT_1"),
                vri_net_m3_ha=inv.get("LIVE_STAND_VOLUME_125"),
                vri_basal_area_m2_ha=inv.get("BASAL_AREA"),
                geometry_method="PGMaps watershed ≥2 m · "
                + (
                    "regional FAIB-style peaks"
                    if epsg == 3153
                    else "local canopy surface"
                ),
            )
            if ground is None or prop["ground_m"] is None or prop["aspect_deg"] is None:
                raise ValueError("Incomplete terrain attributes")
            self.features.append(
                dict(
                    type="Feature",
                    geometry=mapping(transform(coords.transform, poly)),
                    properties=prop,
                )
            )

    def save(self, path):
        payload = json.dumps(
            self.features, separators=(",", ":"), allow_nan=False
        ).encode()
        revision = hashlib.sha256(payload).hexdigest()[:16]
        for feature in self.features:
            p = feature["properties"]
            p["id"] = f"{self.data['run_id']}:{revision}:{p['local_id']}"
        meta = dict(
            run_id=self.data["run_id"],
            source_sha256=self.data["source_sha256"],
            revision=revision,
            grids=self.version,
            features=self.features,
        )
        path.write_bytes(
            gzip.compress(
                json.dumps(meta, separators=(",", ":"), allow_nan=False).encode(),
                mtime=0,
            )
        )
