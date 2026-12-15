package com.victorgo.chat

import android.app.Activity
import android.app.Application
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ApplicationInfo
import android.net.Uri
import android.os.Bundle
import android.os.SystemClock
import android.provider.Settings
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * Tells the app when it must lock: the screen went off, or the app left the foreground ("chatLeft"), and came back ("chatBack"). A
 * system screen the app opened itself (a picker) does not count as leaving.
 */
class ShellModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context), LifecycleEventListener {
  override fun getName() = "ChatShell"

  private val screen =
      object : BroadcastReceiver() {
        override fun onReceive(c: Context?, intent: Intent?) {
          // The proximity sensor darkening the screen does not send this: only a real screen off does.
          context.emitDeviceEvent("chatScreenOff", null)
        }
      }

  private val app = context.applicationContext as Application

  /** The activity is no longer visible. A permission question only pauses it, so that never gets here. */
  private val activities =
      object : Application.ActivityLifecycleCallbacks {
        override fun onActivityStopped(activity: Activity) {
          if (!activity.isChangingConfigurations && !Outside.open) context.emitDeviceEvent("chatLeft", null)
        }
        override fun onActivityCreated(activity: Activity, state: Bundle?) {}
        override fun onActivityStarted(activity: Activity) {}
        override fun onActivityResumed(activity: Activity) {}
        override fun onActivityPaused(activity: Activity) {}
        override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) {}
        override fun onActivityDestroyed(activity: Activity) {}
      }

  // Registered as the module is made (the app asks for it as it starts), not in initialize(), which a legacy module may never get.
  init {
    context.addLifecycleEventListener(this)
    context.registerReceiver(screen, IntentFilter(Intent.ACTION_SCREEN_OFF))
    app.registerActivityLifecycleCallbacks(activities)
  }

  override fun invalidate() {
    context.removeLifecycleEventListener(this)
    context.unregisterReceiver(screen)
    app.unregisterActivityLifecycleCallbacks(activities)
    super.invalidate()
  }

  override fun onHostResume() {
    Outside.open = false
    context.emitDeviceEvent("chatBack", null)
  }

  override fun onHostPause() {}

  override fun onHostDestroy() {}

  @ReactMethod
  fun openLink(url: String, promise: Promise) {
    if (!url.startsWith("https://") && !url.startsWith("http://")) return promise.resolve(false)
    try {
      context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      promise.resolve(true)
    } catch (e: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun copy(text: String) {
    val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    clipboard.setPrimaryClip(ClipData.newPlainText("", text))
  }

  @ReactMethod
  fun paste(promise: Promise) {
    val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    promise.resolve(clipboard.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(context)?.toString() ?: "")
  }

  /**
   * How far local time is from UTC at that moment, in milliseconds, in the zone the phone is set to now. The script engine reads the
   * zone once, when the app starts, and the app can stay running for days.
   */
  @ReactMethod(isBlockingSynchronousMethod = true)
  fun utcOffset(ms: Double): Double = java.util.TimeZone.getDefault().getOffset(ms.toLong()).toDouble()

  /** Milliseconds since the phone started, sleep included: an idle time that no clock change can move. */
  @ReactMethod(isBlockingSynchronousMethod = true)
  fun elapsed(): Double = SystemClock.elapsedRealtime().toDouble()

  /** The version this package was built as. */
  @ReactMethod(isBlockingSynchronousMethod = true)
  fun version(): String = BuildConfig.VERSION_NAME

  /**
   * The keyboard in use: its package, and whether it came with the phone (a system app, also one the maker has updated). A keyboard
   * that cannot be looked up is answered as not a system one. Nothing about it is kept or sent anywhere.
   */
  @ReactMethod
  fun inputMethod(promise: Promise) {
    try {
      val id = Settings.Secure.getString(context.contentResolver, Settings.Secure.DEFAULT_INPUT_METHOD)
      if (id.isNullOrEmpty()) return promise.resolve(null)
      val pkg = id.substringBefore('/')
      val system =
          try {
            context.packageManager.getApplicationInfo(pkg, 0).flags and (ApplicationInfo.FLAG_SYSTEM or ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0
          } catch (e: Exception) {
            false
          }
      promise.resolve(Arguments.createMap().apply {
        putString("id", pkg)
        putBoolean("system", system)
      })
    } catch (e: Exception) {
      promise.resolve(null)
    }
  }

  /**
   * Asks the keyboard of the focused text field not to learn from what is typed (IME_FLAG_NO_PERSONALIZED_LEARNING). It is a request:
   * a keyboard that ignores it can not be made to obey. The field is told once, then the keyboard reads its flags again.
   */
  @ReactMethod
  fun privateInput() {
    val activity = context.currentActivity ?: return
    activity.runOnUiThread {
      val view = activity.currentFocus as? EditText ?: return@runOnUiThread
      val wanted = view.imeOptions or EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING
      if (wanted == view.imeOptions) return@runOnUiThread
      view.imeOptions = wanted
      (activity.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager).restartInput(view)
    }
  }

  /** Puts the phone's own keyboard away (the app's own keyboard is not one). */
  @ReactMethod
  fun hideKeyboard() {
    val activity = context.currentActivity ?: return
    activity.runOnUiThread {
      val view = activity.currentFocus ?: activity.window.decorView
      (activity.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager).hideSoftInputFromWindow(view.windowToken, 0)
    }
  }

  @ReactMethod
  fun background() {
    context.currentActivity?.moveTaskToBack(true)
  }
}

/** Set while a system screen this app opened is in front. */
object Outside {
  @Volatile var open = false
}
