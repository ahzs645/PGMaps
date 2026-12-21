#![cfg(feature = "gdal")]
use pgmaps_forest::gis::*;
use std::path::Path;
#[test]
fn axes_and_attributes() {
    let p = utm(10, 500000., 0., 4326).unwrap();
    assert!((p.0 + 123.).abs() < 1e-7 && p.1.abs() < 1e-7);
    let xy = reproject(&[(-123., 54.), (-126., 56.)], 4326, 3005).unwrap();
    for (kind, expected) in [
        (Attribute::Tsa, "2023"),
        (Attribute::Bec, "SBS"),
        (Attribute::Fiz, "G"),
        (Attribute::Tfl, "X"),
        (Attribute::Ownership, "C"),
    ] {
        let a = spatial(Path::new("reference/test.geojson"), 0, 3005, &xy, kind).unwrap();
        assert_eq!(a[0].len(), 1);
        assert_eq!(a[0][0][0].as_deref(), Some(expected));
        assert!(a[1].is_empty());
    }
}
#[test]
fn cells() {
    let run = |q| si_in_bc(Path::new("reference"), &["Sw"], 3005, q).unwrap();
    let p = run(Coverage::Points(&[
        (1123910., 1148890.),
        (1123810., 1148890.),
    ]));
    assert_eq!(p[0].values, [Some(23.)]);
    assert_eq!(p[1].values, [None]);
    assert_eq!(
        run(Coverage::Polygon(&[
            (1123900., 1148900.),
            (1123940., 1148900.),
            (1123940., 1148860.),
            (1123900., 1148860.)
        ]))
        .len(),
        4
    );
    assert_eq!(
        run(Coverage::Line(&[
            (1123901., 1148890.),
            (1123951., 1148890.)
        ]))
        .len(),
        3
    );
}
#[test]
fn nodata_and_species_order() {
    let a = si_in_bc(
        Path::new("reference"),
        &["PL", "sw"],
        3005,
        Coverage::Points(&[(1123910., 1148890.)]),
    )
    .unwrap();
    assert_eq!(a[0].values, [None, Some(23.)]);
    assert!(si_in_bc(
        Path::new("reference"),
        &["unsupported"],
        3005,
        Coverage::Points(&[(1123910., 1148890.)])
    )
    .is_err());
}
