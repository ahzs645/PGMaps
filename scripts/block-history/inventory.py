"""Rasterize a whole archived rank 1 file geodatabase once, on the BC Albers grid.
Run with the Python interpreter that provides GDAL. No network or current VRI is used.
"""

import gzip
import sys
import numpy as np
from osgeo import gdal, ogr

from sources import SOURCES

gdal.UseExceptions()
ogr.UseExceptions()
gdal.SetCacheMax(1200 * 1024 * 1024)
year = int(sys.argv[1])
assert year in {y for y, _, _ in SOURCES}
dataset = ogr.Open(sys.argv[2])
layer = next(l for l in dataset if "VEG_COMP_LYR_R1_POLY" in l.GetName().upper())
assert layer.GetSpatialRef().GetAuthorityCode(None) == "3005"
name = layer.GetName()
print(name, layer.GetFeatureCount(), flush=True)
bounds = ogr.CreateGeometryFromWkt(
    "POLYGON((825000 875000,1400000 875000,1400000 1375000,825000 1375000,825000 875000))"
)
# Pack the inventory indicators into one byte. Neither reference year nor a modern
# inventory is used to project a later polygon backwards. Exclude a later harvest.
stamp = "CAST(substr(PROJECTED_DATE, 1, 4) AS integer)"
cut = "CAST(substr(HARVEST_DATE, 1, 4) AS integer)"
forest = "FOR_MGMT_LAND_BASE_IND = 'Y'"
treed = "BCLCS_LEVEL_2 = 'T'"
age = f"(PROJ_AGE_1 + {year} - {stamp})"
edge = "CASE WHEN SPECIES_CD_1 IS NULL OR length(trim(SPECIES_CD_1)) = 0 OR instr('BCFHJLSTY',substr(SPECIES_CD_1,1,1))>0 THEN 80 ELSE 60 END"
geometry = layer.GetGeometryColumn() or "geometry"
eligible = f"""FROM "{name}" WHERE ({stamp} IS NULL OR {stamp} BETWEEN 1900 AND {year})
  AND ({cut} IS NULL OR {cut} <= {year})"""
sql = f"""SELECT {geometry},
  1
  + CASE WHEN {forest} AND {treed} THEN 2 ELSE 0 END
  + CASE WHEN {age} >= 0 THEN 4 ELSE 0 END
  + CASE WHEN {age} > 120 THEN 8 ELSE 0 END
  + CASE WHEN {age} > 140 THEN 16 ELSE 0 END
  + CASE WHEN (({forest} OR {treed}) AND {age} BETWEEN 0 AND ({edge}))
            OR ({forest} AND ({age} IS NULL OR {age} < 0)) THEN 32 ELSE 0 END
  + CASE WHEN {cut} BETWEEN {year-20} AND {year} THEN 64 ELSE 0 END
  AS flags {eligible}"""


def burn(query):
    view = dataset.ExecuteSQL(query, bounds, "SQLITE")
    print("First record", view.GetNextFeature().GetField("flags"), flush=True)
    view.ResetReading()
    out = gdal.GetDriverByName("MEM").Create("", 23000, 20000, 1, gdal.GDT_Byte)
    out.SetGeoTransform((825000, 25, 0, 1375000, 0, -25))
    out.SetProjection(layer.GetSpatialRef().ExportToWkt())
    err = gdal.RasterizeLayer(
        out,
        [1],
        view,
        options=["ATTRIBUTE=flags", "CHUNKYSIZE=20000"],
        callback=gdal.TermProgress_nocb,
    )
    assert err == 0
    dataset.ReleaseResultSet(view)
    return out.ReadAsArray()


data = burn(sql)
print(
    "pixels", np.count_nonzero(data), "codes", np.unique(data[::100, ::100]), flush=True
)
assert np.count_nonzero(data) > 150000000 and np.any(data & 64)
np.save(f"vri{year}.npy", data)

del data
# Use the same eligible polygons and burn order, including zeroes. A surviving
# older stand or an insect report alone is evidence, not a new young patch.
code = "EARLIEST_NONLOGGING_DIST_TYPE"
event = "CAST(substr(EARLIEST_NONLOGGING_DIST_DATE,1,4) AS integer)"
supported = f"({forest} OR {treed}) AND {age} BETWEEN 0 AND {year} - {event}"
events = burn(f"""SELECT {geometry}, CASE
  WHEN {code} IS NULL OR length({code}) = 0 OR {event} IS NULL
    OR {event} NOT BETWEEN {year-20} AND {year} THEN 0
  WHEN {code} IN ('B','BW') THEN CASE WHEN {supported} THEN 1 ELSE 3 END
  WHEN {code} IN ('N','NB','NW','NF','NWT') AND {supported} THEN 2
  ELSE 4 END AS flags {eligible}""")
assert np.any(events == 1) and np.any(events == 4)
with gzip.open(f"events{year}.bin.gz", "wb") as stream:
    stream.write(events)
