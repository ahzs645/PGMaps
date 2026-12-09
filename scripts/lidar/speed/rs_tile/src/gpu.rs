//! `--gpu`: every return's height and the highest return per cell on the GPU through wgpu (Vulkan,
//! Metal, DX12 or, with `WGPU_BACKEND=gl` on Linux, OpenGL ES 3.2 through EGL natively; the same WGSL
//! runs on WebGPU in a browser). The CPU still decompresses, reads and buckets the returns and
//! triangulates each chunk's ground with spade, exactly as the CPU path does; the GPU takes the
//! per-return work (`heights.wgsl`).
//!
//! Chunks go to the GPU in batches no larger than the device's storage binding limit, planned before
//! any chunk is triangulated (a TIN of n points has at most 2n - 5 triangles). Each chunk's TIN and its
//! returns' batch-local records are made in one rayon task, a batch's chunks in parallel, on a thread of
//! their own while the main thread (which holds the GPU context) uploads, runs and reads back the batch
//! before: the CPU work of batch n + 1 overlaps the GPU's of batch n. On the GPU, within a batch, cells
//! are numbered chunk by chunk, the returns counted, the counts turned into starts by a prefix sum, the
//! returns written in cell order, and one thread per triangle tests the returns of the cells its box
//! touches. One submission and one read-back a batch.

use crate::{row_of, ChunkOut, Returns, G, MAX_HEIGHT, NOCHM, OVER};
use rayon::prelude::*;
use spade::{DelaunayTriangulation, Point2, Triangulation};
use std::time::Instant;
use wgpu::util::DeviceExt;

pub struct Grid {
    pub x0: f64,
    pub y1: f64,
    pub w: usize,
    pub h: usize,
    pub ncx: usize,
    pub chunk_cells: usize,
}

/// One chunk, ready for its batch: its ground TIN's vertices in chunk metres (rows downwards, z from
/// the tile's reference; `vertex`), its triangles (vertex indices within the chunk, then the chunk's
/// slot in the batch) and its returns (x and y within their cell, z, as f32 bits, then the cell within
/// the batch), with the CPU seconds each took.
struct Prepared {
    verts: Vec<[u32; 4]>,
    tris: Vec<[u32; 4]>,
    rets: Vec<[u32; 4]>,
    triangulate_s: f64,
    prepare_s: f64,
}

struct Gpu {
    device: wgpu::Device,
    queue: wgpu::Queue,
    hist: wgpu::ComputePipeline,
    scan_local: wgpu::ComputePipeline,
    scan_sums: wgpu::ComputePipeline,
    scan_add: wgpu::ComputePipeline,
    scatter: wgpu::ComputePipeline,
    heights: wgpu::ComputePipeline,
    limit: u64,
    adapter: String,
}

