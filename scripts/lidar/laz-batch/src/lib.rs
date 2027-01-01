//! One standard LAS 1.4 POINT14 v3 chunk per call. The worker validates the VLR.
//! Only the fields used by the ground and height scans leave this module.
use laz::{
    las::v3::LasPoint6Decompressor, record::LayeredFieldDecompressor, DecompressionSelection,
};
use std::{
    cell::RefCell,
    io::{self, Cursor, Read},
};

const MAX_BYTES: usize = 4 << 20;
const MAX_POINTS: usize = 65_536;
const RECORD: usize = 30;
const HEADER: usize = RECORD + 4 + 9 * 4;

struct Buffers {
    input: Vec<u8>,
    output: Vec<[i32; 4]>,
}

thread_local! {
    static BUFFERS: RefCell<Buffers> = RefCell::new(Buffers {
        input: vec![0; MAX_BYTES],
        output: vec![[0; 4]; MAX_POINTS],
    });
}

#[no_mangle]
pub extern "C" fn input() -> usize {
    BUFFERS.with_borrow_mut(|b| b.input.as_mut_ptr() as usize)
}

#[no_mangle]
pub extern "C" fn output() -> usize {
    BUFFERS.with_borrow_mut(|b| b.output.as_mut_ptr() as usize)
}

fn unpack(src: &[u8], rows: &mut [[i32; 4]]) -> io::Result<()> {
    // Bound all nine layer sizes before laz-rs uses them as allocation sizes.
    if src.len() < HEADER || src[RECORD..RECORD + 4] != (rows.len() as u32).to_le_bytes() {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let total = src[RECORD + 4..HEADER]
        .chunks_exact(4)
        .map(|b| u32::from_le_bytes(b.try_into().unwrap()) as u64)
        .sum::<u64>();
    if total != (src.len() - HEADER) as u64 {
        return Err(io::ErrorKind::InvalidData.into());
    }
    read_points(Cursor::new(src), LasPoint6Decompressor::default(), rows)
}

fn read_points<R: Read>(
    mut src: R,
    mut field: impl LayeredFieldDecompressor<R>,
    rows: &mut [[i32; 4]],
) -> io::Result<()> {
    field.set_selection(
        DecompressionSelection::base()
            .decompress_z()
            .decompress_classification()
            .decompress_flags(),
    );
    let mut p = [0; RECORD];
    let mut context = 0;
    field.init_first_point(&mut src, &mut p, &mut context)?;
    src.read_exact(&mut [0; 4])?; // already checked the count
    field.read_layers_sizes(&mut src)?;
    field.read_layers(&mut src)?;
    for (i, row) in rows.iter_mut().enumerate() {
        if i != 0 {
            context = 0;
            field.decompress_field_with(&mut p, &mut context)?;
        }
        *row = [
            i32::from_le_bytes(p[..4].try_into().unwrap()),
            i32::from_le_bytes(p[4..8].try_into().unwrap()),
            i32::from_le_bytes(p[8..12].try_into().unwrap()),
            i32::from(p[16]) | (i32::from(p[15] & 4) << 6),
        ];
    }
    Ok(())
}

// An incomplete output is never consumed. No JS callback while decoding.
#[no_mangle]
pub extern "C" fn decode(bytes: usize, points: usize) -> usize {
    if bytes > MAX_BYTES || points == 0 || points > MAX_POINTS {
        return 0;
    }
    BUFFERS.with_borrow_mut(
        |b| match unpack(&b.input[..bytes], &mut b.output[..points]) {
            Ok(()) => points,
            Err(_) => 0,
        },
    )
}
