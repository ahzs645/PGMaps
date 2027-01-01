//! The native C interface, for callers that link the crate as a library (the phone app's module,
//! the parity check) rather than load it as WebAssembly. Compiled only off `wasm32`, so the
//! browser's `cable_layout.wasm` is the same bytes with or without it.
//!
//! One call per job over the same buffers as the WebAssembly interface (`codec.rs`): `f64` values,
//! little-endian on every target this is built for. `cl_native_call` decodes the input, runs the
//! job to the end and returns a newly allocated reply, which the caller frees with
//! `cl_native_free`. It keeps no state between calls, so calls may run on any thread and at the
//! same time. The stepped interface in `lib.rs` (`cl_begin` … `cl_result_ptr`) is exported natively
//! too; it holds one search at a time behind one lock, as in the browser.
//!
//! The C declarations are `include/cable_layout.h`.

use crate::codec;

/// Runs a whole search (`cl_begin`, `cl_step` until done, `cl_finish`).
pub const OP_SEARCH: u32 = 1;
/// Analyses the layout appended to the input (`cl_analyze`).
pub const OP_ANALYZE: u32 = 2;
/// Screens a batch of coverage lines (`cl_cover`).
pub const OP_COVER: u32 = 3;

/// The reply to one job, exactly as the WebAssembly interface would leave it in its result buffer.
/// `None` for an unknown operation.
pub fn call(op: u32, input: &[f64]) -> Option<Vec<f64>> {
    match op {
        OP_SEARCH => Some(crate::run(input)),
        OP_ANALYZE => Some(codec::analyze(input).unwrap_or_else(codec::encode_error)),
        OP_COVER => Some(codec::cover(input).unwrap_or_else(codec::encode_error)),
        _ => None,
    }
}

/// Runs job `op` on the `len` values at `input` and returns the reply, `*out_len` values long, to
/// be freed with `cl_native_free(ptr, *out_len)`. Returns null with `*out_len` 0 for an unknown
/// operation.
///
/// # Safety
/// `input` must point to `len` readable `f64`s (or be null with `len` 0), and `out_len` must be
/// writable.
#[no_mangle]
pub unsafe extern "C" fn cl_native_call(op: u32, input: *const f64, len: usize, out_len: *mut usize) -> *mut f64 {
    let data: &[f64] = if input.is_null() || len == 0 { &[] } else { std::slice::from_raw_parts(input, len) };
    let reply = call(op, data);
    let Some(reply) = reply else {
        if !out_len.is_null() {
            *out_len = 0;
        }
        return std::ptr::null_mut();
    };
    let boxed = reply.into_boxed_slice();
    if !out_len.is_null() {
        *out_len = boxed.len();
    }
    Box::into_raw(boxed) as *mut f64
}

/// Frees a reply from `cl_native_call`.
///
/// # Safety
/// `ptr` and `len` must come from one `cl_native_call`, freed once.
#[no_mangle]
pub unsafe extern "C" fn cl_native_free(ptr: *mut f64, len: usize) {
    if !ptr.is_null() {
        drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len)));
    }
}

/// The buffer format's version (`codec::VERSION`), so a caller can refuse a library built from
/// another codec.
#[no_mangle]
pub extern "C" fn cl_native_format() -> f64 {
    codec::VERSION
}