/// `WGPU_BACKEND=gl` on Linux: an OpenGL ES 3.2 context made here and handed to wgpu. wgpu's own GL
/// path asks EGL for desktop OpenGL 3.3 whenever the driver offers desktop GL, and 3.3 has no compute
/// shaders. Colab's NVIDIA VMs need this: their Vulkan driver refuses `vkCreateInstance`, while EGL with
/// no display offers OpenGL 4.6 and ES 3.2. The context is current on this thread only, so every wgpu
/// call stays on it (as `run` does: rayon only prepares the batches).
#[cfg(target_os = "linux")]
fn gles_adapter(instance: &wgpu::Instance) -> Result<wgpu::Adapter, String> {
    use khronos_egl as egl;
    let e = unsafe { egl::DynamicInstance::<egl::EGL1_5>::load_required() }.map_err(|x| format!("libEGL: {x}"))?;
    const PLATFORM_SURFACELESS_MESA: egl::Enum = 0x31DD;
    let display = unsafe { e.get_platform_display(PLATFORM_SURFACELESS_MESA, egl::DEFAULT_DISPLAY, &[egl::ATTRIB_NONE]) }
        .map_err(|x| format!("surfaceless display: {x}"))?;
    e.initialize(display).map_err(|x| format!("eglInitialize: {x}"))?;
    e.bind_api(egl::OPENGL_ES_API).map_err(|x| format!("eglBindAPI: {x}"))?;
    let config = e
        .choose_first_config(display, &[egl::RENDERABLE_TYPE, egl::OPENGL_ES3_BIT, egl::SURFACE_TYPE, 0, egl::NONE])
        .map_err(|x| format!("eglChooseConfig: {x}"))?
        .ok_or("no OpenGL ES 3 config")?;
    let attrs = [egl::CONTEXT_MAJOR_VERSION, 3, egl::CONTEXT_MINOR_VERSION, 2, egl::NONE];
    let context = e.create_context(display, config, None, &attrs).map_err(|x| format!("OpenGL ES 3.2 context: {x}"))?;
    e.make_current(display, None, None, Some(context)).map_err(|x| format!("eglMakeCurrent: {x}"))?;
    let load = |name: &str| e.get_proc_address(name).map_or(std::ptr::null(), |f| f as *const std::ffi::c_void);
    let exposed = unsafe { wgpu::hal::gles::Adapter::new_external(load, wgpu::GlBackendOptions::default()) }
        .ok_or("wgpu does not accept the OpenGL ES context")?;
    // libEGL stays loaded and the context current for the rest of the process
    std::mem::forget(e);
    Ok(unsafe { instance.create_adapter_from_hal(exposed) })
}

fn init() -> Gpu {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    #[cfg(target_os = "linux")]
    let own_gl = std::env::var("WGPU_BACKEND")
        .is_ok_and(|b| b.eq_ignore_ascii_case("gl"))
        .then(|| gles_adapter(&instance).inspect_err(|x| eprintln!("OpenGL ES through EGL: {x}; trying wgpu's own")).ok())
        .flatten();
    #[cfg(not(target_os = "linux"))]
    let own_gl: Option<wgpu::Adapter> = None;
    let adapter = own_gl
        .or_else(|| {
            pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
                power_preference: wgpu::PowerPreference::HighPerformance,
                ..Default::default()
            }))
            .ok()
        })
        .expect("no GPU adapter (on Linux: a Vulkan driver, or WGPU_BACKEND=gl for OpenGL ES through EGL)");
    let info = adapter.get_info();
    let limits = adapter.limits();
    let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
        label: Some("rs_tile"),
        required_features: wgpu::Features::empty(),
        required_limits: limits.clone(),
        experimental_features: Default::default(),
        memory_hints: wgpu::MemoryHints::Performance,
        trace: Default::default(),
    }))
    .expect("request device");
    let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("heights"),
        source: wgpu::ShaderSource::Wgsl(include_str!("heights.wgsl").into()),
    });
    let pipe = |entry: &str| {
        device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some(entry),
            layout: None,
            module: &module,
            entry_point: Some(entry),
            compilation_options: Default::default(),
            cache: None,
        })
    };
    let (hist, scatter, heights) = (pipe("hist"), pipe("scatter"), pipe("heights"));
    let (scan_local, scan_sums, scan_add) = (pipe("scan_local"), pipe("scan_sums"), pipe("scan_add"));
    // a batch's largest array stays within one storage binding and one buffer, and under 1 GiB
    let limit = limits.max_storage_buffer_binding_size.min(limits.max_buffer_size).min(1 << 30);
    Gpu { device, queue, hist, scan_local, scan_sums, scan_add, scatter, heights, limit, adapter: format!("{} ({:?})", info.name, info.backend) }
}

fn dispatch_groups(pass: &mut wgpu::ComputePass, groups: usize) {
    let groups = groups.max(1) as u32;
    let x = groups.min(65_535);
    pass.dispatch_workgroups(x, groups.div_ceil(x), 1);
}

