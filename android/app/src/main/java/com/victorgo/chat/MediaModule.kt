package com.victorgo.chat

import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ImageDecoder
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executors

/**
 * Picks a picture and draws it at a size and quality, which is what a canvas does on the web page: the choice of sizes is the web
 * page's own code. Drawing again drops everything the file carried besides the pixels. Nothing is written to storage.
 *
 * It also picks a file to be sent as it is, and saves a received one to the place the person chooses.
 */
class MediaModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "ChatMedia"

  private var waiting: Promise? = null
  private var picked: Uri? = null
  private var bitmap: Bitmap? = null
  private val work = Executors.newSingleThreadExecutor()
  private var picking: Promise? = null
  private var pickLimit = 0
  private var saving: Promise? = null
  private var saveBytes: ByteArray? = null

  private val listener: ActivityEventListener =
      object : BaseActivityEventListener() {
        override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
          if (requestCode == PICK_FILE) return filePicked(if (resultCode == Activity.RESULT_OK) data?.data else null)
          if (requestCode == SAVE_FILE) return saveTo(if (resultCode == Activity.RESULT_OK) data?.data else null)
          if (requestCode != PICK) return
          val promise = waiting ?: return
          waiting = null
          val uri = data?.data
          if (resultCode != Activity.RESULT_OK || uri == null) return promise.resolve(null)
          picked = uri
          var name = ""
          var size = 0L
          context.contentResolver.query(uri, null, null, null, null)?.use { c ->
            if (c.moveToFirst()) {
              c.getColumnIndex(OpenableColumns.DISPLAY_NAME).takeIf { it >= 0 }?.let { name = c.getString(it) ?: "" }
              c.getColumnIndex(OpenableColumns.SIZE).takeIf { it >= 0 }?.let { size = c.getLong(it) }
            }
          }
          promise.resolve(
              Arguments.createMap().apply {
                putString("type", context.contentResolver.getType(uri) ?: "")
                putString("name", name)
                putDouble("size", size.toDouble())
              })
        }
      }

  init {
    context.addActivityEventListener(listener)
  }

  @ReactMethod
  fun pick(promise: Promise) {
    val activity = context.currentActivity ?: return promise.resolve(null)
    waiting?.resolve(null)
    waiting = promise
    Outside.open = true
    val intent = Intent(Intent.ACTION_GET_CONTENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE)
    activity.startActivityForResult(intent, PICK)
  }

  /**
   * Picks any file. For a picture this phone can read: its name, type and size, and it is held as after `pick`. For anything else: its name,
   * size and (when it is not over `limit` bytes) its bytes as base64. Null when nothing was picked.
   */
  @ReactMethod
  fun pickFile(limit: Double, promise: Promise) {
    val activity = context.currentActivity ?: return promise.resolve(null)
    picking?.resolve(null)
    picking = promise
    pickLimit = limit.toInt()
    Outside.open = true
    val intent = Intent(Intent.ACTION_GET_CONTENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE)
    activity.startActivityForResult(intent, PICK_FILE)
  }

  private fun filePicked(uri: Uri?) {
    val promise = picking ?: return
    picking = null
    if (uri == null) return promise.resolve(null)
    val limit = pickLimit
    work.execute {
      try {
        var name = ""
        var claimed = 0L
        context.contentResolver.query(uri, null, null, null, null)?.use { c ->
          if (c.moveToFirst()) {
            c.getColumnIndex(OpenableColumns.DISPLAY_NAME).takeIf { it >= 0 }?.let { name = c.getString(it) ?: "" }
            c.getColumnIndex(OpenableColumns.SIZE).takeIf { it >= 0 }?.let { claimed = c.getLong(it) }
          }
        }
        // Whether it is a picture is told by its first bytes, not by its name.
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        context.contentResolver.openInputStream(uri)!!.use { BitmapFactory.decodeStream(it, null, bounds) }
        if (bounds.outWidth > 0 && bounds.outHeight > 0) {
          picked = uri
          promise.resolve(
              Arguments.createMap().apply {
                putBoolean("picture", true)
                putString("type", bounds.outMimeType ?: "")
                putString("name", name)
                putDouble("size", claimed.toDouble())
              })
          return@execute
        }
        // The size a provider claims is not relied on: at most one byte more than the limit is read.
        val out = ByteArrayOutputStream()
        context.contentResolver.openInputStream(uri)!!.use { input ->
          val buffer = ByteArray(64 * 1024)
          while (out.size() <= limit) {
            val n = input.read(buffer, 0, minOf(buffer.size, limit + 1 - out.size()))
            if (n < 0) break
            out.write(buffer, 0, n)
          }
        }
        promise.resolve(
            Arguments.createMap().apply {
              putString("name", name)
              putDouble("size", out.size().toDouble())
              if (out.size() <= limit) putString("data", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP))
            })
      } catch (e: Throwable) {
        promise.reject("unreadable", e.javaClass.simpleName)
      }
    }
  }

  /** Asks where to save a received file, then writes it there. False when the person gave up. */
  @ReactMethod
  fun saveFile(name: String, data: String, promise: Promise) {
    val activity = context.currentActivity ?: return promise.resolve(false)
    saving?.resolve(false)
    saving = promise
    saveBytes = Base64.decode(data, Base64.NO_WRAP)
    Outside.open = true
    val intent =
        Intent(Intent.ACTION_CREATE_DOCUMENT)
            .setType("application/octet-stream")
            .addCategory(Intent.CATEGORY_OPENABLE)
            .putExtra(Intent.EXTRA_TITLE, name)
    activity.startActivityForResult(intent, SAVE_FILE)
  }

  private fun saveTo(uri: Uri?) {
    val promise = saving ?: return
    saving = null
    val bytes = saveBytes
    saveBytes = null
    if (uri == null || bytes == null) return promise.resolve(false)
    work.execute {
      try {
        context.contentResolver.openOutputStream(uri, "wt")!!.use { it.write(bytes) }
        promise.resolve(true)
      } catch (e: Throwable) {
        promise.reject("unwritable", e.javaClass.simpleName)
      }
    }
  }

  /** Reads the picked picture, the right way up; answers its size in pixels. */
  @ReactMethod
  fun load(promise: Promise) {
    val uri = picked ?: return promise.reject("unreadable", "nothing picked")
    work.execute {
      try {
        val source = ImageDecoder.createSource(context.contentResolver, uri)
        val image =
            ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
              decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
              // A very large picture is read smaller: it is sent at 1600 pixels at most.
              val longest = maxOf(info.size.width, info.size.height)
              if (longest > 4096) decoder.setTargetSampleSize(longest / 4096 + 1)
            }
        bitmap = image
        promise.resolve(
            Arguments.createMap().apply {
              putInt("width", image.width)
              putInt("height", image.height)
            })
      } catch (e: Throwable) {
        promise.reject("unreadable", e.javaClass.simpleName)
      }
    }
  }

  @ReactMethod
  fun encode(type: String, width: Double, height: Double, quality: Double, promise: Promise) {
    work.execute {
      try {
        val source = bitmap ?: return@execute promise.reject("unreadable", "not loaded")
        val png = type == "image/png"
        val out = Bitmap.createBitmap(width.toInt(), height.toInt(), Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        if (!png) canvas.drawColor(Color.WHITE)
        val paint = android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG)
        canvas.drawBitmap(source, null, android.graphics.Rect(0, 0, width.toInt(), height.toInt()), paint)
        val bytes = ByteArrayOutputStream()
        out.compress(if (png) Bitmap.CompressFormat.PNG else Bitmap.CompressFormat.JPEG, (quality * 100).toInt(), bytes)
        out.recycle()
        promise.resolve(Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP))
      } catch (e: Throwable) {
        promise.reject("unreadable", e.javaClass.simpleName)
      }
    }
  }

  @ReactMethod
  fun release() {
    work.execute {
      bitmap?.recycle()
      bitmap = null
      picked = null
    }
  }

  private companion object {
    const val PICK = 4101
    const val PICK_FILE = 4102
    const val SAVE_FILE = 4103
  }
}
