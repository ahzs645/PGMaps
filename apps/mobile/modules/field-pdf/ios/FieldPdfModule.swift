import ExpoModulesCore
import Foundation
import UIKit

public final class FieldPdfModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PGMapsFieldPdf")

    AsyncFunction("render") { (source: String, output: String, number: Int, crop: [Double], width: Int, height: Int) throws -> Void in
      try autoreleasepool {
        guard let input = URL(string: source), input.isFileURL,
              let destination = URL(string: output), destination.isFileURL,
              let pdf = CGPDFDocument(input as CFURL), pdf.isUnlocked,
              number > 0, number <= pdf.numberOfPages,
              let page = pdf.page(at: number), page.rotationAngle == 0,
              crop.count == 4, crop.allSatisfy({ $0.isFinite && $0 >= 0 && $0 <= 1 }),
              crop[2] > 0, crop[3] > 0, crop[0] + crop[2] <= 1.000001, crop[1] + crop[3] <= 1.000001,
              (1...4096).contains(width), (1...4096).contains(height), width * height <= 9_000_000 else {
          throw NSError(domain: "FieldPdf", code: 1, userInfo: [NSLocalizedDescriptionKey: "Cannot draw this PDF page."])
        }
        let box = page.getBoxRect(.cropBox).intersection(page.getBoxRect(.mediaBox))
        let x = box.minX + crop[0] * box.width
        let y = box.maxY - (crop[1] + crop[3]) * box.height
        let w = crop[2] * box.width, h = crop[3] * box.height
        guard w > 0, h > 0, abs(w / h * Double(height) / Double(width) - 1) < 0.01,
              let ctx = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
        else { throw NSError(domain: "FieldPdf", code: 2, userInfo: [NSLocalizedDescriptionKey: "Unexpected PDF page dimensions."]) }
        ctx.setFillColor(gray: 1, alpha: 1)
        ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
        ctx.scaleBy(x: CGFloat(width) / w, y: CGFloat(height) / h)
        ctx.translateBy(x: -x, y: -y)
        ctx.drawPDFPage(page)
        guard let pixels = ctx.makeImage(), let data = UIImage(cgImage: pixels).jpegData(compressionQuality: 0.95) else {
          throw NSError(domain: "FieldPdf", code: 3, userInfo: [NSLocalizedDescriptionKey: "Cannot save the map image."])
        }
        try data.write(to: destination, options: .atomic)
      }
    }
  }
}
