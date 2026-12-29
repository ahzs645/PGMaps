use pgmaps_forest::{survey::*, tables::*};

#[test]
fn seasons_and_history() {
    let frac = |year, month, day| grow_season(year, month, day, (5, 1), (8, 31));
    assert!(frac(2023, 2, 29).is_err());
    assert_eq!(frac(2024, 2, 29), Ok(2023.));
    assert_eq!(frac(2024, 9, 1), Ok(2024.));
    assert_eq!(frac(2024, 7, 1), Ok(2023.5));
    assert!(!check_ld(&[(5, false), (3, true)]).unwrap());
    assert!(check_ld(&[(5, true), (5, false)]).is_err());
    let obs = [(3, true), (1, false)];
    assert_eq!(
        missing(&obs, &[0, 1, 2, 3, 4], false).unwrap(),
        [(2, Gap::Middle), (4, Gap::Tail)]
    );
    assert_eq!(
        missing(&obs, &[0, 1, 2, 3, 4], true).unwrap(),
        [(2, Gap::Middle)]
    );
    let c = sizes(
        &[
            (2., Some(10.)),
            (1., Some(15.)),
            (3., Some(16.)),
            (5., None),
        ],
        true,
        Tolerance::Both,
        1.,
        0.1,
        Some(4.),
    )
    .unwrap();
    assert_eq!(
        c.into_iter().map(|x| x.status).collect::<Vec<_>>(),
        [Check::First, Check::Tolerance, Check::Rate, Check::Missing]
    );
}
#[test]
fn grouped_regression_and_join() {
    let x: Vec<_> = (0..4)
        .flat_map(|i| {
            ["S", "P"].map(|k| {
                (
                    k,
                    vec![1., i as f64],
                    2. * i as f64 + if k == "S" { 1. } else { 5. },
                )
            })
        })
        .collect();
    let a = lm_group(&x).unwrap();
    assert!(a["S"].rss < 1e-18 && (a["P"].coefficients[0] - 5.).abs() < 1e-10);
    assert!(lm_group(&x[..2]).is_err());
    let row = |k: &str, v: Option<&str>| {
        Row::from([
            ("key".into(), Some(k.into())),
            ("size".into(), v.map(String::from)),
        ])
    };
    let l = [row("a", Some("old")), row("b", None)];
    let r = [row("a", None), row("c", None)];
    for (mode, n) in [
        (Join::Inner, 1),
        (Join::Left, 2),
        (Join::Right, 2),
        (Join::Outer, 3),
    ] {
        let x = merge_update(&l, &r, &["key"], mode, true).unwrap();
        assert_eq!(x.len(), n);
        assert!(x.iter().all(|r| r["size"].is_none()));
    }
    assert_eq!(append_text("y", Some("x")), "x\n\ny");
}
#[test]
fn field_and_boundary() {
    let b = Boundary {
        bearing: 90.,
        distance: 6.,
    };
    let t = [(11, 0., 2.), (12, 0., 4.), (13, 0., 7.), (14, 90., 11.)];
    let (pins, v) = field_flags(b, 10., &t).unwrap();
    assert!((pins.bearings[0].unwrap() - 53.130102).abs() < 1e-6);
    assert_eq!(v, [Flag::Ordinary, Flag::Walk, Flag::Outside, Flag::Error]);
    assert_eq!(
        boundary_flags(&[b], 10., &[(0., 2.5), (0., 0.)], Correction::Mirage).unwrap(),
        [Flag::Walk, Flag::Ordinary]
    );
    let pic = plot_svg(
        &stem_map(&t).unwrap(),
        Shape::Circle(10.),
        &[b],
        Correction::WalkThrough,
        true,
    )
    .unwrap();
    assert!(pic.contains("53.1°") && pic.contains("Tree 12 copy 0 Walk"));
    assert!(stem_map(&[t[0], t[0]]).is_err());
    let v = Shape::Rectangle(20., 10.).outline().unwrap();
    assert!((area_proportion(0., 5., 2., &v).unwrap() - 0.5).abs() < 1e-5);
    assert_eq!(circular_area_proportion(0., 14., 2., 10.), Ok(0.));
    assert!((circular_area_proportion(90., 0., 2., 10.).unwrap() - 1.).abs() < 1e-9);
}
#[test]
fn tilings() {
    let t = [(11, 0., 0.)];
    let x = extend(&t, Shape::Rectangle(10., 10.), 0.09, false, None).unwrap();
    assert_eq!(x.len(), 9);
    let v = extend(&t, Shape::Circle(10.), 0.13, true, Some(3)).unwrap();
    assert_eq!(v.len(), 7);
    let sim = || random_stems(&[(1, 15.), (2, 25.), (3, 10.)], 2, 100., 400., 7).unwrap();
    assert_eq!(sim().len(), 12);
    assert_eq!(sim(), sim());
    assert!(sim()
        .iter()
        .all(|t| t.xy.0.abs() <= 10. && t.xy.1.abs() <= 10.));
}

#[test]
fn field_reference() {
    use pgmaps_forest::inventory::*;
    let near = |s: &str, n: f64| {
        assert!(
            (s.parse::<f64>().unwrap() - n).abs() <= 1e-9 * n.abs().max(1.),
            "{s} and {n}"
        )
    };
    for row in include_str!("../reference/survey.csv").lines().skip(1) {
        let t: Vec<_> = row.split(',').collect();
        let n = |i: usize| t[i].parse::<f64>().unwrap();
        let p = Boundary {
            bearing: n(0),
            distance: n(1),
        }
        .pins(11.28)
        .unwrap();
        near(t[2], p.normal);
        for (i, v) in p.bearings.iter().enumerate() {
            if let Some(a) = v {
                near(t[i + 3], *a)
            } else {
                assert!(t[i + 3].is_empty())
            }
        }
        near(t[9], dbh_class(n(7), 5., 67.).unwrap());
        near(
            t[10],
            annual_growth(n(7), 1., 4., Some(0.2)).unwrap().unwrap(),
        );
        near(
            t[11],
            per_ha(
                12.,
                2.,
                1.,
                (t[8] == "V").then_some(std::f64::consts::PI * n(7).powi(2) / 40000.),
            )
            .unwrap(),
        );
    }
}
