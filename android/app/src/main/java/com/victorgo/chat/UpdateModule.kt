package com.victorgo.chat

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import org.json.JSONObject

/**
 * Updates of the app itself: asks the release page of the app's repository for the newest version, downloads its package into the
 * app's private folder, checks it, and hands it to the system installer. Nothing is installed without the person's say (the app asks
 * first, and Android shows its own question too). The package must carry the same signature as the app installed now, or it is
 * thrown away; Android would refuse it anyway.
 */
class UpdateModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "ChatUpdate"

  private val dir
    get() = File(context.noBackupFilesDir, "update")

  @Volatile private var cancelled = false

  @Volatile private var working = false

  private fun open(url: String, accept: String): HttpURLConnection =
      (URL(url).openConnection() as HttpURLConnection).apply {
        connectTimeout = 15000
        readTimeout = 30000
        instanceFollowRedirects = true
        setRequestProperty("User-Agent", "chat-update")
        setRequestProperty("Accept", accept)
      }

  /** The newest published version: {version, url, size, sha256}, or null when there is none or it can not be asked. */
  @ReactMethod
  fun latest(promise: Promise) {
    Thread {
          try {
            // What an earlier download left that is no use now (an old version, a half file) goes.
            if (!working) dir.listFiles()?.forEach { if (!valid(it)) it.delete() }
            val c = open(RELEASES, "application/vnd.github+json")
            if (c.responseCode == 404) return@Thread promise.resolve(null)
            if (c.responseCode != 200) return@Thread promise.reject("unreachable", "status ${c.responseCode}")
            val release = JSONObject(c.inputStream.bufferedReader().use { it.readText() })
            val assets = release.getJSONArray("assets")
            for (i in 0 until assets.length()) {
              val asset = assets.getJSONObject(i)
              if (!PACKAGE.matches(asset.optString("name"))) continue
              val url = asset.optString("browser_download_url")
              if (!url.startsWith(DOWNLOADS)) continue
              return@Thread promise.resolve(Arguments.createMap().apply {
                putString("version", release.optString("tag_name").removePrefix("v"))
                putString("url", url)
                putDouble("size", asset.optDouble("size", 0.0))
                putString("sha256", asset.optString("digest").removePrefix("sha256:").takeIf { it.length == 64 })
              })
            }
            promise.resolve(null)
          } catch (e: Exception) {
            promise.reject("unreachable", e)
          }
        }
        .start()
  }

  private fun file(version: String) = File(dir, "chat-$version.apk")

  /** Whether a package of a newer version, signed like this app, is already on the phone. */
  @ReactMethod
  fun ready(version: String, promise: Promise) {
    val apk = file(version)
    val good = version.matches(VERSION) && apk.exists() && valid(apk)
    if (apk.exists() && !good) apk.delete()
    promise.resolve(good)
  }

  /** Starts a download. It ends with "chatUpdateDone" ({ok, cancelled, version}); "chatUpdateProgress" ({done, total}) comes meanwhile. */
  @ReactMethod
  fun download(url: String, size: Double, sha256: String?, version: String, promise: Promise) {
    if (!url.startsWith(DOWNLOADS) || !version.matches(VERSION) || working) return promise.resolve(false)
    working = true
    cancelled = false
    promise.resolve(true)
    Thread {
          var ok = false
          try {
            dir.mkdirs()
            dir.listFiles()?.forEach { it.delete() }
            val part = File(dir, "chat-$version.apk.part")
            val c = open(url, "application/octet-stream")
            if (c.responseCode != 200) throw IllegalStateException("status")
            val total = if (size > 0) size.toLong() else c.contentLengthLong
            val digest = MessageDigest.getInstance("SHA-256")
            var done = 0L
            var last = 0L
            c.inputStream.use { input ->
              part.outputStream().use { out ->
                val buffer = ByteArray(64 * 1024)
                while (true) {
                  if (cancelled) throw InterruptedException()
                  val n = input.read(buffer)
                  if (n < 0) break
                  out.write(buffer, 0, n)
                  digest.update(buffer, 0, n)
                  done += n
                  val now = System.currentTimeMillis()
                  if (now - last > 250) {
                    last = now
                    context.emitDeviceEvent("chatUpdateProgress", Arguments.createMap().apply {
                      putDouble("done", done.toDouble())
                      putDouble("total", total.toDouble())
                    })
                  }
                }
              }
            }
            if (total > 0 && done != total) throw IllegalStateException("size")
            val sum = digest.digest().joinToString("") { "%02x".format(it) }
            if (sha256 != null && sum != sha256.lowercase()) throw IllegalStateException("digest")
            val finished = file(version)
            if (!part.renameTo(finished) || !valid(finished)) {
              finished.delete()
              throw IllegalStateException("package")
            }
            ok = true
          } catch (e: Exception) {
            dir.listFiles()?.filter { it.name.endsWith(".part") }?.forEach { it.delete() }
          } finally {
            working = false
            context.emitDeviceEvent("chatUpdateDone", Arguments.createMap().apply {
              putBoolean("ok", ok)
              putBoolean("cancelled", cancelled)
              putString("version", version)
            })
          }
        }
        .start()
  }

  @ReactMethod
  fun cancel() {
    cancelled = true
  }

  /** Same application, a newer version, and the signature of the app installed now. */
  private fun valid(file: File): Boolean =
      try {
        val pm = context.packageManager
        val theirs = pm.getPackageArchiveInfo(file.path, PackageManager.GET_SIGNING_CERTIFICATES)
        val mine = pm.getPackageInfo(context.packageName, PackageManager.GET_SIGNING_CERTIFICATES)
        theirs != null &&
            theirs.packageName == context.packageName &&
            theirs.longVersionCode > mine.longVersionCode &&
            theirs.signingInfo != null &&
            mine.signingInfo != null &&
            theirs.signingInfo!!.apkContentsSigners.toSet() == mine.signingInfo!!.apkContentsSigners.toSet()
      } catch (e: Exception) {
        false
      }

  /**
   * Hands a downloaded package to the system installer. Answers "permission" when the person has first to allow this app to install
   * apps (the settings page is opened), "missing" when there is no good package, "started" when the installer has it, else "failed".
   * The system asks its own question unless it is sure the person meant it.
   */
  @ReactMethod
  fun install(version: String, promise: Promise) {
    val apk = file(version)
    if (!version.matches(VERSION) || !apk.exists() || !valid(apk)) return promise.resolve("missing")
    if (!context.packageManager.canRequestPackageInstalls()) {
      Outside.open = true
      context.startActivity(
          Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      return promise.resolve("permission")
    }
    Thread {
          try {
            val installer = context.packageManager.packageInstaller
            val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
            params.setAppPackageName(context.packageName)
            if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
            val id = installer.createSession(params)
            val receiver =
                object : BroadcastReceiver() {
                  override fun onReceive(c: Context, intent: Intent) {
                    val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
                    if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                      @Suppress("DEPRECATION")
                      val question =
                          if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
                          else intent.getParcelableExtra(Intent.EXTRA_INTENT)
                      if (question != null) {
                        Outside.open = true
                        c.startActivity(question.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                      }
                      return
                    }
                    try {
                      c.unregisterReceiver(this)
                    } catch (e: Exception) {}
                    // A success ends this process with the old version; only a failure is heard.
                    context.emitDeviceEvent("chatUpdateInstall", Arguments.createMap().apply { putBoolean("ok", status == PackageInstaller.STATUS_SUCCESS) })
                  }
                }
            ContextCompat.registerReceiver(context, receiver, IntentFilter(RESULT), ContextCompat.RECEIVER_NOT_EXPORTED)
            installer.openSession(id).use { session ->
              apk.inputStream().use { input ->
                session.openWrite("chat", 0, apk.length()).use { out ->
                  input.copyTo(out)
                  session.fsync(out)
                }
              }
              val pending =
                  PendingIntent.getBroadcast(context, id, Intent(RESULT).setPackage(context.packageName), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE)
              session.commit(pending.intentSender)
            }
            promise.resolve("started")
          } catch (e: Exception) {
            promise.resolve("failed")
          }
        }
        .start()
  }

  companion object {
    /** The release page of this app's repository: it answers with the newest published release and its files. */
    const val RELEASES = "https://api.github.com/repos/Victor-Go/chat-android/releases/latest"

    /** The only place a package is taken from. */
    const val DOWNLOADS = "https://github.com/Victor-Go/chat-android/releases/download/"

    const val RESULT = "com.victorgo.chat.UPDATE_RESULT"
    val PACKAGE = Regex("^chat-v?\\d+\\.\\d+\\.\\d+\\.apk$")
    val VERSION = Regex("^\\d+\\.\\d+\\.\\d+$")
  }
}
