//! Optional GDAL 3 C API for local raster, vector and projection work.
//! Traditional GIS axis order, explicit input and output coordinate systems.
use crate::{survey::Point, Result};
use std::{
    ffi::{c_char, c_int, c_void, CStr, CString},
    path::Path,
    ptr::{null, null_mut},
    sync::Once,
};
type Handle = *mut c_void;
type Str = *const c_char;
extern "C" {
    fn GDALAllRegister();
    fn GDALOpenEx(
        p: Str,
        flags: u32,
        drivers: *const Str,
        opts: *const Str,
        siblings: *const Str,
    ) -> Handle;
    fn GDALClose(h: Handle) -> c_int;
    fn GDALGetRasterXSize(h: Handle) -> c_int;
    fn GDALGetRasterYSize(h: Handle) -> c_int;
    fn GDALGetGeoTransform(h: Handle, gt: *mut f64) -> c_int;
    fn GDALGetSpatialRef(h: Handle) -> Handle;
    fn GDALGetRasterBand(h: Handle, n: c_int) -> Handle;
    fn GDALGetRasterNoDataValue(h: Handle, ok: *mut c_int) -> f64;
    fn GDALRasterIO(
        h: Handle,
        mode: c_int,
        x: c_int,
        y: c_int,
        w: c_int,
        height: c_int,
        out: Handle,
        ow: c_int,
        oh: c_int,
        dtype: c_int,
        ps: c_int,
        ls: c_int,
    ) -> c_int;
    fn GDALDatasetGetLayer(h: Handle, n: c_int) -> Handle;
    fn OGR_L_GetSpatialRef(h: Handle) -> Handle;
    fn OGR_L_GetNextFeature(h: Handle) -> Handle;
    fn OGR_L_ResetReading(h: Handle);
    fn OGR_L_SetSpatialFilterRect(h: Handle, xmin: f64, ymin: f64, xmax: f64, ymax: f64);
    fn OGR_F_Destroy(h: Handle);
    fn OGR_F_GetGeometryRef(h: Handle) -> Handle;
    fn OGR_F_GetFieldIndex(h: Handle, name: Str) -> c_int;
    fn OGR_F_IsFieldSetAndNotNull(h: Handle, i: c_int) -> c_int;
    fn OGR_F_GetFieldAsString(h: Handle, i: c_int) -> Str;
    fn OGR_G_CreateGeometry(kind: c_int) -> Handle;
    fn OGR_G_DestroyGeometry(h: Handle);
    fn OGR_G_AddPoint_2D(h: Handle, x: f64, y: f64);
    fn OGR_G_Intersects(a: Handle, b: Handle) -> c_int;
    fn OSRNewSpatialReference(wkt: Str) -> Handle;
    fn OSRImportFromEPSG(h: Handle, epsg: c_int) -> c_int;
    fn OSRSetAxisMappingStrategy(h: Handle, v: c_int);
    fn OSRDestroySpatialReference(h: Handle);
    fn OSRClone(h: Handle) -> Handle;
    fn OCTNewCoordinateTransformation(a: Handle, b: Handle) -> Handle;
    fn OCTDestroyCoordinateTransformation(h: Handle);
    fn OCTTransform(h: Handle, n: c_int, x: *mut f64, y: *mut f64, z: *mut f64) -> c_int;
}
// Only owned pointers go into RAII wrappers. Layer, band, field and feature geometry
// pointers are borrowed and used only while their parent handles remain live.
macro_rules! owner {
    ($name:ident,$destroy:ident) => {
        struct $name(Handle);
        impl Drop for $name {
            fn drop(&mut self) {
                unsafe {
                    $destroy(self.0);
                }
            }
        }
    };
}
owner!(Dataset, GDALClose);
owner!(Crs, OSRDestroySpatialReference);
owner!(Transform, OCTDestroyCoordinateTransformation);
owner!(Geometry, OGR_G_DestroyGeometry);
owner!(Feature, OGR_F_Destroy);
fn valid(h: Handle) -> Result<Handle> {
    if h.is_null() {
        Err("missing GDAL handle, file or CRS")
    } else {
        Ok(h)
    }
}
fn open(path: &Path, flags: u32) -> Result<Dataset> {
    static INIT: Once = Once::new();
    INIT.call_once(|| unsafe { GDALAllRegister() });
    if !path.is_file() {
        return Err("expected local dataset");
    }
    let p = CString::new(path.to_str().ok_or("path must be UTF-8")?).map_err(|_| "invalid path")?;
    Ok(Dataset(valid(unsafe {
        GDALOpenEx(p.as_ptr(), flags, null(), null(), null())
    })?))
}
impl Crs {
    fn epsg(id: i32) -> Result<Self> {
        unsafe {
            let c = Self(valid(OSRNewSpatialReference(null()))?);
            if OSRImportFromEPSG(c.0, id) != 0 {
                return Err("unknown EPSG code");
            }
            OSRSetAxisMappingStrategy(c.0, 0);
            Ok(c)
        }
    }
    fn copy(raw: Handle) -> Result<Self> {
        unsafe {
            let c = Self(valid(OSRClone(valid(raw)?))?);
            OSRSetAxisMappingStrategy(c.0, 0);
            Ok(c)
        }
    }
}
impl Transform {
    fn new(a: &Crs, b: &Crs) -> Result<Self> {
        Ok(Self(valid(unsafe {
            OCTNewCoordinateTransformation(a.0, b.0)
        })?))
    }
    fn point(&self, (mut x, mut y): Point) -> Result<Point> {
        if !x.is_finite()
            || !y.is_finite()
            || unsafe { OCTTransform(self.0, 1, &mut x, &mut y, null_mut()) } == 0
            || !x.is_finite()
            || !y.is_finite()
        {
            Err("coordinate transformation failed")
        } else {
            Ok((x, y))
        }
    }
}
pub fn reproject(points: &[Point], from: i32, to: i32) -> Result<Vec<Point>> {
    let tr = Transform::new(&Crs::epsg(from)?, &Crs::epsg(to)?)?;
    points.iter().map(|&p| tr.point(p)).collect()
}
/// WGS84 UTM zone 1..60 in the northern hemisphere. NAD83 callers can use reproject.
pub fn utm(zone: u8, easting: f64, northing: f64, to: i32) -> Result<Point> {
    if !(1..=60).contains(&zone) {
        return Err("invalid UTM zone");
    }
    Ok(reproject(&[(easting, northing)], 32600 + i32::from(zone), to)?[0])
}
#[derive(Clone, Copy)]
pub enum Attribute {
    Bec,
    Tsa,
    Fiz,
    Tfl,
    Ownership,
}
impl Attribute {
    fn fields(self) -> &'static [&'static str] {
        match self {
            Self::Bec => &["ZONE", "SUBZONE", "VARIANT"],
            Self::Tsa => &["TSA_NUMBER", "TSA_NUMBER_DESCRIPTION", "WHEN_UPDATED"],
            Self::Fiz => &["FOREST_INVENTORY_ZONE"],
            Self::Tfl => &["FOREST_FILE_ID", "LICENCEE"],
            Self::Ownership => &["OWN", "SCHEDULE", "OWNERSHIP_DESCRIPTION"],
        }
    }
}
pub type Matches = Vec<Vec<Option<String>>>;
/// One list per input point in input order, with one row per distinct match.
/// Date fields are expected in ISO or GDAL year-first order.
pub fn spatial(
    path: &Path,
    layer: i32,
    epsg: i32,
    points: &[Point],
    attr: Attribute,
) -> Result<Vec<Matches>> {
    let data = open(path, 4)?;
    // SAFETY: the dataset lives through the loop. Each feature is dropped before fetching the next.
    unsafe {
        let l = valid(GDALDatasetGetLayer(data.0, layer))?;
        let tr = Transform::new(&Crs::epsg(epsg)?, &Crs::copy(OGR_L_GetSpatialRef(l))?)?;
        let fields: Vec<_> = attr
            .fields()
            .iter()
            .map(|s| CString::new(*s).unwrap())
            .collect();
        let mut result = vec![];
        for &point in points {
            let (x, y) = tr.point(point)?;
            let p = Geometry(valid(OGR_G_CreateGeometry(1))?);
            OGR_G_AddPoint_2D(p.0, x, y);
            OGR_L_SetSpatialFilterRect(l, x, y, x, y);
            OGR_L_ResetReading(l);
            let mut found = vec![];
            loop {
                let h = OGR_L_GetNextFeature(l);
                if h.is_null() {
                    break;
                }
                let f = Feature(h);
                let g = OGR_F_GetGeometryRef(f.0);
                if g.is_null() || OGR_G_Intersects(g, p.0) == 0 {
                    continue;
                }
                let mut row = vec![];
                for name in &fields {
                    let i = OGR_F_GetFieldIndex(f.0, name.as_ptr());
                    if i < 0 {
                        return Err("missing spatial attribute");
                    }
                    if OGR_F_IsFieldSetAndNotNull(f.0, i) == 0 {
                        row.push(None)
                    } else {
                        let s = OGR_F_GetFieldAsString(f.0, i);
                        if s.is_null() {
                            return Err("invalid attribute");
                        }
                        row.push(Some(CStr::from_ptr(s).to_string_lossy().into_owned()))
                    }
                }
                if !found.contains(&row) {
                    found.push(row)
                }
            }
            if matches!(attr, Attribute::Tsa) {
                let last = found.iter().map(|r| &r[2]).max().cloned();
                found.retain(|r| Some(&r[2]) == last.as_ref());
                for r in &mut found {
                    r.pop();
                }
            }
            result.push(found)
        }
        Ok(result)
    }
}
pub const SPECIES: [&str; 22] = [
    "At", "Ba", "Bg", "Bl", "Cw", "Dr", "Ep", "Fd", "Hm", "Hw", "Lt", "Lw", "Pa", "Pl", "Pw", "Py",
    "Sb", "Se", "Ss", "Sw", "Sx", "Yc",
];
struct Raster {
    _owner: Dataset,
    crs: Crs,
    band: Handle,
    w: i32,
    h: i32,
    gt: [f64; 6],
    nodata: Option<f64>,
}
impl Raster {
    fn load(root: &Path, sp: &str) -> Result<Self> {
        let code = SPECIES
            .iter()
            .find(|t| t.eq_ignore_ascii_case(sp))
            .ok_or("unsupported site species")?;
        let d = open(&root.join(format!("Site_Prod_{code}.tif")), 2)?;
        unsafe {
            let (w, h) = (GDALGetRasterXSize(d.0), GDALGetRasterYSize(d.0));
            let crs = Crs::copy(GDALGetSpatialRef(d.0))?;
            let mut gt = [0.; 6];
            if GDALGetGeoTransform(d.0, gt.as_mut_ptr()) != 0
                || gt[2] != 0.
                || gt[4] != 0.
                || gt[1] <= 0.
                || gt[5] >= 0.
            {
                return Err("expected a north-up raster");
            }
            let band = valid(GDALGetRasterBand(d.0, 1))?;
            let mut ok = 0;
            let nodata = GDALGetRasterNoDataValue(band, &mut ok);
            Ok(Self {
                _owner: d,
                crs,
                band,
                w,
                h,
                gt,
                nodata: (ok != 0).then_some(nodata),
            })
        }
    }
    fn grid(&self, p: Point) -> Point {
        (
            (p.0 - self.gt[0]) / self.gt[1],
            (p.1 - self.gt[3]) / self.gt[5],
        )
    }
    fn read(&self, (x, y): Point) -> Result<Option<f64>> {
        if x < 0. || y < 0. || x >= self.w as f64 || y >= self.h as f64 {
            return Ok(None);
        }
        let mut v = 0f64;
        // SAFETY: one pixel, one f64 buffer, GDAL GDT_Float64 (7), read only.
        if unsafe {
            GDALRasterIO(
                self.band,
                0,
                x as i32,
                y as i32,
                1,
                1,
                (&mut v as *mut f64).cast(),
                1,
                1,
                7,
                0,
                0,
            )
        } != 0
        {
            return Err("raster read failed");
        }
        Ok((v.is_finite() && Some(v) != self.nodata).then_some(v))
    }
}
pub enum Coverage<'a> {
    Points(&'a [Point]),
    Line(&'a [Point]),
    Polygon(&'a [Point]),
}
#[derive(Debug)]
pub struct Site {
    pub albers: Point,
    pub values: Vec<Option<f64>>,
}
fn in_ring(p: Point, v: &[Point]) -> bool {
    let mut hit = false;
    for (&a, &b) in v.iter().zip(v.iter().cycle().skip(1)) {
        if (a.1 > p.1) != (b.1 > p.1) && p.0 < (b.0 - a.0) * (p.1 - a.1) / (b.1 - a.1) + a.0 {
            hit = !hit
        }
    }
    hit
}
fn touches(p: Point, v: &[Point]) -> bool {
    v.windows(2).any(|w| {
        let (mut lo, mut hi) = (0f64, 1f64);
        for (a, b, x) in [(w[0].0, w[1].0, p.0), (w[0].1, w[1].1, p.1)] {
            if a == b {
                if (a - x).abs() > 0.5 {
                    return false;
                }
            } else {
                let u = (x - 0.5 - a) / (b - a);
                let v = (x + 0.5 - a) / (b - a);
                lo = lo.max(u.min(v));
                hi = hi.min(u.max(v));
            }
        }
        lo <= hi
    })
}
/// Sample local Site_Prod_*.tif in requested species order. An empty list requests all 22.
/// Polygon centre and line-touch sampling use the first raster as the reference grid.
pub fn si_in_bc(root: &Path, species: &[&str], epsg: i32, cover: Coverage) -> Result<Vec<Site>> {
    let names = if species.is_empty() {
        &SPECIES[..]
    } else {
        species
    };
    let rasters = names
        .iter()
        .map(|s| Raster::load(root, s))
        .collect::<Result<Vec<_>>>()?;
    let first = &rasters[0];
    let from = Crs::epsg(epsg)?;
    let to = Transform::new(&from, &first.crs)?;
    let v = match cover {
        Coverage::Points(p) => p,
        Coverage::Line(p) if p.len() >= 2 => p,
        Coverage::Polygon(p) if p.len() >= 3 => p,
        _ => return Err("invalid coverage"),
    };
    let mut samples = v.iter().map(|&p| to.point(p)).collect::<Result<Vec<_>>>()?;
    if !matches!(cover, Coverage::Points(_)) {
        let cells: Vec<_> = samples.drain(..).map(|p| first.grid(p)).collect();
        let (mut left, mut right, mut top, mut bottom) = (first.w, 0, first.h, 0);
        for &(x, y) in &cells {
            left = left.min((x.floor() - 1.) as i32);
            right = right.max(x.ceil() as i32);
            top = top.min((y.floor() - 1.) as i32);
            bottom = bottom.max(y.ceil() as i32)
        }
        for j in top.max(0)..=bottom.min(first.h - 1) {
            for i in left.max(0)..=right.min(first.w - 1) {
                let c = (i as f64 + 0.5, j as f64 + 0.5);
                if match cover {
                    Coverage::Polygon(_) => in_ring(c, &cells),
                    _ => touches(c, &cells),
                } {
                    samples.push((
                        first.gt[0] + first.gt[1] * c.0,
                        first.gt[3] + first.gt[5] * c.1,
                    ))
                }
            }
        }
    }
    let bc = Transform::new(&first.crs, &Crs::epsg(3005)?)?;
    let maps = rasters
        .iter()
        .map(|r| Transform::new(&first.crs, &r.crs))
        .collect::<Result<Vec<_>>>()?;
    samples
        .into_iter()
        .map(|p| {
            let values = rasters
                .iter()
                .zip(&maps)
                .map(|(r, t)| r.read(r.grid(t.point(p)?)))
                .collect::<Result<Vec<_>>>()?;
            Ok(Site {
                albers: bc.point(p)?,
                values,
            })
        })
        .collect()
}
