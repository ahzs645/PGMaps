//! `--gpu`: every return's height and the highest return per cell on the GPU through wgpu (Vulkan,
//! Metal, DX12 or, with `WGPU_BACKEND=gl` on Linux, OpenGL ES 3.2 through EGL natively; the same WGSL
//! runs on WebGPU in a browser). The CPU still decompresses, reads and buckets the returns and
//! triangulates each chunk's ground with spade, exactly as the CPU path does; the GPU takes the
//! per-return work (`heights.wgsl`).
//!
//! Chunks go to the GPU in batches no larger than the device's storage binding limit. Within a batch
//! cells are numbered chunk by chunk, the returns counted and written in cell order, and one thread
//! per triangle tests the returns of the cells its box touches.

use crate::{ChunkOut, Returns, G, MAX_HEIGHT};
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

/// One chunk's ground TIN in chunk metres (rows downwards), z from the tile's reference.
struct Tin {
    verts: Vec<[f32; 4]>,
    tris: Vec<[u32; 3]>,
}

struct Gpu {
    device: wgpu::Device,
    queue: wgpu::Queue,
    hist: wgpu::ComputePipeline,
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
    // a batch's largest array stays within one storage binding and one buffer, and under 1 GiB
    let limit = limits.max_storage_buffer_binding_size.min(limits.max_buffer_size).min(1 << 30);
    Gpu { device, queue, hist, scatter, heights, limit, adapter: format!("{} ({:?})", info.name, info.backend) }
}

fn dispatch(pass: &mut wgpu::ComputePass, n: usize) {
    let groups = n.div_ceil(64).max(1) as u32;
    let x = groups.min(65_535);
    pass.dispatch_workgroups(x, groups.div_ceil(x), 1);
}

