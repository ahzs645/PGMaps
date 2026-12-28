//! The transcendental functions the crate calls, the same bits on every target.
//!
//! In the browser `f64::atan` and its kin are Rust's own `libm`, compiled into the standard
//! library through compiler-builtins. Natively they are the platform's C library (Apple's libm on
//! iOS and macOS, bionic on Android), whose last bits differ: built that way the native library
//! answered 160 of 381 parity requests differently from the WebAssembly (`npm run
//! native:cable-parity`), a search's choice of pre-tension moving with them. So off `wasm32` they
//! come from `libm/`, the source the pinned toolchain compiles into its WebAssembly standard
//! library (`libm/PROVENANCE.md`); on `wasm32` they are the standard library's own calls.
//!
//! Call these, never the `f64` methods: `tests/native.rs` fails on a direct call. `sqrt`, `floor`,
//! `ceil`, `round`, `abs` and `powi` are exact, or the same algorithm on every target, and stay.
//!
//! The names look odd for a reason. `cable_layout.wasm` must stay the same bytes (`npm run
//! wasm:cable -- --check`), and it embeds the line and column of every panic site, so a change to
//! a file with one may move no line, and no column after a site on the same line. `arct`, `arct2`,
//! `norm2` and `log1p` are exactly as long as `atan`, `atan2`, `hypot` and `ln_1p`, whose calls have
//! index expressions after them; `sine` and `cosine` have none after theirs. Each file imports the
//! trait on its last line.

/// `f64` methods named for what they compute: arctangent, two-argument arctangent, sine, cosine,
/// the Euclidean norm of two values and ln(1 + x).
pub trait PortableMath {
    fn arct(self) -> f64;
    fn arct2(self, x: f64) -> f64;
    fn sine(self) -> f64;
    fn cosine(self) -> f64;
    fn norm2(self, other: f64) -> f64;
    fn log1p(self) -> f64;
}

#[cfg(target_arch = "wasm32")]
impl PortableMath for f64 {
    #[inline(always)]
    fn arct(self) -> f64 {
        self.atan()
    }
    #[inline(always)]
    fn arct2(self, x: f64) -> f64 {
        self.atan2(x)
    }
    #[inline(always)]
    fn sine(self) -> f64 {
        self.sin()
    }
    #[inline(always)]
    fn cosine(self) -> f64 {
        self.cos()
    }
    #[inline(always)]
    fn norm2(self, other: f64) -> f64 {
        self.hypot(other)
    }
    #[inline(always)]
    fn log1p(self) -> f64 {
        self.ln_1p()
    }
}

#[cfg(not(target_arch = "wasm32"))]
impl PortableMath for f64 {
    #[inline(always)]
    fn arct(self) -> f64 {
        libm::atan(self)
    }
    #[inline(always)]
    fn arct2(self, x: f64) -> f64 {
        libm::atan2(self, x)
    }
    #[inline(always)]
    fn sine(self) -> f64 {
        libm::sin(self)
    }
    #[inline(always)]
    fn cosine(self) -> f64 {
        libm::cos(self)
    }
    #[inline(always)]
    fn norm2(self, other: f64) -> f64 {
        libm::hypot(self, other)
    }
    #[inline(always)]
    fn log1p(self) -> f64 {
        libm::log1p(self)
    }
}
