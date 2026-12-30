package expo.modules.mctextocr

import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.TextRecognizer
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

class McTextOcrModule : Module() {
  private val recognizer: TextRecognizer by lazy {
    TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
  }

  override fun definition() = ModuleDefinition {
    Name("McTextOcr")

    OnDestroy {
      runCatching { recognizer.close() }
    }

    // Offline text recognition on a local image file (file:// URI or absolute path).
    // Resolves { text: string, lines: Array<{ text, confidence, left, top, width, height }> }.
    AsyncFunction("recognizeText") { uriString: String, promise: Promise ->
      val ctx = appContext.reactContext
      if (ctx == null) {
        promise.reject("OCR_NO_CONTEXT", "App context is not ready yet.", null)
        return@AsyncFunction
      }
      try {
        val uri = if (uriString.startsWith("file://", true) || uriString.startsWith("content://", true)) {
          Uri.parse(uriString)
        } else {
          Uri.fromFile(File(uriString))
        }
        val image = InputImage.fromFilePath(ctx, uri)
        recognizer.process(image)
          .addOnSuccessListener { result ->
            val rawLines = ArrayList<Map<String, Any?>>()
            for (block in result.textBlocks) {
              for (line in block.lines) {
                val t = line.text.trim()
                if (t.isEmpty()) continue
                val box = line.boundingBox
                val item = HashMap<String, Any?>()
                item["text"] = t
                item["confidence"] = (line.confidence ?: 0f).toDouble()
                item["left"] = box?.left ?: 0
                item["top"] = box?.top ?: 0
                item["width"] = box?.width() ?: 0
                item["height"] = box?.height() ?: 0
                rawLines.add(item)
              }
            }
            // Top-to-bottom, then left-to-right reading order.
            rawLines.sortWith { a, b ->
              val ta = (a["top"] as Int) / 24
              val tb = (b["top"] as Int) / 24
              if (ta != tb) ta.compareTo(tb) else (a["left"] as Int).compareTo(b["left"] as Int)
            }
            val out = HashMap<String, Any?>()
            out["text"] = result.text
            out["lines"] = rawLines
            out["imageWidth"] = image.width
            out["imageHeight"] = image.height
            promise.resolve(out)
          }
          .addOnFailureListener { e ->
            promise.reject("OCR_FAILED", e.message ?: "Could not read text from the photo", e)
          }
      } catch (e: Exception) {
        promise.reject("OCR_ERROR", e.message ?: "Could not open the photo for text recognition", e)
      }
    }
  }
}
