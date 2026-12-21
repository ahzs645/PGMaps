import ExpoModulesCore
import Foundation
#if PGMAPS_NATIVE_TERRAIN
import MapLibre
import UIKit
#endif

public final class MapDataModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PGMapsMapData")

    #if PGMAPS_NATIVE_TERRAIN
    // Set the terrain on the existing map. Its layers, viewport and gestures survive the switch.
    AsyncFunction("setTerrain") { (tag: Int, source: String, exaggeration: Double) -> Bool in
      guard let view = self.mapView(tag), let style = view.style, exaggeration.isFinite, exaggeration >= 0 else { return false }
      if exaggeration > 0 {
        guard style.source(withIdentifier: source) is MLNRasterDEMSource else { return false }
        // At close zoom the hill can be above a sea-level camera.
        view.isCenterClampedToGround = true
        style.terrain = MLNTerrain(sourceIdentifier: source, exaggeration: CGFloat(exaggeration))
        return style.terrain?.sourceIdentifier == source
      } else {
        style.terrain = nil
        view.isCenterClampedToGround = false
      }
      return true
    }.runOnQueue(.main)

    // A source can attach even when its archive cannot supply a single tile.
    AsyncFunction("hasTerrainElevation") { (tag: Int) -> Bool in
      guard let view = self.mapView(tag) else { return false }
      return view.terrainElevation(at: view.centerCoordinate)?.doubleValue.isFinite == true
    }.runOnQueue(.main)

    AsyncFunction("setForest") { (tag: Int, below: String, origin: [Double], instances: Data, atlas: Data, density: Double) -> Bool in
      guard let style = self.mapView(tag)?.style else { return false }
      if let previous = style.layer(withIdentifier: ForestLayer.name) { style.removeLayer(previous) }
      if instances.isEmpty { return true }
      guard let layer = style.layer(withIdentifier: below), origin.count == 2,
            let trees = ForestLayer.make(origin, instances, atlas, density) else { return false }
      style.insertLayer(trees, below: layer)
      return true
    }.runOnQueue(.main)
    #endif

    AsyncFunction("gunzip") { (bytes: Data, stride: Int, bands: Int, keep: [Int]) throws -> Data in
      try MapGzip.decode(bytes, stride: stride, bands: bands, keep: keep)
    }
  }

  #if PGMAPS_NATIVE_TERRAIN
  private func mapView(_ tag: Int) -> MLNMapView? {
    guard let root = appContext?.findView(withTag: tag, ofType: UIView.self) else { return nil }
    func map(in view: UIView) -> MLNMapView? {
      if let map = view as? MLNMapView { return map }
      for child in view.subviews {
        if let found = map(in: child) { return found }
      }
      return nil
    }
    return map(in: root)
  }
  #endif
}
