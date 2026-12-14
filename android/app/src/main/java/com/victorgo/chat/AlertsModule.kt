package com.victorgo.chat

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/** The app's side of the alerts (AlertService). */
class AlertsModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "ChatAlerts"

  /** Where the server is and the words of the notifications: `{apis, ws, origin, text}`. */
  @ReactMethod
  fun configure(json: String) {
    Alerts.prefs(context).edit().putString("config", json).apply()
  }

  /** `on`: the app is locked, so listen. Off: it has a session of its own. */
  @ReactMethod
  fun listen(on: Boolean) {
    if (!Alerts.possible(context)) return stop()
    Alerts.send(context, if (on) AlertService.LISTEN else AlertService.PAUSE)
  }

  /** Alerts were switched off, or there is nothing to listen with. */
  @ReactMethod
  fun stop() {
    Alerts.drop()
    context.stopService(Intent(context, AlertService::class.java))
  }

  /** The phone's data is being deleted: the addresses, the times and every notification go with it. Only the choice on or off stays. */
  @ReactMethod
  fun forget() {
    stop()
    Alerts.clear(context)
  }

  @ReactMethod
  fun takeCall(promise: Promise) {
    promise.resolve(Alerts.take())
  }

  @ReactMethod
  fun enabled(promise: Promise) {
    promise.resolve(Alerts.enabled(context))
  }

  @ReactMethod
  fun setEnabled(on: Boolean) {
    Alerts.prefs(context).edit().putBoolean("on", on).apply()
    if (!on) stop()
  }

  /** True the first time the app is started after it was installed. */
  @ReactMethod
  fun firstStart(promise: Promise) {
    val prefs = Alerts.prefs(context)
    val first = !prefs.getBoolean("started", false)
    if (first) prefs.edit().putBoolean("started", true).apply()
    promise.resolve(first)
  }

  private fun power() = context.getSystemService(Context.POWER_SERVICE) as PowerManager

  @ReactMethod
  fun batteryExempt(promise: Promise) {
    promise.resolve(power().isIgnoringBatteryOptimizations(context.packageName))
  }

  /** Asks the person to let the app run while the phone sleeps (the app is installed by hand, not from a store). */
  @SuppressLint("BatteryLife")
  @ReactMethod
  fun askBattery() {
    Outside.open = true
    val ask = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${context.packageName}"))
    try {
      context.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (e: Exception) {
      Outside.open = false
    }
  }
}
