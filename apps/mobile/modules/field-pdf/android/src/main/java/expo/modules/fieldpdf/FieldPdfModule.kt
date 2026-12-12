package expo.modules.fieldpdf

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import kotlin.math.abs

private fun local(uri: String): File {
  val path = Uri.parse(uri)
  require(path.scheme == "file")
  return File(requireNotNull(path.path))
}

class FieldPdfModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PGMapsFieldPdf")

    AsyncFunction("render") { source: String, output: String, number: Int, crop: List<Double>, width: Int, height: Int ->
      require(crop.size == 4 && crop.all { it in 0.0..1.0 } && crop[2] > 0 && crop[3] > 0)
      require(crop[0]+crop[2] <= 1.000001 && crop[1]+crop[3] <= 1.000001)
      require(width in 1..4096 && height in 1..4096 && width * height <= 9_000_000)
      ParcelFileDescriptor.open(local(source), ParcelFileDescriptor.MODE_READ_ONLY).use { descriptor ->
        PdfRenderer(descriptor).use { doc ->
          doc.openPage(number - 1).use { page ->
            val w = page.width * crop[2]
            val h = page.height * crop[3]
            require(w > 0 && h > 0 && abs(w / h * height / width - 1) < .01) { "Unexpected PDF page dimensions." }
            val transform = Matrix()
            transform.setScale((width/w).toFloat(), (height/h).toFloat())
            transform.postTranslate((-crop[0]*width/crop[2]).toFloat(), (-crop[1]*height/crop[3]).toFloat())
            val image = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
            try {
              image.eraseColor(Color.WHITE)
              page.render(image, null, transform, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
              local(output).outputStream().use { check(image.compress(Bitmap.CompressFormat.JPEG, 95, it)) }
            } finally {
              image.recycle()
            }
          }
        }
      }
    }
  }
}
