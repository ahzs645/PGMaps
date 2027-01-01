use lidar_occlusion::*;

#[test]
fn closest_handles_skew_parallel_degenerate_and_bounded() {
    let a = [0., 0., 0.];
    let b = [4., 0., 0.];
    assert_eq!(
        closest_segments(a, b, [1., -1., 2.], [1., 1., 2.]),
        Ok(([1., 0., 0.], [1., 0., 2.]))
    );
    assert_eq!(
        closest_segments(a, b, [5., 1., 0.], [8., 1., 0.]),
        Ok((b, [5., 1., 0.]))
    );
    assert_eq!(
        closest_segments(a, b, [5., -1., 0.], [5., 1., 0.]),
        Ok((b, [5., 0., 0.]))
    );
    assert_eq!(closest_segments(a, a, b, b), Ok((a, b)));
    assert_eq!(closest_segments(b, b, a, [8., 0., 0.]), Ok((b, b)));
    assert!(closest_segments([f64::NAN; 3], b, a, b).is_err());
}

fn trace(a: Point, b: Point) -> Vec<usize> {
    let grid = Grid::new([0.; 3], [3; 3], 1.).unwrap();
    let mut ids = vec![];
    grid.traverse(a, b, |i| ids.push(i));
    ids
}

#[test]
fn clip_both_outside_ties_and_faces() {
    assert_eq!(trace([-2.; 3], [5.; 3]), [0, 13, 26]);
    assert_eq!(trace([3.; 3], [0.; 3]), [26, 13, 0]);
    assert_eq!(trace([1., 1., 4.], [1., 1., 0.]), [22, 13, 4]);
    assert_eq!(trace([2., 0., 0.], [1., 0., 0.]), [1]);
    assert!(trace([3., 0., 0.], [3., 3., 0.]).is_empty());
    assert!(trace([-1., 1., 0.], [1., -1., 0.]).is_empty());
    assert!(trace([1.; 3], [1.; 3]).is_empty());
}

#[test]
fn compare_with_independent_cell_slab_intersections() {
    // Exhaustively intersect every cube, in both directions, on 1000 segments.
    let mut state = 51u32;
    let mut random = || {
        state = state.wrapping_mul(1664525).wrapping_add(1013904223);
        7.0 * (state as f64 / u32::MAX as f64) - 2.0
    };
    for _ in 0..1000 {
        let a: Point = std::array::from_fn(|_| random());
        let b: Point = std::array::from_fn(|_| random());
        let mut expected = vec![];
        for id in 0..27 {
            let mut lo = 0.0_f64;
            let mut hi = 1.0_f64;
            for (i, v) in [id % 3, (id / 3) % 3, id / 9].into_iter().enumerate() {
                let t = |x: f64| (x - a[i]) / (b[i] - a[i]);
                lo = lo.max(t(v as f64).min(t(v as f64 + 1.0)));
                hi = hi.min(t(v as f64).max(t(v as f64 + 1.0)));
            }
            if lo < hi {
                expected.push((lo, id));
            }
        }
        expected.sort_by(|a, b| a.0.total_cmp(&b.0));
        let mut want: Vec<_> = expected.iter().map(|x| x.1).collect();
        assert_eq!(trace(a, b), want);
        want.reverse();
        assert_eq!(trace(b, a), want);
    }
}

#[test]
fn evidence_order_and_ground_termination() {
    use Class::*;
    let mut v = Volume::new(Grid::new([0.; 3], [2, 1, 4], 1.).unwrap());
    let top = [0.5, 0.5, 8.0];
    v.trace(top, [0.5, 0.5, 2.5], false).unwrap();
    assert_eq!(
        v.cells,
        [Occluded, Unobserved, Occluded, Unobserved, Filled, Unobserved, Empty, Unobserved]
    );
    v.trace(top, [0.5, 0.5, 0.5], true).unwrap();
    v.trace(top, [0.5, 0.5, 2.5], false).unwrap();
    v.trace([1.5, 0.5, 6.0], [1.5, 0.5, 1.2], true).unwrap();
    assert_eq!(
        v.cells,
        [Filled, Unobserved, Empty, Filled, Filled, Empty, Empty, Empty]
    );
}
#[test]
fn grid_rejects_unbounded_or_invalid_allocations() {
    for dims in [[0, 1, 1], [256, 256, 257], [usize::MAX; 3]] {
        assert!(Grid::new([0.; 3], dims, 1.).is_err());
    }
    assert!(Grid::new([0.; 3], [1; 3], f64::NAN).is_err());
}

#[test]
fn nearly_parallel_intersection() {
    let (p, q) =
        closest_segments([0.; 3], [1000., 0., 0.], [0., -1e-6, 0.], [1000., 1e-6, 0.]).unwrap();
    assert!((p[0] - 500.).abs() < 1e-8);
    assert!((q[1] - p[1]).abs() < 1e-14);
}
