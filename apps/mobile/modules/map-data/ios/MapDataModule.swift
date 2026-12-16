import ExpoModulesCore
import Foundation

public final class MapDataModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PGMapsMapData")

    AsyncFunction("gunzip") { (bytes: Data, stride: Int, bands: Int, keep: [Int]) throws -> Data in
      try MapGzip.decode(bytes, stride: stride, bands: bands, keep: keep)
    }
  }
}
