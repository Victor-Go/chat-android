package com.victorgo.chat

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.os.PowerManager
import android.os.SystemClock
import org.json.JSONArray
import org.json.JSONObject

/**
 * What the alerts share between the service, the app and a restart of the phone: the settings the app handed over, and the frames of a
 * call that is ringing while the app is locked (kept in memory only).
 */
object Alerts {
  /** How long a call rings (the web client's ring time). */
  const val RING_MS = 45_000L

  const val ID_MESSAGE = 11

  /** Lights a dark screen for a few seconds, so that a notification can be seen. */
  @Suppress("DEPRECATION")
  fun wake(context: Context) {
    val power = context.getSystemService(PowerManager::class.java)
    if (power.isInteractive) return
    power
        .newWakeLock(
            PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP or PowerManager.ON_AFTER_RELEASE,
            "chat:alert")
        .acquire(3_000)
  }

  private val held = mutableListOf<String>()
  private var callId: String? = null
  private var since = 0L

  fun prefs(context: Context) = context.getSharedPreferences("alerts", Context.MODE_PRIVATE)

  fun clear(context: Context) {
    drop()
    prefs(context).edit().remove("config").remove("since").apply()
    context.getSystemService(NotificationManager::class.java).cancelAll()
  }

  fun enabled(context: Context) = prefs(context).getBoolean("on", true)

  fun config(context: Context): JSONObject? =
      prefs(context).getString("config", null)?.let { runCatching { JSONObject(it) }.getOrNull() }

  /** The registration, or null when this phone has none. */
  fun registration(context: Context): JSONObject? =
      runCatching { JSONObject(KeysModule.stateFile(context).readText()) }.getOrNull()

  /** Listening is for a phone that has a registration still in its term, addresses to go to, and the person's consent. */
  fun possible(context: Context): Boolean {
    val reg = registration(context) ?: return false
    return enabled(context) && config(context) != null && System.currentTimeMillis() < reg.optLong("expiresAt")
  }

  /** Starts the service, or tells the running one what to do. */
  fun send(context: Context, action: String) {
    val intent = Intent(context, AlertService::class.java).setAction(action)
    try {
      if (AlertService.running) context.startService(intent) else context.startForegroundService(intent)
    } catch (e: IllegalStateException) {
      // Android does not let a background app start a service: it starts the next time the app is opened.
      android.util.Log.w("chat.alerts", "not started: ${e.javaClass.simpleName}")
    }
  }

  @Synchronized
  fun ring(id: String, frame: String) {
    if (callId != id) held.clear()
    callId = id
    since = SystemClock.elapsedRealtime()
    held.add(frame)
  }

  @Synchronized
  fun add(id: String, frame: String) {
    if (callId == id && held.size < 64) held.add(frame)
  }

  @Synchronized fun ringing(id: String? = null) = callId != null && (id == null || id == callId)

  @Synchronized
  fun drop() {
    callId = null
    held.clear()
  }

  /** The frames of the call still ringing, for the app to act on. */
  @Synchronized
  fun take(): String {
    val fresh = callId != null && SystemClock.elapsedRealtime() - since < RING_MS
    val out = JSONArray()
    if (fresh) held.forEach { out.put(JSONObject(it)) }
    drop()
    return out.toString()
  }
}