/// A storage buffer filled from pieces laid end to end, with no copy of their concatenation.
fn filled<'a>(g: &Gpu, label: &str, bytes: u64, pieces: impl Iterator<Item = &'a [u8]>) -> wgpu::Buffer {
    // a binding may not be empty
    let buf = g.device.create_buffer(&wgpu::BufferDescriptor { label: Some(label), size: bytes.max(16), usage: wgpu::BufferUsages::STORAGE, mapped_at_creation: true });
    {
        let mut view = buf.slice(..).get_mapped_range_mut().expect("mapped");
        let mut at = 0;
        for p in pieces {
            view.slice(at..at + p.len()).copy_from_slice(p);
            at += p.len();
        }
    }
    buf.unmap();
    buf
}

fn empty(g: &Gpu, label: &str, bytes: u64, usage: wgpu::BufferUsages) -> wgpu::Buffer {
    g.device.create_buffer(&wgpu::BufferDescriptor { label: Some(label), size: bytes.max(16), usage, mapped_at_creation: false })
}

fn storage(g: &Gpu, label: &str, data: &[u8], extra: wgpu::BufferUsages) -> wgpu::Buffer {
    // a binding may not be empty
    let pad = [0u8; 16];
    g.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some(label),
        contents: if data.is_empty() { &pad } else { data },
        usage: wgpu::BufferUsages::STORAGE | extra,
    })
}

fn bind(g: &Gpu, pipe: &wgpu::ComputePipeline, entries: &[(u32, &wgpu::Buffer)]) -> wgpu::BindGroup {
    let e: Vec<wgpu::BindGroupEntry> = entries.iter().map(|(b, buf)| wgpu::BindGroupEntry { binding: *b, resource: buf.as_entire_binding() }).collect();
    g.device.create_bind_group(&wgpu::BindGroupDescriptor { label: None, layout: &pipe.get_bind_group_layout(0), entries: &e })
}


/// z from the lowest ground return, so f32 holds heights to a few micrometres
fn z_reference(r: &Returns, ground_in: &[Vec<u32>]) -> f64 {
    let zref = ground_in.par_iter().flat_map(|v| v.par_iter()).map(|&i| r.zf(i as usize)).reduce(|| f64::MAX, f64::min);
    if zref == f64::MAX {
        0.0
    } else {
        zref.floor()
    }
}

/// A chunk's corner and size in cells.
fn corner(grid: &Grid, k: usize) -> (usize, usize, usize, usize) {
    let (cx, cy) = (k % grid.ncx, k / grid.ncx);
    let (c0, r0) = (cx * grid.chunk_cells, cy * grid.chunk_cells);
    (c0, r0, grid.chunk_cells.min(grid.w - c0), grid.chunk_cells.min(grid.h - r0))
}

/// A chunk coordinate as whole metres and an f32 fraction in [0, 1).
fn split(v: f64) -> (i32, f32) {
    let w = v.floor();
    let f = (v - w) as f32;
    // a fraction within half an f32 step of 1 rounds up to it
    if f >= 1.0 {
        (w as i32 + 1, 0.0)
    } else {
        (w as i32, f)
    }
}

/// A vertex as the shader takes it: x and y fractions, z from the reference, whole metres packed.
fn vertex(x: f64, y: f64, z: f32) -> [u32; 4] {
    let ((ix, fx), (iy, fy)) = (split(x), split(y));
    assert!((-32768..32768).contains(&ix) && (-32768..32768).contains(&iy), "vertex outside the packed range");
    [fx.to_bits(), fy.to_bits(), z.to_bits(), (ix + 32768) as u32 | ((iy + 32768) as u32) << 16]
}

/// A chunk's ground TIN, as the CPU path makes it, and the same vertices as the GPU takes them.
fn chunk_tin(r: &Returns, ground: &[u32], ox: f64, oy: f64, zref: f64) -> Option<(DelaunayTriangulation<G>, Vec<[u32; 4]>)> {
    let pts: Vec<G> = ground.iter().map(|&i| G { p: Point2::new(r.xf(i as usize) - ox, r.yf(i as usize) - oy), z: r.zf(i as usize) }).collect();
    let tri: DelaunayTriangulation<G> = DelaunayTriangulation::bulk_load(pts).ok()?;
    let verts = tri.vertices().map(|v| vertex(v.position().x, -v.position().y, (v.data().z - zref) as f32)).collect();
    Some((tri, verts))
}

