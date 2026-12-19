use pgmaps_forest::{inventory::*, products::Product, Stem};
#[test]
fn all_exported_coefficients_match_r() {
    let mut count = 0;
    for row in include_str!("../reference/oracle.csv").lines().skip(1) {
        let r: Vec<_> = row.split(',').collect();
        let measured = Stem::new(r[0], r[1], r[2], 29.3, 23.8, 0.99)
            .unwrap()
            .dib(r[3].parse().unwrap())
            .unwrap();
        assert!(
            (measured - r[4].parse::<f64>().unwrap()).abs() < 1e-8,
            "{row} vs {measured}"
        );
        count += 1;
    }
    assert_eq!(count, 4096);
}
#[test]
fn gross_and_products() {
    let s = Stem::new("KBEC", "BWBS", "AT", 43.7, 31.2, 1.)
        .unwrap()
        .profile(3, 10.)
        .unwrap();
    assert!((s.gross_m3 - 1.80240633962837).abs() < 1e-10);
    let p = Product {
        length_dm: 49,
        trim_dm: 1,
        min_top_cm: 10.,
        value_per_m3: 1.,
        cut_cost: 0.,
    };
    let a = s.optimize(&[p.clone()], &[]).unwrap();
    assert_eq!(a.len(), 5);
    let b = s.optimize(&[p], &[(60, 100)]).unwrap();
    assert!(b.len() < a.len());
    assert!(b.iter().all(|l| l.end_dm + 1 <= 60 || l.start_dm >= 100));
    assert!(s.whole_m3 > s.gross_m3 + s.stump_m3);
}
#[test]
fn reject_missing_and_bad_inputs() {
    assert!(Stem::new("KBEC", "SBSmk1", "S", 32., 23., 1.).is_err());
    assert!(Stem::new("KBEC", "SBS", "?", 32., 23., 1.).is_err());
    assert!(Stem::new("KBEC", "SBS", "SW", f64::NAN, 23., 1.).is_err());
    assert!(slope(&[(1., 0., 4.)]).is_err());
    assert!(per_ha(1., 1., 1., Some(0.)).is_err());
}
#[test]
fn plot_metrics() {
    assert_eq!(region("CWH"), Some('C'));
    assert_eq!(region("SBS"), Some('I'));
    assert_eq!(dbh_class(17.5, 5., 175.).unwrap(), 20.);
    assert_eq!(per_ha(25., 1., 1., None).unwrap(), 25.);
    assert_eq!(per_ha(4., 1., 1., Some(0.25)).unwrap(), 16.);
    assert_eq!(stem_xy(90., 5.).unwrap().0, 5.);
    assert!((slope(&[(1., 2., 3.), (2., 1., 3.)]).unwrap() - 2.).abs() < 1e-12);
}
#[test]
fn alignment_and_unassigned_returns() {
    let a = [1, 1, 1, 2, 0, 3, 3];
    let b = [7, 7, 0, -4, 7, 9, 8];
    let x = pgmaps_forest::agreement(&a, &b).unwrap();
    assert_eq!(x, vec![(1, 7, 2, 0.5), (2, 0, 0, 0.), (3, 8, 1, 0.5)]);
    assert!(pgmaps_forest::agreement(&a, &b[..3]).is_err());
}
#[test]
fn variable_product_plan_can_outperform_fixed_and_skip_decay() {
    let p = Stem::new("KBEC", "SBS", "PL", 27., 23., 1.)
        .unwrap()
        .profile(3, 10.)
        .unwrap();
    let offer = |length_dm| Product {
        length_dm,
        trim_dm: 1,
        min_top_cm: 10.,
        value_per_m3: 1.,
        cut_cost: 0.,
    };
    let total = |set: &[Product]| {
        p.optimize(set, &[])
            .unwrap()
            .iter()
            .map(|v| v.value)
            .sum::<f64>()
    };
    let best = total(&[offer(37), offer(49), offer(61)]);
    for k in [37, 49, 61] {
        assert!(best >= total(&[offer(k)]) - 1e-10)
    }
    assert!(p.optimize(&[offer(0)], &[]).is_err());
    assert!(p.optimize(&[offer(37)], &[(30, 20)]).is_err());
    assert!(p.optimize(&[offer(37)], &[(3, 230)]).unwrap().is_empty());
}
#[test]
fn diameter_distribution() {
    let bin = HeightBin {
        zone: "SBS".into(),
        lower_m: 18.,
        sum_dbh: 800.,
        counts: [0, 10, 20, 0, 0, 10],
    };
    let data = [bin];
    let a = estimate(&data, "SBS", 19.).unwrap();
    assert_eq!(a.mean_cm, 20.);
    assert_eq!(a.shares[5], 0.25);
    assert!(!a.pooled);
    assert!(estimate(&data, "other", 19.).unwrap().pooled);
    assert!(estimate(&data, "other", 55.).is_err());
}

#[test]
fn indexed_competition() {
    let tree = |x, y, size, species| Neighbour {
        x,
        y,
        size,
        species,
    };
    let trees = [
        tree(-3., -4., 20., "S"),
        tree(0., 0., 10., "PL"),
        tree(0., 1., 5., "PL"),
        tree(0., 1., 5., "S"),
    ];
    let x = hegyi(&trees, 5., 1., 0.).unwrap();
    let close =
        |a: [f64; 2], b: [f64; 2]| assert!(a.iter().zip(b).all(|(u, v)| (u - v).abs() < 1e-12));
    close(x[0], [0., 0.5 / 5.01]);
    close(x[1], [0.5 / 1.01, 2. / 5.01 + 0.5 / 1.01]);
    close(x[2], [2. / 1.01, 100.]);
    let y = hegyi(&trees, 5., 1., 0.5).unwrap();
    assert!((y[0][1] - x[0][1] / 15f64.sqrt()).abs() < 1e-12);
    assert!(hegyi(&trees, 0., 1., 0.).is_err());
    assert!(hegyi(&trees[2..], 1., 1., 1.).is_err());
}
