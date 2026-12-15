//! Load the existing .ret file directly into its final arrays. Keep the same
//! header, little-endian i32 columns, flags and exact coordinate precision.
use super::{exact, f64_at, round_after, Returns};
use std::fs::File;
use std::io::{self, Read};

fn column(file: &mut impl Read, n: usize) -> io::Result<Vec<i32>> {
    let mut data = vec![0i32; n];
    // SAFETY: the fresh slice is initialized and exclusive, i32 has no padding
    // and every bit pattern is valid. The borrow ends before data is read.
    let bytes = unsafe {
        std::slice::from_raw_parts_mut(
            data.as_mut_ptr().cast::<u8>(),
            std::mem::size_of_val(&data[..]),
        )
    };
    file.read_exact(bytes)?;
    #[cfg(target_endian = "big")]
    for v in &mut data {
        *v = i32::from_le(*v);
    }
    Ok(data)
}

pub(super) fn load(path: &str) -> io::Result<Returns> {
    let mut file = File::open(path)?;
    let mut head = [0u8; 32];
    file.read_exact(&mut head)?;
    let count = u64::from_le_bytes(head[16..24].try_into().unwrap());
    let length = count.checked_mul(13).and_then(|v| v.checked_add(32));
    if length != Some(file.metadata()?.len()) || count > (isize::MAX as u64) / 4 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "invalid returns file length",
        ));
    }
    let n = count as usize;
    let x = column(&mut file, n)?;
    let y = column(&mut file, n)?;
    let z = column(&mut file, n)?;
    let mut flags = vec![0; n];
    file.read_exact(&mut flags)?;
    Ok(Returns {
        ox: f64_at(&head, 0),
        oy: f64_at(&head, 8),
        u: f64_at(&head, 24),
        x,
        y,
        z,
        flags,
        round_after: round_after(),
        exact: exact(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_columns_and_short_reads() {
        let values = [i32::MIN, -1, 0, 57, i32::MAX];
        let bytes: Vec<_> = values.iter().flat_map(|v| v.to_le_bytes()).collect();
        assert_eq!(column(&mut bytes.as_slice(), 5).unwrap(), values);
        assert!(column(&mut bytes.as_slice(), 6).is_err());
    }
}