pub fn run(r: &Returns, ground_in: &[Vec<u32>], returns_in: &[Vec<u32>], grid: &Grid, t: &mut Vec<(String, f64)>) -> (Vec<ChunkOut>, serde_json::Value) {
    let t0 = Instant::now();
    let g = init();
    t.push(("gpu_init_s".into(), t0.elapsed().as_secs_f64()));

    let nchunks = ground_in.len();
    let zref = z_reference(r, ground_in);

    // batches of consecutive chunks, each array within the limit, planned before triangulating: a
    // chunk's TIN has at most as many vertices as ground returns and 2n - 5 triangles
    let per = |k: usize| -> [u64; 3] {
        let ng = ground_in[k].len() as u64;
        let nt = if ng < 3 { 0 } else { 2 * ng - 5 };
        [returns_in[k].len() as u64 * 16, ng * 16, nt * 16]
    };
    let mut batches: Vec<Vec<usize>> = vec![];
    let mut sum = [0u64; 3];
    for k in 0..nchunks {
        let p = per(k);
        assert!(p.iter().all(|&b| b <= g.limit), "chunk {k} alone exceeds the GPU's buffer limit");
        if batches.is_empty() || (0..3).any(|i| sum[i] + p[i] > g.limit) {
            batches.push(vec![]);
            sum = [0; 3];
        }
        batches.last_mut().unwrap().push(k);
        (0..3).for_each(|i| sum[i] += p[i]);
    }

    // the CPU's part of a batch: each chunk's TIN and its returns, the chunks in parallel
    let prepare = |batch: &Vec<usize>| -> Vec<Prepared> {
        let mut bases = Vec::with_capacity(batch.len());
        let mut base = 0u32;
        for &k in batch {
            let (_, _, cw, ch) = corner(grid, k);
            bases.push(base);
            base += (cw * ch) as u32;
        }
        batch
            .par_iter()
            .enumerate()
            .map(|(slot, &k)| {
                let mut p = Prepared { verts: vec![], tris: vec![], rets: vec![], triangulate_s: 0.0, prepare_s: 0.0 };
                if ground_in[k].len() < 3 {
                    return p;
                }
                let (c0, r0, cw, ch) = corner(grid, k);
                let (ox, oy) = (grid.x0 + c0 as f64, grid.y1 - r0 as f64);
                let tt = Instant::now();
                let Some((tri, verts)) = chunk_tin(r, &ground_in[k], ox, oy, zref) else { return p };
                p.verts = verts;
                p.tris = tri
                    .inner_faces()
                    .map(|f| {
                        let [a, b, c] = f.vertices();
                        [a.fix().index() as u32, b.fix().index() as u32, c.fix().index() as u32, slot as u32]
                    })
                    .collect();
                drop(tri);
                p.triangulate_s = tt.elapsed().as_secs_f64();
                let tt = Instant::now();
                let b = bases[slot];
                let edge_up = crate::edge_up();
                p.rets = returns_in[k]
                    .iter()
                    // returns kept out of the CHM (`DROP_OVERLAP=chm`, `CHM_DROP_CLASSES`, `NEIGHBOUR_CHM=0`)
                    .filter(|&&i| r.flags[i as usize] & (OVER | NOCHM) == 0)
                    .map(|&i| {
                        let i = i as usize;
                        let (lx, ly) = (r.xf(i) - ox, oy - r.yf(i));
                        // the cell as the CPU path takes it, in f64
                        let col = (lx.floor() as isize).clamp(0, cw as isize - 1) as u32;
                        let row = row_of(ly, edge_up).clamp(0, ch as isize - 1) as u32;
                        [((lx - col as f64) as f32).to_bits(), ((ly - row as f64) as f32).to_bits(), ((r.zf(i) - zref) as f32).to_bits(), b + row * cw as u32 + col]
                    })
                    .collect();
                p.prepare_s = tt.elapsed().as_secs_f64();
                p
            })
            .collect()
    };

    let none = wgpu::BufferUsages::empty();
    let params = |n: usize, m: usize| {
        let p: [u32; 4] = [n as u32, MAX_HEIGHT.to_bits(), m as u32, 0];
        g.device.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some("params"), contents: bytemuck::cast_slice(&p), usage: wgpu::BufferUsages::UNIFORM })
    };
    let (mut wait, mut upload, mut kernels, mut unpack, mut tri_cpu, mut prep_cpu) = (0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
    let mut triangles = 0usize;
    let mut out: Vec<ChunkOut> = Vec::with_capacity(nchunks);
    let t_loop = Instant::now();
    std::thread::scope(|s| {
        // batch n + 1 is triangulated while the GPU works on batch n; a rendezvous channel keeps at
        // most two batches in memory
        let (tx, rx) = std::sync::mpsc::sync_channel::<Vec<Prepared>>(0);
        let (batches, prepare) = (&batches, &prepare);
        s.spawn(move || {
            for b in batches {
                if tx.send(prepare(b)).is_err() {
                    break;
                }
            }
        });
        for batch in batches {
            let tw = Instant::now();
            let prepared = rx.recv().expect("a prepared batch");
            wait += tw.elapsed().as_secs_f64();

            let t0 = Instant::now();
            let mut table: Vec<[u32; 4]> = Vec::with_capacity(batch.len());
            let (mut base, mut vbase) = (0u32, 0u32);
            for (slot, &k) in batch.iter().enumerate() {
                let (_, _, cw, ch) = corner(grid, k);
                table.push([cw as u32, ch as u32, base, vbase]);
                base += (cw * ch) as u32;
                vbase += prepared[slot].verts.len() as u32;
            }
            let ncells = base as usize;
            let nrets: usize = prepared.iter().map(|p| p.rets.len()).sum();
            let ntris: usize = prepared.iter().map(|p| p.tris.len()).sum();
            triangles += ntris;
            tri_cpu += prepared.iter().map(|p| p.triangulate_s).sum::<f64>();
            prep_cpu += prepared.iter().map(|p| p.prepare_s).sum::<f64>();
            let b_rets = filled(&g, "rets", nrets as u64 * 16, prepared.iter().map(|p| bytemuck::cast_slice(&p.rets)));
            let b_verts = filled(&g, "verts", vbase as u64 * 16, prepared.iter().map(|p| bytemuck::cast_slice(&p.verts)));
            let b_tris = filled(&g, "tris", ntris as u64 * 16, prepared.iter().map(|p| bytemuck::cast_slice(&p.tris)));
            drop(prepared);
            let b_table = storage(&g, "chunks", bytemuck::cast_slice(&table), none);
            let b_sorted = empty(&g, "sorted", nrets as u64 * 16, wgpu::BufferUsages::STORAGE);
            // starts has one entry past the last cell: the batch's total
            let n = ncells + 1;
            let nblocks = n.div_ceil(256);
            let b_counts = empty(&g, "counts", n as u64 * 4, wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST);
            let b_starts = empty(&g, "starts", n as u64 * 4, wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC);
            let b_sums = empty(&g, "block sums", nblocks as u64 * 4, wgpu::BufferUsages::STORAGE);
            let nan = vec![f32::NAN.to_bits(); ncells];
            let b_bem = storage(&g, "bem", bytemuck::cast_slice(&nan), wgpu::BufferUsages::COPY_SRC);
            let b_chm = empty(&g, "chm", ncells as u64 * 4, wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC);
            let cells_bytes = ncells as u64 * 4;
            let b_out = empty(&g, "read back", cells_bytes * 2, wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST);
            let (pr, pt, ps) = (params(nrets, 0), params(ntris, 0), params(n, nblocks));
            upload += t0.elapsed().as_secs_f64();

            // count, prefix sum, sort into cells, heights: one submission
            let t0 = Instant::now();
            let steps: [(&wgpu::ComputePipeline, wgpu::BindGroup, usize); 4] = [
                (&g.hist, bind(&g, &g.hist, &[(0, &pr), (2, &b_rets), (4, &b_counts)]), nrets.div_ceil(64)),
                (&g.scan_local, bind(&g, &g.scan_local, &[(0, &ps), (4, &b_counts), (10, &b_starts), (11, &b_sums)]), nblocks),
                (&g.scan_sums, bind(&g, &g.scan_sums, &[(0, &ps), (11, &b_sums)]), 1),
                (&g.scan_add, bind(&g, &g.scan_add, &[(0, &ps), (10, &b_starts), (11, &b_sums)]), nblocks),
            ];
            let then: [(&wgpu::ComputePipeline, wgpu::BindGroup, usize); 2] = [
                (&g.scatter, bind(&g, &g.scatter, &[(0, &pr), (2, &b_rets), (3, &b_sorted), (4, &b_counts)]), nrets.div_ceil(64)),
                (
                    &g.heights,
                    bind(&g, &g.heights, &[(0, &pt), (1, &b_table), (3, &b_sorted), (5, &b_starts), (6, &b_verts), (7, &b_tris), (8, &b_bem), (9, &b_chm)]),
                    ntris.div_ceil(64),
                ),
            ];
            let mut enc = g.device.create_command_encoder(&Default::default());
            let run_pass = |enc: &mut wgpu::CommandEncoder, (pipe, bg, groups): &(&wgpu::ComputePipeline, wgpu::BindGroup, usize)| {
                let mut pass = enc.begin_compute_pass(&Default::default());
                pass.set_pipeline(pipe);
                pass.set_bind_group(0, bg, &[]);
                dispatch_groups(&mut pass, *groups);
            };
            steps.iter().for_each(|st| run_pass(&mut enc, st));
            // the starts become each cell's running write position for scatter
            enc.copy_buffer_to_buffer(&b_starts, 0, &b_counts, 0, n as u64 * 4);
            then.iter().for_each(|st| run_pass(&mut enc, st));
            enc.copy_buffer_to_buffer(&b_bem, 0, &b_out, 0, cells_bytes);
            enc.copy_buffer_to_buffer(&b_chm, 0, &b_out, cells_bytes, cells_bytes);
            g.queue.submit([enc.finish()]);
            let slice = b_out.slice(..);
            slice.map_async(wgpu::MapMode::Read, |r| r.expect("map"));
            g.device.poll(wgpu::PollType::wait_indefinitely()).expect("poll");
            let both = bytemuck::cast_slice::<u8, u32>(&slice.get_mapped_range().expect("mapped")).to_vec();
            b_out.unmap();
            kernels += t0.elapsed().as_secs_f64();

            let t0 = Instant::now();
            let (bem, chm) = both.split_at(ncells);
            for (slot, &k) in batch.iter().enumerate() {
                let (c0, r0, cw, ch) = corner(grid, k);
                let b = table[slot][2] as usize;
                let n = cw * ch;
                out.push(ChunkOut {
                    c0,
                    r0,
                    cw,
                    ch,
                    bem: bem[b..b + n].iter().map(|&v| (f32::from_bits(v) as f64 + zref) as f32).collect(),
                    chm: chm[b..b + n].iter().map(|&v| if v == 0 { f32::NAN } else { f32::from_bits(v - 1) }).collect(),
                    chm_edge: vec![],
                    bem_edge: vec![],
                    ground: ground_in[k].len(),
                    returns: returns_in[k].len(),
                    triangulate_s: 0.0,
                    heights_s: 0.0,
                    metric: vec![],
                });
            }
            unpack += t0.elapsed().as_secs_f64();
        }
    });
    t.push(("gpu_batches_wall_s".into(), t_loop.elapsed().as_secs_f64()));
    for (k, v) in [
        ("gpu_wait_for_cpu_s", wait),
        ("gpu_upload_s", upload),
        ("gpu_kernels_s", kernels),
        ("gpu_unpack_s", unpack),
        ("triangulate_cpu_s", tri_cpu),
        ("prepare_cpu_s", prep_cpu),
    ] {
        t.push((k.into(), v));
    }
    let info = serde_json::json!({
        "adapter": g.adapter,
        "batches": batches.len(),
        "triangles": triangles,
        "batch_limit_bytes": g.limit,
        "z_reference_m": zref,
    });
    (out, info)
}

