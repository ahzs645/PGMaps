//! Input pairs of little-endian signed 32-bit labels in identical point order.
use pgmaps_forest::agreement;
use std::{
    env,
    io::{Read, Write},
    time::Instant,
};
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut data = vec![];
    std::io::stdin().read_to_end(&mut data)?;
    if data.is_empty() || data.len() % 8 != 0 {
        return Err("expected nonempty i32 pairs".into());
    }
    let (a, b): (Vec<_>, Vec<_>) = data
        .chunks_exact(8)
        .map(|s| {
            (
                i32::from_le_bytes(s[..4].try_into().unwrap()),
                i32::from_le_bytes(s[4..].try_into().unwrap()),
            )
        })
        .unzip();
    let reps = env::args()
        .nth(1)
        .unwrap_or_else(|| "1".to_owned())
        .parse::<usize>()?;
    if reps == 0 {
        return Err("invalid repetition count".into());
    }
    let mut out = vec![];
    let mut times = vec![];
    for _ in 0..reps {
        let t = Instant::now();
        out = agreement(&a, &b)?;
        times.push(t.elapsed().as_secs_f64());
    }
    times.sort_by(f64::total_cmp);
    eprintln!("returns={} median_seconds={:.9}", a.len(), times[reps / 2]);
    let mut w = std::io::BufWriter::new(std::io::stdout().lock());
    writeln!(w, "primary,peer,shared,iou")?;
    for (i, j, n, x) in out {
        writeln!(w, "{i},{j},{n},{x}")?
    }
    Ok(w.flush()?)
}
