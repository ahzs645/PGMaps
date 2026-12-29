use pgmaps_forest::{forestry::*, Stem};
fn near(x: f64, y: f64) {
    assert!((x - y).abs() < 1e-9, "{x} vs {y}")
}
fn num(x: &str) -> f64 {
    x.parse().unwrap()
}
#[test]
fn biomass_all() {
    for row in include_str!("../reference/mass.csv").lines().skip(1) {
        let v: Vec<_> = row.split(',').collect();
        let m = biomass(
            v[0],
            27.6,
            (v[1].len() == 1).then_some(21.3),
            if v[1].starts_with('L') {
                Source::Lambert2005
            } else {
                Source::Ung2008
            },
        )
        .unwrap()
        .unwrap();
        near(m.kg(), num(v[2]));
    }
    assert_eq!(species_name("BCPSP", "", "PL").unwrap(), "lodgepole pine");
    assert!(biomass("unknown", 12., None, Source::Ung2008)
        .unwrap()
        .is_none());
    assert!(species_name("bogus", "", "PL").is_err());
}
#[test]
fn all_indices() {
    for row in include_str!("../reference/sites.csv").lines().skip(1) {
        let t: Vec<_> = row.split(',').collect();
        let a = site_index(t[0], t[2], "ds", &[(t[1], 24.5)]).unwrap();
        if t[3].is_empty() {
            assert!(a.is_none(), "{row} {a:?}")
        } else {
            near(a.expect(row), num(t[3]))
        }
    }
    near(
        site_index("At", "SBS", "", &[("Sw", 30.), ("Pl", 40.)])
            .unwrap()
            .unwrap(),
        -4.768112309 + 1.253446979 * 30.,
    );
}
#[test]
fn reconstruction() {
    for row in include_str!("../reference/breaks.csv").lines().skip(1) {
        let v: Vec<_> = row.split(',').collect();
        for i in 0..2 {
            near(
                broken_height(
                    "KBEC",
                    "SBS",
                    v[3],
                    num(v[0]),
                    num(v[1]),
                    num(v[2]),
                    1.,
                    i == 1,
                )
                .unwrap()
                .unwrap(),
                num(v[i + 4]),
            );
        }
    }
    assert!(broken_height("KBEC", "SBS", "S", 20., 18., 21., 1., false)
        .unwrap()
        .is_none());
    assert!(projected_height(Some(-1.)).is_err());
}
#[test]
fn profiles() {
    let cases = [
        ("S", 30., 21., Break::Height(14.)),
        ("PL", 31., 20., Break::Diameter(12.)),
        ("B", 25., 22., Break::Height(11.3)),
    ];
    for ((sp, d, h, b), row) in cases
        .into_iter()
        .zip(include_str!("../reference/logs.csv").lines().skip(1))
    {
        let v: Vec<_> = row.split(',').collect();
        let t = Stem::new("KBEC", "SBS", sp, d, h, 1.).unwrap();
        let a = t.account(0.3, 1.3, 10., Some(b), &[4.9; 5], 3.).unwrap();
        for (k, x) in [
            (2, a.stump),
            (5, a.top_m.unwrap()),
            (7, a.whole),
            (8, a.below_top),
            (9, a.above_top),
            (10, a.below_break),
            (11, a.above_break),
            (30, a.top_log.unwrap() as f64),
            (31, a.break_log.unwrap() as f64),
        ] {
            near(x, num(v[k]))
        }
        for (i, s) in a.logs.iter().enumerate() {
            for (k, x) in [(12, s.gross), (18, s.merchantable), (24, s.dib)] {
                near(x, v[k + i].parse().unwrap_or(0.))
            }
        }
        assert_eq!(a.psp_reported, v[32].parse::<f64>().ok());
        if sp == "S" {
            let (s, w, m) = t.tree_volumes(0.3, 1.3, 10., Some(14.)).unwrap();
            near(m, a.below_break);
            near(w, s + m)
        }
    }
}

#[test]
fn coefficient_input_and_reporting() {
    use pgmaps_forest::taper_coefficients;
    let a = taper_coefficients("KBEC", "SBS", "S").unwrap();
    let s = Stem::with_coefficients("KBEC", a, 30., 21., 1.).unwrap();
    assert_eq!(
        s.dib(5.).unwrap(),
        Stem::new("KBEC", "SBS", "S", 30., 21., 1.)
            .unwrap()
            .dib(5.)
            .unwrap()
    );
    let v = s
        .account(0.3, 1.3, 10., None, &[4.9, 4.9, 4.9, 4.9, 2.], 3.)
        .unwrap();
    near(v.psp_reported.unwrap(), v.below_top);
    assert!(Stem::with_coefficients("other", a, 30., 21., 1.).is_err());
    assert_eq!(pgmaps_forest::inventory::dbh_class(20., 5., 22.), Ok(20.));
}

#[test]
fn mixed_priority() {
    let mut bad = vec![];
    for row in include_str!("../reference/multi.csv").lines().skip(1) {
        let t: Vec<_> = row.split(',').collect();
        let values: Vec<_> = t[1]
            .split(';')
            .map(|q| {
                let (k, v) = q.split_once('=').unwrap();
                (k, num(v))
            })
            .collect();
        let a = site_index(t[0], t[2], t[3], &values).unwrap();
        if !match (a, t[4].parse::<f64>().ok()) {
            (Some(x), Some(y)) => (x - y).abs() < 1e-9,
            (None, None) => true,
            _ => false,
        } {
            bad.push((row, a));
        }
    }
    assert!(bad.is_empty(), "{bad:?}");
}
#[test]
fn all_species() {
    for row in include_str!("../src/species.csv").lines() {
        let t: Vec<_> = row.split(',').collect();
        assert_eq!(species_name(t[0], t[1], t[2]).unwrap(), t[3]);
    }
}
