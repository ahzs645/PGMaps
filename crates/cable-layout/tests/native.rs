//! The native one-call interface answers exactly as the stepped interface the browser drives.
#![cfg(not(target_arch = "wasm32"))]
mod common;

use cable_layout::native::{call, OP_ANALYZE, OP_COVER, OP_SEARCH};
use cable_layout::native::{cl_native_call, cl_native_free};
use cable_layout::{cl_begin, cl_cover, cl_finish, cl_result_len, cl_result_ptr, cl_step};
use std::sync::{Mutex, MutexGuard};

/// The stepped interface holds one job and one result buffer for the whole process, as it does in
/// the browser, and `cl_result_ptr` hands out that buffer's address. The test harness runs this
/// file's tests on threads of one process, so a test that drives the stepped interface holds this
/// for as long as it reads the buffer. Without it, `cl_cover` in one test freed the buffer another
/// was copying, and the run ended in SIGSEGV on some runs and passed on others.
static STEPPED: Mutex<()> = Mutex::new(());

fn stepped() -> MutexGuard<'static, ()> {
    // A test that failed while holding it must not fail the other for that alone.
    STEPPED.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn stepped_result() -> Vec<f64> {
    // SAFETY: the crate's own result buffer, read before the next call replaces it.
    unsafe { std::slice::from_raw_parts(cl_result_ptr(), cl_result_len()).to_vec() }
}

fn search_input() -> Vec<f64> {
    let mut v = vec![2.0, 1.0, 0.0, 0.0, 12.0, 0.0, 0.0, 0.0, 7.0, 20.0, 20.0, -1.0, 20.0, 0.0232, 0.0073];
    v.extend([100.0 * 266.093, 141.0, 60.0, 141.0, 1.0, 10.0, 10.0, 8.0, 22.0, 2.0, 22.0, 1.0, 3.0, 30.0, 60.0]);
    v.extend([20.0, 12.0, 0.0, 250.0, 5_000_000.0, 32.0, -20.0, 1.0, 291.0, 0.0, 0.0]);
    v.extend((0..291).map(|i| common::slope(-20.0 + i as f64)));
    v
}

#[test]
fn one_call_equals_the_stepped_search() {
    let _stepped = stepped();
    let input = search_input();
    assert!(cl_begin(input.as_ptr(), input.len()) > 0.0);
    while cl_step(97) < 1.0 {}
    cl_finish();
    let stepped = stepped_result();
    let once = call(OP_SEARCH, &input).unwrap();
    assert_eq!(
        once.iter().map(|v| v.to_bits()).collect::<Vec<_>>(),
        stepped.iter().map(|v| v.to_bits()).collect::<Vec<_>>()
    );
}

#[test]
fn refused_input_and_unknown_ops() {
    let _stepped = stepped();
    assert_eq!(call(OP_SEARCH, &[1.0]).unwrap(), vec![2.0, 1.0, 1.0]);
    assert_eq!(call(OP_ANALYZE, &[]).unwrap(), vec![2.0, 1.0, 1.0]);
    let n = cl_cover(std::ptr::null(), 0);
    assert_eq!(call(OP_COVER, &[]).unwrap(), stepped_result());
    assert_eq!(n, 3);
    assert!(call(9, &[]).is_none());
    let mut len = 7usize;
    // SAFETY: a null input of length 0 and a writable length.
    let p = unsafe { cl_native_call(9, std::ptr::null(), 0, &mut len) };
    assert!(p.is_null() && len == 0);
    let input = search_input();
    // SAFETY: the input is `input.len()` values; the reply is freed once with its own length.
    unsafe {
        let p = cl_native_call(OP_SEARCH, input.as_ptr(), input.len(), &mut len);
        assert_eq!(std::slice::from_raw_parts(p, len)[0], 2.0);
        cl_native_free(p, len);
    }
}

/// The crate computes with `math.rs`'s functions, never the `f64` methods that differ by platform.
#[test]
fn no_direct_platform_math() {
    let platform = platform_methods();
    for entry in std::fs::read_dir(concat!(env!("CARGO_MANIFEST_DIR"), "/src")).unwrap() {
        let path = entry.unwrap().path();
        if path.file_name().unwrap() == "math.rs" {
            continue;
        }
        let text = std::fs::read_to_string(&path).unwrap();
        for m in &platform {
            assert!(!text.contains(m), "{} calls {m}; use crate::math::PortableMath", path.display());
        }
    }
}

fn platform_methods() -> Vec<String> {
    [
        "sin", "cos", "tan", "asin", "acos", "atan", "atan2", "sinh", "cosh", "tanh", "asinh", "acosh", "atanh",
        "sin_cos", "exp", "exp2", "exp_m1", "ln", "log", "log2", "log10", "ln_1p", "powf", "cbrt", "hypot",
    ]
    .iter()
    .map(|m| format!(".{m}("))
    .collect()
}
