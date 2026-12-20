#if PGMAPS_NATIVE_TERRAIN
import MapLibre
import MetalKit
import simd

/// Draw the same tree atlas and per-tree records as the GL JS layer. Only the
/// camera and density change during gestures. No view updates cross the bridge.
final class ForestLayer: MLNCustomStyleLayer {
  static let name = "field-standing-trees"
  private var origin = SIMD2<Double>.zero
  private var density = 0.0
  private var vertices: MTLBuffer?
  private var texture: MTLTexture?
  private var pipeline: MTLRenderPipelineState?
  private var depth: MTLDepthStencilState?
  private var count = 0
  private struct Frame {
    var matrix: simd_float4x4
    var scale: SIMD4<Float>
  }

  static func make(_ origin: [Double], _ instances: Data, _ atlas: Data, _ density: Double) -> ForestLayer? {
    guard instances.count.isMultiple(of: 7 * 4), let device = MTLCreateSystemDefaultDevice(),
          let buffer = instances.withUnsafeBytes({ bytes in
            bytes.baseAddress.flatMap { device.makeBuffer(bytes: $0, length: bytes.count) }
          }),
          let image = try? MTKTextureLoader(device: device).newTexture(data: atlas, options: [.SRGB: false])
    else { return nil }
    let layer = ForestLayer(identifier: name)
    layer.origin = SIMD2(origin[0], origin[1])
    layer.density = density
    layer.count = instances.count / (7 * 4)
    layer.vertices = buffer
    layer.texture = image
    return layer
  }

  override func willMove(from mapView: MLNMapView) {
    pipeline = nil
    depth = nil
    vertices = nil
    texture = nil
  }

  private func configure(_ encoder: MTLRenderCommandEncoder, _ pass: MTLRenderPassDescriptor) {
    let device = encoder.device
    do {
      let library = try device.makeLibrary(source: Self.shader, options: nil)
      let desc = MTLRenderPipelineDescriptor()
      desc.vertexFunction = library.makeFunction(name: "tree")
      desc.fragmentFunction = library.makeFunction(name: "shadeTree")
      desc.colorAttachments[0].pixelFormat = pass.colorAttachments[0].texture?.pixelFormat ?? .bgra8Unorm
      desc.depthAttachmentPixelFormat = pass.depthAttachment.texture?.pixelFormat ?? .invalid
      desc.stencilAttachmentPixelFormat = pass.stencilAttachment.texture?.pixelFormat ?? .invalid
      desc.rasterSampleCount = pass.colorAttachments[0].texture?.sampleCount ?? 1
      pipeline = try device.makeRenderPipelineState(descriptor: desc)
      let test = MTLDepthStencilDescriptor()
      test.depthCompareFunction = .lessEqual
      test.isDepthWriteEnabled = true
      depth = device.makeDepthStencilState(descriptor: test)
    } catch {
      NSLog("Field forest layer: %@", error.localizedDescription)
      vertices = nil
    }
  }

  override func draw(in mapView: MLNMapView, with context: MLNStyleLayerDrawingContext) {
    guard let vertices, let texture, let encoder = renderEncoder, let pass = renderPassDesc,
          context.terrainExaggeration > 0 else { return }
    if pipeline == nil { configure(encoder, pass) }
    guard let pipeline, let depth else { return }
    let world = 512.0 * exp2(context.zoomLevel)
    let metres = 40_075_016.7 * cos(context.centerCoordinate.latitude * .pi / 180) / world
    let fraction = min(1, max(0.35, cos(Double(context.pitch) * .pi / 180)) / (density * metres * metres))
    // Apply the Mercator origin in double precision before narrowing to Metal floats.
    let m = context.projectionMatrix
    let x = SIMD4(m.m00, m.m01, m.m02, m.m03)
    let y = SIMD4(m.m10, m.m11, m.m12, m.m13)
    let z = SIMD4(m.m20, m.m21, m.m22, m.m23)
    let t = SIMD4(m.m30, m.m31, m.m32, m.m33) + x * (origin.x * world) + y * (origin.y * world)
    let matrix = simd_float4x4(SIMD4<Float>(x * world), SIMD4<Float>(y * world), SIMD4<Float>(z), SIMD4<Float>(t))
    var frame = Frame(matrix: matrix, scale: SIMD4(Float(context.terrainExaggeration), Float(metres),
      Float(2 / context.size.width), Float(2 / context.size.height)))
    encoder.setRenderPipelineState(pipeline)
    encoder.setDepthStencilState(depth)
    encoder.setCullMode(.none)
    encoder.setVertexBuffer(vertices, offset: 0, index: 0)
    encoder.setVertexBytes(&frame, length: MemoryLayout<Frame>.stride, index: 1)
    encoder.setFragmentTexture(texture, index: 0)
    encoder.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4,
      instanceCount: Int(ceil(Double(count) * fraction)))
  }

  private static let shader = """
  #include <metal_stdlib>
  using namespace metal;
  struct Frame { float4x4 matrix; float4 scale; };
  struct TreeVertex { float4 position [[position]]; float2 uv; };
  vertex TreeVertex tree(uint v [[vertex_id]], uint i [[instance_id]],
                         const device float *trees [[buffer(0)]], constant Frame &frame [[buffer(1)]]) {
    const device float *p = trees + i * 7;
    float2 corner = float2(float(v & 1), float(v >> 1));
    float4 base = frame.matrix * float4(p[0], p[1], p[2] * frame.scale.x, 1);
    float4 middle = base + frame.matrix[2] * (p[3] * 0.6);
    float2 size = max(float2(p[4], p[3]) / frame.scale.y, float2(4.65, 7.5));
    base.xy += (corner - float2(0.5, 0)) * size * frame.scale.zw * base.w;
    base.z = 0.5 * (middle.z / middle.w + 1) * base.w;
    return {base, float2((p[5] + 0.04 + corner.x * 0.92) / 3.0, 1 - corner.y)};
  }
  fragment half4 shadeTree(TreeVertex in [[stage_in]], texture2d<half> atlas [[texture(0)]]) {
    constexpr sampler s(filter::linear, address::clamp_to_edge);
    half4 color = atlas.sample(s, in.uv);
    if (color.a < 0.5h) discard_fragment();
    return half4(color.rgb, 1);
  }
  """
}
#endif
