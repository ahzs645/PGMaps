//! PGMaps airborne LiDAR sampling. See README.md for assumptions and units.
mod geometry;
mod grid;
mod trajectory;
#[cfg(feature = "web")]
mod web;

pub use geometry::{closest_segments, Point};
pub use grid::{Class, Grid, Volume};
pub use trajectory::{reconstruct, Beam, Estimate, Key, Reconstruction};

#[derive(Clone, Copy, Debug)]
pub struct Return {
    pub key: Key,
    pub xyz: Point,
    pub number: u8,
    pub count: u8,
    /// Ground or water return, terminating any potential shadow.
    pub ground: bool,
}

/// Preserve measured hits even when an individual pulse lacks a reliable origin.
pub fn analyze(
    returns: &[Return],
    grid: Grid,
    window: f64,
) -> Result<(Reconstruction, Volume), &'static str> {
    let reconstruction = reconstruct(returns, window)?;
    let mut volume = Volume::new(grid);
    for p in returns {
        volume.mark_hit(p.xyz);
    }
    for b in &reconstruction.beams {
        volume.trace(b.origin, b.last, b.ground)?;
    }
    Ok((reconstruction, volume))
}