fn read_back(g: &Gpu, src: &wgpu::Buffer, bytes: u64) -> Vec<u32> {
    let staging = g.device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("staging"),
        size: bytes,
        usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let mut enc = g.device.create_command_encoder(&Default::default());
    enc.copy_buffer_to_buffer(src, 0, &staging, 0, bytes);
    g.queue.submit([enc.finish()]);
    let slice = staging.slice(..);
    slice.map_async(wgpu::MapMode::Read, |r| r.expect("map"));
    g.device.poll(wgpu::PollType::wait_indefinitely()).expect("poll");
    let out = bytemuck::cast_slice::<u8, u32>(&slice.get_mapped_range().expect("mapped")).to_vec();
    staging.unmap();
    out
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

pub fn run(r: &Returns, ground_in: &[Vec<u32>], returns_in: &[Vec<u32>], grid: &Grid, t: &mut Vec<(String, f64)>) -> (Vec<ChunkOut>, serde_json::Value) {
    let t0 = Instant::now();
    let g = init();
    t.push(("gpu_init_s".into(), t0.elapsed().as_secs_f64()));

    let nchunks = ground_in.len();
    let cells = grid.chunk_cells;
    let corner = |k: usize| {
        let (cx, cy) = (k % grid.ncx, k / grid.ncx);
        let (c0, r0) = (cx * cells, cy * cells);
        (c0, r0, cells.min(grid.w - c0), cells.min(grid.h - r0))
    };
    // z from the lowest ground return, so f32 holds heights to a few micrometres
    let zref = ground_in.par_iter().flat_map(|v| v.par_iter()).map(|&i| r.z[i as usize] as f64).reduce(|| f64::MAX, f64::min);
    let zref = if zref == f64::MAX { 0.0 } else { zref.floor() };

    // the ground TINs, as the CPU path makes them
    let t0 = Instant::now();
    let tins: Vec<Option<Tin>> = (0..nchunks)
        .into_par_iter()
        .map(|k| {
            if ground_in[k].len() < 3 {
                return None;
            }
            let (c0, r0, _, _) = corner(k);
            let (ox, oy) = (grid.x0 + c0 as f64, grid.y1 - r0 as f64);
            let verts: Vec<G> = ground_in[k].iter().map(|&i| G { p: Point2::new(r.x[i as usize] - ox, r.y[i as usize] - oy), z: r.z[i as usize] as f64 }).collect();
            let tri: DelaunayTriangulation<G> = DelaunayTriangulation::bulk_load(verts).ok()?;
            let verts = tri.vertices().map(|v| [v.position().x as f32, -v.position().y as f32, (v.data().z - zref) as f32, 0.0]).collect();
            let tris = tri
                .inner_faces()
                .map(|f| {
                    let [a, b, c] = f.vertices();
                    [a.fix().index() as u32, b.fix().index() as u32, c.fix().index() as u32]
                })
                .collect();
            Some(Tin { verts, tris })
        })
        .collect();
    t.push(("triangulate_s".into(), t0.elapsed().as_secs_f64()));

    // batches of consecutive chunks, each array within the limit
    let per = |k: usize| -> [u64; 3] {
        let (nv, nt) = tins[k].as_ref().map_or((0, 0), |x| (x.verts.len(), x.tris.len()));
        [returns_in[k].len() as u64 * 16, nv as u64 * 16, nt as u64 * 16]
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

    let (mut prep, mut upload, mut count, mut heights, mut unpack) = (0.0, 0.0, 0.0, 0.0, 0.0);
    let mut triangles = 0usize;
    let mut out: Vec<ChunkOut> = Vec::with_capacity(nchunks);
    for batch in &batches {
        // the batch's arrays
        let t0 = Instant::now();
        let mut table: Vec<[u32; 4]> = vec![];
        let mut base = 0u32;
        for &k in batch {
            let (_, _, cw, ch) = corner(k);
            table.push([cw as u32, ch as u32, base, 0]);
            base += (cw * ch) as u32;
        }
        let ncells = base as usize;
        let mut verts: Vec<[f32; 4]> = vec![];
        let mut tris: Vec<[u32; 4]> = vec![];
        for (slot, &k) in batch.iter().enumerate() {
            if let Some(tin) = &tins[k] {
                let off = verts.len() as u32;
                verts.extend_from_slice(&tin.verts);
                tris.extend(tin.tris.iter().map(|[a, b, c]| [a + off, b + off, c + off, slot as u32]));
            }
        }
        triangles += tris.len();
        let rets: Vec<[u32; 4]> = batch
            .par_iter()
            .enumerate()
            .flat_map_iter(|(slot, &k)| {
                let (c0, r0, cw, ch) = corner(k);
                let (ox, oy) = (grid.x0 + c0 as f64, grid.y1 - r0 as f64);
                let b = table[slot][2];
                let keep = tins[k].is_some();
                returns_in[k].iter().filter(move |_| keep).map(move |&i| {
                    let i = i as usize;
                    let (lx, ly) = (r.x[i] - ox, oy - r.y[i]);
                    // the cell as the CPU path takes it, in f64
                    let col = (lx.floor() as isize).clamp(0, cw as isize - 1) as u32;
                    let row = (ly.floor() as isize).clamp(0, ch as isize - 1) as u32;
                    [(lx as f32).to_bits(), (ly as f32).to_bits(), ((r.z[i] as f64 - zref) as f32).to_bits(), b + row * cw as u32 + col]
                })
            })
            .collect();
        prep += t0.elapsed().as_secs_f64();

        let t0 = Instant::now();
        let params = |n: usize| {
            let p: [u32; 4] = [n as u32, MAX_HEIGHT.to_bits(), 0, 0];
            g.device.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: Some("params"), contents: bytemuck::cast_slice(&p), usage: wgpu::BufferUsages::UNIFORM })
        };
        let (pr, pt) = (params(rets.len()), params(tris.len()));
        let none = wgpu::BufferUsages::empty();
        let b_table = storage(&g, "chunks", bytemuck::cast_slice(&table), none);
        let b_rets = storage(&g, "rets", bytemuck::cast_slice(&rets), none);
        let b_sorted = g.device.create_buffer(&wgpu::BufferDescriptor { label: Some("sorted"), size: (rets.len().max(1) * 16) as u64, usage: wgpu::BufferUsages::STORAGE, mapped_at_creation: false });
        let cells_bytes = ((ncells + 1) * 4) as u64;
        let b_counts = g.device.create_buffer(&wgpu::BufferDescriptor { label: Some("counts"), size: cells_bytes, usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        let b_starts = g.device.create_buffer(&wgpu::BufferDescriptor { label: Some("starts"), size: cells_bytes, usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        let b_verts = storage(&g, "verts", bytemuck::cast_slice(&verts), none);
        let b_tris = storage(&g, "tris", bytemuck::cast_slice(&tris), none);
        let nan = vec![f32::NAN.to_bits(); ncells];
        let b_bem = storage(&g, "bem", bytemuck::cast_slice(&nan), wgpu::BufferUsages::COPY_SRC);
        let b_chm = g.device.create_buffer(&wgpu::BufferDescriptor { label: Some("chm"), size: (ncells * 4) as u64, usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC, mapped_at_creation: false });
        upload += t0.elapsed().as_secs_f64();
        let nrets = rets.len();
        drop(rets);

        // count the returns in each cell; the starts on the CPU
        let t0 = Instant::now();
        let bg_hist = bind(&g, &g.hist, &[(0, &pr), (2, &b_rets), (4, &b_counts)]);
        let mut enc = g.device.create_command_encoder(&Default::default());
        {
            let mut pass = enc.begin_compute_pass(&Default::default());
            pass.set_pipeline(&g.hist);
            pass.set_bind_group(0, &bg_hist, &[]);
            dispatch(&mut pass, nrets);
        }
        g.queue.submit([enc.finish()]);
        let counts = read_back(&g, &b_counts, cells_bytes);
        let mut starts = vec![0u32; ncells + 1];
        for c in 0..ncells {
            starts[c + 1] = starts[c] + counts[c];
        }
        g.queue.write_buffer(&b_starts, 0, bytemuck::cast_slice(&starts));
        g.queue.write_buffer(&b_counts, 0, bytemuck::cast_slice(&starts));
        count += t0.elapsed().as_secs_f64();

        // the returns in cell order, then one thread per triangle
        let t0 = Instant::now();
        let bg_scatter = bind(&g, &g.scatter, &[(0, &pr), (2, &b_rets), (3, &b_sorted), (4, &b_counts)]);
        let bg_heights = bind(&g, &g.heights, &[(0, &pt), (1, &b_table), (3, &b_sorted), (5, &b_starts), (6, &b_verts), (7, &b_tris), (8, &b_bem), (9, &b_chm)]);
        let mut enc = g.device.create_command_encoder(&Default::default());
        {
            let mut pass = enc.begin_compute_pass(&Default::default());
            pass.set_pipeline(&g.scatter);
            pass.set_bind_group(0, &bg_scatter, &[]);
            dispatch(&mut pass, nrets);
        }
        {
            let mut pass = enc.begin_compute_pass(&Default::default());
            pass.set_pipeline(&g.heights);
            pass.set_bind_group(0, &bg_heights, &[]);
            dispatch(&mut pass, tris.len());
        }
        g.queue.submit([enc.finish()]);
        let bem = read_back(&g, &b_bem, (ncells * 4) as u64);
        let chm = read_back(&g, &b_chm, (ncells * 4) as u64);
        heights += t0.elapsed().as_secs_f64();

        let t0 = Instant::now();
        for (slot, &k) in batch.iter().enumerate() {
            let (c0, r0, cw, ch) = corner(k);
            let b = table[slot][2] as usize;
            let n = cw * ch;
            out.push(ChunkOut {
                c0,
                r0,
                cw,
                ch,
                bem: bem[b..b + n].iter().map(|&v| (f32::from_bits(v) as f64 + zref) as f32).collect(),
                chm: chm[b..b + n].iter().map(|&v| if v == 0 { f32::NAN } else { f32::from_bits(v - 1) }).collect(),
                ground: ground_in[k].len(),
                returns: returns_in[k].len(),
                triangulate_s: 0.0,
                heights_s: 0.0,
            });
        }
        unpack += t0.elapsed().as_secs_f64();
    }
    for (k, v) in [("gpu_prepare_s", prep), ("gpu_upload_s", upload), ("gpu_count_s", count), ("gpu_heights_s", heights), ("gpu_unpack_s", unpack)] {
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