/// Why a cell differs between the CPU and GPU paths: for each return in the cell, its height as the CPU
/// path takes it (spade's locate, in f64) and the shader's test of it against every triangle of the
/// chunk's TIN whose box covers the cell, redone in f32 on the CPU. `cells` are (column, row, CPU value,
/// GPU value) on the grid.
pub fn trace(r: &Returns, ground_in: &[Vec<u32>], returns_in: &[Vec<u32>], grid: &Grid, cells: &[(usize, usize, f32, f32)]) -> serde_json::Value {
    const EDGE: f32 = -1e-6;
    let zref = z_reference(r, ground_in);
    let n = grid.chunk_cells;
    // the shader's arithmetic: whole metres and fractions, relative to corner c
    let whole = |v: [u32; 4]| [(v[3] & 0xffff) as i32 - 32768, (v[3] >> 16) as i32 - 32768];
    let frac = |v: [u32; 4]| [f32::from_bits(v[0]), f32::from_bits(v[1]), f32::from_bits(v[2])];
    let rel = |v: [u32; 4], c: [u32; 4]| {
        let (iv, ic, fv, fc) = (whole(v), whole(c), frac(v), frac(c));
        [(iv[0] - ic[0]) as f32 + (fv[0] - fc[0]), (iv[1] - ic[1]) as f32 + (fv[1] - fc[1])]
    };
    let weights = |p: [f32; 2], a: [f32; 2], b: [f32; 2], inv: f32| {
        let w0 = (b[1] * p[0] - b[0] * p[1]) * inv;
        let w1 = (a[0] * p[1] - a[1] * p[0]) * inv;
        [w0, w1, 1.0 - w0 - w1]
    };
    let rows: Vec<serde_json::Value> = cells
        .iter()
        .map(|&(gc, gr, cpu, gpu)| {
            let k = (gr / n) * grid.ncx + gc / n;
            let (c0, r0, cw, ch) = corner(grid, k);
            let (col, row) = (gc - c0, gr - r0);
            let (ox, oy) = (grid.x0 + c0 as f64, grid.y1 - r0 as f64);
            let Some((tri, verts)) = chunk_tin(r, &ground_in[k], ox, oy, zref) else {
                return serde_json::json!({"col": gc, "row": gr, "cpu": cpu, "gpu": gpu, "tin": "none"});
            };
            let faces: Vec<[usize; 3]> = tri
                .inner_faces()
                .map(|f| {
                    let [a, b, c] = f.vertices();
                    [a.fix().index(), b.fix().index(), c.fix().index()]
                })
                .filter(|f| {
                    let (lo_x, hi_x) = f.iter().map(|&v| whole(verts[v])[0]).fold((i32::MAX, i32::MIN), |(l, h), x| (l.min(x), h.max(x)));
                    let (lo_y, hi_y) = f.iter().map(|&v| whole(verts[v])[1]).fold((i32::MAX, i32::MIN), |(l, h), y| (l.min(y), h.max(y)));
                    let cl = |v: i32, m: usize| v.clamp(0, m as i32 - 1) as usize;
                    cl(lo_x, cw) <= col && col <= cl(hi_x, cw) && cl(lo_y, ch) <= row && row <= cl(hi_y, ch)
                })
                .collect();
            let mut emulated: Option<f32> = None;
            let mut rets: Vec<(f32, serde_json::Value)> = vec![];
            for &i in &returns_in[k] {
                let i = i as usize;
                let (lx, ly) = (r.xf(i) - ox, oy - r.yf(i));
                let c = (lx.floor() as isize).clamp(0, cw as isize - 1) as usize;
                let rr = (ly.floor() as isize).clamp(0, ch as isize - 1) as usize;
                if (c, rr) != (col, row) {
                    continue;
                }
                let p = Point2::new(r.xf(i) - ox, r.yf(i) - oy);
                let located = match tri.locate(p) {
                    spade::PositionInTriangulation::OnVertex(_) => "vertex",
                    spade::PositionInTriangulation::OnEdge(_) => "edge",
                    spade::PositionInTriangulation::OnFace(_) => "face",
                    _ => "outside",
                };
                let cpu_h = crate::height_at(&tri, p).map(|gz| (r.zf(i) - gz) as f32);
                let q = [(lx - c as f64) as f32, (ly - rr as f64) as f32, (r.zf(i) - zref) as f32];
                let mut best = f32::NEG_INFINITY;
                let mut hits = vec![];
                for f in &faces {
                    let (va, vb, vc) = (verts[f[0]], verts[f[1]], verts[f[2]]);
                    let (a, b) = (rel(va, vc), rel(vb, vc));
                    let det = b[1] * a[0] - b[0] * a[1];
                    if det == 0.0 {
                        continue;
                    }
                    let ic = whole(vc);
                    let fc = frac(vc);
                    let corner = [(col as i32 - ic[0]) as f32 - fc[0], (row as i32 - ic[1]) as f32 - fc[1]];
                    let w = weights([corner[0] + q[0], corner[1] + q[1]], a, b, 1.0 / det);
                    let m = w[0].min(w[1]).min(w[2]);
                    best = best.max(m);
                    let (a, b, c) = (frac(va), frac(vb), fc);
                    if m >= EDGE {
                        let h = q[2] - (w[0] * a[2] + w[1] * b[2] + w[2] * c[2]);
                        if h <= MAX_HEIGHT {
                            let h = if h <= 0.0 { 0.0 } else { h };
                            emulated = Some(emulated.map_or(h, |e: f32| e.max(h)));
                        }
                        let span = [a, b, c].iter().map(|v| v[2]).fold(f32::MIN, f32::max) - [a, b, c].iter().map(|v| v[2]).fold(f32::MAX, f32::min);
                        hits.push(serde_json::json!({"height": h, "det": det, "min_weight": m, "triangle_z_span_m": span}));
                    }
                }
                let key = cpu_h.unwrap_or(f32::MIN);
                rets.push((key, serde_json::json!({"x": lx, "y": ly, "cpu_height": cpu_h, "cpu_locate": located, "gpu_hits": hits, "best_min_weight": best})));
            }
            let in_cell = rets.len();
            rets.sort_by(|a, b| b.0.total_cmp(&a.0));
            // the returns that decide either value: the highest few, and any the shader treats differently
            let decide = |v: &serde_json::Value| {
                let cpu = v["cpu_height"].as_f64();
                let hits = v["gpu_hits"].as_array().unwrap();
                hits.is_empty() != cpu.is_none() || hits.iter().any(|h| cpu.is_some_and(|c| (h["height"].as_f64().unwrap() - c.max(0.0)).abs() > 0.01))
            };
            let kept: Vec<serde_json::Value> = rets.iter().enumerate().filter(|(j, (_, v))| *j < 3 || decide(v)).take(12).map(|(_, (_, v))| v.clone()).collect();
            serde_json::json!({"col": gc, "row": gr, "chunk": k, "cpu": cpu, "gpu": gpu, "gpu_emulated": emulated, "returns_in_cell": in_cell, "triangles_over_cell": faces.len(), "returns": kept})
        })
        .collect();
    serde_json::Value::Array(rows)
}
