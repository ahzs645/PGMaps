use lidar_occlusion::*;

fn sweep(key: Key, sensor: Point) -> Vec<Return> {
    let mut records = vec![];
    for (i, (dx, dy)) in [
        (-14., 0.),
        (-5., 8.),
        (6., -9.),
        (13., 5.),
        (3., 6.),
        (-10., -3.),
    ]
    .into_iter()
    .enumerate()
    {
        for n in 1..=2 {
            let t = n as f64 / 2.0;
            records.push(Return {
                key: Key {
                    time: key.time + i as f64 * 0.001,
                    ..key
                },
                xyz: [sensor[0] + t * dx, sensor[1] + t * dy, sensor[2] - 40. * t],
                number: n,
                count: 2,
                ground: false,
            });
        }
    }
    records
}
const ORIGIN: Point = [512000., 5971000., 790.];
const KEY: Key = Key {
    source: 7,
    channel: 0,
    time: 1_000_000_000.,
};

fn check(p: Point, q: Point, tol: f64) {
    for i in 0..3 {
        assert!((p[i] - q[i]).abs() < tol, "{p:?} vs {q:?}");
    }
}

#[test]
fn reconstructs_distinct_scanners_without_mixing_or_sort_assumptions() {
    let mut data = sweep(KEY, ORIGIN);
    let sensor2 = [512010., 5971005., 805.];
    data.extend(sweep(Key { channel: 1, ..KEY }, sensor2));
    data.extend(sweep(Key { source: 8, ..KEY }, ORIGIN));
    data.reverse();
    let r = reconstruct(&data, 0.05).unwrap();
    assert_eq!((r.track.len(), r.beams.len()), (3, 18));
    for (fit, want) in r.track.iter().zip([ORIGIN, sensor2, ORIGIN]) {
        check(fit.origin, want, 1e-7);
        assert_eq!(fit.support, 6);
        assert!(fit.rms < 1e-7);
    }
}

#[test]
fn interpolates_single_return_only_near_supported_track() {
    let mut data = sweep(KEY, ORIGIN);
    data.extend(sweep(
        Key {
            time: KEY.time + 0.08,
            ..KEY
        },
        [512004., 5971000., 790.],
    ));
    for dt in [0.0425, 3.0] {
        data.push(Return {
            key: Key {
                time: KEY.time + dt,
                ..KEY
            },
            number: 1,
            count: 1,
            xyz: [512003., 5971000., 760.],
            ground: false,
        });
    }
    let r = reconstruct(&data, 0.06).unwrap();
    assert_eq!((r.groups, r.beams.len()), (14, 13));
    check(r.beams[6].origin, [512002., 5971000., 790.], 0.0001);
}

#[test]
fn incomplete_and_ambiguous_pulses_preserve_hits_without_casting_rays() {
    let mut data = sweep(KEY, ORIGIN);
    data.pop();
    data.push(data[0]);
    let grid = Grid::new([511980., 5970980., 740.], [40, 40, 50], 1.).unwrap();
    let (r, v) = analyze(&data, grid, 0.05).unwrap();
    assert_eq!((r.incomplete, r.beams.len()), (2, 4));
    for p in data {
        assert_eq!(v.cells[grid.locate(p.xyz).unwrap()], Class::Filled);
    }
}

fn echoes(dt: f64, points: &[Point]) -> Vec<Return> {
    points
        .iter()
        .enumerate()
        .map(|(i, p)| Return {
            key: Key {
                time: KEY.time + dt,
                ..KEY
            },
            xyz: std::array::from_fn(|j| ORIGIN[j] + p[j]),
            number: (i + 1) as u8,
            count: points.len() as u8,
            ground: false,
        })
        .collect()
}

#[test]
fn inconsistent_echoes_preserve_hits_without_contributing_to_fits_or_shadows() {
    let mut data = sweep(KEY, ORIGIN);
    // This near-horizontal pair cannot lie on a beam from the known track.
    data.extend(echoes(0.006, &[[-5., 0., -20.], [10., 0., -21.]]));
    // First and last form a perfect vertical line, but the middle echo is 14 m away.
    data.extend(echoes(
        0.007,
        &[[0., 0., -20.], [14., 0., -25.], [0., 0., -30.]],
    ));
    let grid = Grid::new([511980., 5970980., 740.], [50, 40, 50], 1.).unwrap();
    let (r, v) = analyze(&data, grid, 0.05).unwrap();
    assert_eq!((r.groups, r.beams.len(), r.track[0].support), (8, 6, 6));
    assert!(r.beams.iter().all(|b| b.key.time < KEY.time + 0.006));
    for p in data {
        assert_eq!(v.cells[grid.locate(p.xyz).unwrap()], Class::Filled);
    }
    for x in [512000., 512020.] {
        assert_eq!(
            v.cells[grid.locate([x, 5971000., 748.]).unwrap()],
            Class::Unobserved
        );
    }
}

#[test]
fn short_aligned_pairs_borrow_the_track_and_small_intermediate_offsets_are_tolerated() {
    let mut data = sweep(KEY, ORIGIN);
    data.extend(echoes(0.006, &[[0., 0., -20.], [0., 0., -20.5]]));
    data.extend(echoes(
        0.007,
        &[[2., 0., -20.], [2.65, 0.25, -25.], [3., 0., -30.]],
    ));
    let r = reconstruct(&data, 0.05).unwrap();
    assert_eq!((r.incomplete, r.beams.len(), r.track[0].support), (0, 8, 7));
    check(r.beams[6].origin, ORIGIN, 1e-7);
}

#[test]
fn rejects_insufficient_invalid_or_parallel_pulses() {
    let mut data = sweep(KEY, ORIGIN);
    assert!(reconstruct(&data[..6], 0.05).is_err());
    assert!(reconstruct(&data, f64::NAN).is_err());
    for r in &mut data {
        r.xyz[0] = 5.;
        r.xyz[1] = 9.;
    }
    assert!(reconstruct(&data, 0.05).is_err());
    data[0].key.time = f64::NAN;
    assert!(reconstruct(&data, 0.05).is_err());
    assert!(reconstruct(&[], 0.05).is_err());
}

#[test]
fn noisy_returns_and_an_outlier() {
    let mut data = sweep(KEY, ORIGIN);
    for (i, r) in data.iter_mut().enumerate() {
        r.xyz[0] += (i % 3) as f64 * 0.005;
    }
    data[0].xyz[0] += 6.0;
    let r = reconstruct(&data, 0.05).unwrap();
    check(r.track[0].origin, ORIGIN, 0.1);
    assert_eq!(r.track[0].support, 5);
    assert_eq!(r.beams.len(), 5);
}
