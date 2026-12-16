package com.victorgo.chat

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import java.util.concurrent.TimeUnit
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject

/**
 * Says that there is a new message or a call while the app is locked (the server's docs/app-unlock.md, section 7b). It holds one socket
 * that is told nothing else, opened with a signature of the phone's key, and only within the term of the registration. Nothing it shows
 * has a name or a text in it.
 */
class AlertService : Service() {
  private val thread = HandlerThread("alerts").apply { start() }
  private val handler = Handler(thread.looper)
  private val client =
      OkHttpClient.Builder().connectTimeout(15, TimeUnit.SECONDS).callTimeout(30, TimeUnit.SECONDS).build()

  private var listening = false
  private var paused = false // the app had a session of its own: what arrived meanwhile is not news
  private var socket: WebSocket? = null
  private var opening = false
  private var round = 0 // which connection is current: the callbacks of an older one are ignored
  private var failures = 0
  private var node = 0
  private var clockOffset = 0L
  private var heard = 0L
  private var asked = 0L

  private val manager by lazy { getSystemService(NotificationManager::class.java) }
  private val text: JSONObject
    get() = Alerts.config(this)?.optJSONObject("text") ?: JSONObject()

  private val retry = Runnable { connect() }
  private val beat =
      object : Runnable {
        override fun run() {
          ping()
          handler.postDelayed(this, PING_MS)
        }
      }
  private val unanswered = Runnable { missed() }

  private val network =
      object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(n: Network) {
          handler.post {
            if (listening) {
              drop()
              connect()
            }
          }
        }
      }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    running = true
    channels()
    getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(network, handler)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    channels() // their names follow the language the app last had
    // Android asks for a notification while the service runs. It is kept apart from the ones that bring news.
    val status =
        Notification.Builder(this, STATUS)
            .setSmallIcon(android.R.drawable.stat_notify_sync_noanim)
            .setGroup(STATUS)
            .setContentTitle(text.optString("on", "Waiting for messages"))
            .setContentIntent(open())
            .setOngoing(true)
            .build()
    if (Build.VERSION.SDK_INT >= 34) startForeground(ID_STATUS, status, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    else startForeground(ID_STATUS, status)
    // Restarted by Android with no intent: the app is not there, so listen.
    val action = intent?.action ?: LISTEN
    handler.post {
      when (action) {
        PAUSE -> {
          listening = false
          paused = true
          manager.cancel(ID_MESSAGE)
          manager.cancel(ID_MISSED)
          manager.cancel(ID_CALL)
          handler.removeCallbacks(unanswered)
          rest()
        }
        IGNORE -> {
          Alerts.drop()
          manager.cancel(ID_CALL)
          handler.removeCallbacks(unanswered)
        }
        WAKE -> if (listening) ping()
        else -> {
          if (paused) seen()
          paused = false
          listening = true
          handler.removeCallbacks(beat)
          handler.postDelayed(beat, PING_MS)
          connect()
        }
      }
      if (listening) alarm()
    }
    return START_STICKY
  }

  override fun onDestroy() {
    running = false
    listening = false
    getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(network)
    handler.post {
      rest()
      manager.cancel(ID_CALL)
      thread.quitSafely()
    }
    super.onDestroy()
  }

  private fun rest() {
    handler.removeCallbacks(retry)
    handler.removeCallbacks(beat)
    getSystemService(AlarmManager::class.java).cancel(wake())
    drop()
  }

  private fun drop() {
    round++
    socket?.cancel()
    socket = null
    opening = false
  }

  /** Over for good: the registration has ended. The app finds out for itself the next time it is opened. */
  private fun finish(expired: Boolean) {
    rest()
    Alerts.drop()
    Alerts.prefs(this).edit().remove("since").apply()
    manager.cancel(ID_MESSAGE)
    manager.cancel(ID_CALL)
    manager.cancel(ID_MISSED)
    if (expired) show(ID_MESSAGE, plain(MESSAGES, text.optString("expired", "Sign in again to get alerts")))
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  private fun later() {
    failures++
    val wait = when (failures) { 1 -> 3_000L; 2 -> 10_000L; 3 -> 30_000L; else -> 120_000L }
    handler.removeCallbacks(retry)
    handler.postDelayed(retry, wait)
  }

  private fun connect() {
    if (!listening || opening || socket != null) return
    val config = Alerts.config(this) ?: return finish(false)
    val reg = Alerts.registration(this) ?: return finish(false)
    if (System.currentTimeMillis() + clockOffset >= reg.optLong("expiresAt")) return finish(true)
    val apis = config.optJSONArray("apis") ?: return
    val sockets = config.optJSONArray("ws") ?: return
    if (apis.length() == 0 || sockets.length() == 0) return
    opening = true
    val awake =
        getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "chat:alerts").apply { acquire(30_000) }
    try {
      val origin = config.optString("origin")
      val answer = ticket(apis.getString(node % apis.length()), origin, reg.getString("deviceId"))
      if (answer == null) {
        node++
        opening = false
        return later()
      }
      val (status, body) = answer
      if (status != 200) {
        opening = false
        val error = body.optJSONObject("error") ?: JSONObject()
        return when (error.optString("code")) {
          "device_revoked" -> finish(error.optString("reason") == "expired")
          "bad_signature" -> finish(false)
          "stale" -> {
            clockOffset = error.optLong("now") - System.currentTimeMillis()
            later()
          }
          else -> later()
        }
      }
      clockOffset = body.optLong("now", System.currentTimeMillis()) - System.currentTimeMillis()
      if (body.optBoolean("pending")) message()
      val url = sockets.getString(node % sockets.length()) + "?ticket=" + body.getString("ticket")
      val request = Request.Builder().url(url).apply { if (origin.isNotEmpty()) header("origin", origin) }.build()
      socket = client.newWebSocket(request, listener(++round))
    } catch (e: Exception) {
      opening = false
      later()
    } finally {
      if (awake.isHeld) awake.release()
    }
  }

  /** The ticket for the socket, or null when the address did not answer. */
  private fun ticket(api: String, origin: String, deviceId: String): Pair<Int, JSONObject>? {
    val at = System.currentTimeMillis() + clockOffset
    val body =
        JSONObject()
            .put("deviceId", deviceId)
            .put("at", at)
            .put("since", Alerts.prefs(this).getLong("since", at))
            .put("signature", KeysModule.signWithPhoneKey("chat-notify-v1\n$deviceId\n$at"))
    val request =
        Request.Builder()
            .url("$api/auth/device/notify")
            .header("x-chat-version", BuildConfig.VERSION_NAME)
            .apply { if (origin.isNotEmpty()) header("origin", origin) }
            .post(body.toString().toRequestBody("application/json".toMediaType()))
            .build()
    return try {
      client.newCall(request).execute().use { it.code to JSONObject(it.body?.string().orEmpty().ifEmpty { "{}" }) }
    } catch (e: Exception) {
      null
    }
  }

  private fun listener(mine: Int) =
      object : WebSocketListener() {
        override fun onOpen(webSocket: WebSocket, response: Response) = current {
          opening = false
          failures = 0
          heard = SystemClock.elapsedRealtime()
          asked = 0
          seen()
        }

        override fun onMessage(webSocket: WebSocket, text: String) = current { frame(text) }

        override fun onClosing(webSocket: WebSocket, code: Int, reason: String) = current { lost() }

        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = current {
          node++
          lost()
        }

        private fun current(work: () -> Unit) {
          handler.post { if (mine == round) work() }
        }
      }

  private fun lost() {
    drop()
    if (listening) later()
  }

  private fun seen() {
    Alerts.prefs(this).edit().putLong("since", System.currentTimeMillis() + clockOffset).apply()
  }

  private fun ping() {
    if (!listening) return
    val live = socket ?: return connect()
    // The last ping had no answer: the connection is dead, whatever it looks like.
    if (asked > 0 && heard < asked && SystemClock.elapsedRealtime() - asked > 10_000) {
      lost()
      return
    }
    asked = SystemClock.elapsedRealtime()
    seen()
    live.send("{\"t\":\"ping\"}")
  }

  private fun frame(raw: String) {
    heard = SystemClock.elapsedRealtime()
    val frame = runCatching { JSONObject(raw) }.getOrNull() ?: return
    when (frame.optString("t")) {
      "hint" -> {
        seen()
        message()
      }
      "bye" -> lost()
      "call" -> {
        val id = frame.optString("id")
        when (frame.optString("op")) {
          "invite" -> {
            Alerts.ring(id, raw)
            ringing()
          }
          "ice" -> Alerts.add(id, raw)
          "end", "remove" -> if (Alerts.ringing(id)) missed()
          "halt" -> if (Alerts.ringing()) missed()
        }
      }
    }
  }

  // ---------- notifications ----------

  private fun channels() {
    manager.createNotificationChannel(
        NotificationChannel(STATUS, text.optString("statusKind", "Status"), NotificationManager.IMPORTANCE_MIN).apply { setShowBadge(false) })
    manager.createNotificationChannel(NotificationChannel(MESSAGES, text.optString("messagesKind", "Messages"), NotificationManager.IMPORTANCE_HIGH))
    manager.createNotificationChannel(
        NotificationChannel(CALLS, text.optString("callsKind", "Calls"), NotificationManager.IMPORTANCE_HIGH).apply {
          setSound(
              RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
              AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).build())
          enableVibration(true)
          vibrationPattern = longArrayOf(0, 800, 800, 800)
        })
  }

  private fun open() =
      PendingIntent.getActivity(
          this, 0, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE)

  private fun plain(channel: String, title: String) =
      Notification.Builder(this, channel)
          .setSmallIcon(android.R.drawable.stat_notify_chat)
          .setContentTitle(title)
          .setContentIntent(open())
          .setAutoCancel(true)
          .build()

  private fun show(id: Int, notification: Notification) {
    manager.notify(id, notification) // without the permission nothing is shown
  }

  private fun message() {
    show(ID_MESSAGE, plain(MESSAGES, text.optString("message", "New message")))
    Alerts.wake(this)
  }

  private fun ringing() {
    val ignore =
        PendingIntent.getService(
            this, 1, Intent(this, AlertService::class.java).setAction(IGNORE), PendingIntent.FLAG_IMMUTABLE)
    val call =
        Notification.Builder(this, CALLS)
            .setSmallIcon(android.R.drawable.stat_sys_phone_call)
            .setContentTitle(text.optString("call", "Incoming call"))
            .setContentText(text.optString("callHint", ""))
            .setCategory(Notification.CATEGORY_CALL)
            .setContentIntent(open())
            .setOngoing(true)
            .setTimeoutAfter(Alerts.RING_MS)
            .addAction(Notification.Action.Builder(null, text.optString("answer", "Answer"), open()).build())
            .addAction(Notification.Action.Builder(null, text.optString("ignore", "Ignore"), ignore).build())
            .build()
    call.flags = call.flags or Notification.FLAG_INSISTENT // rings until it is dealt with or the time is up
    show(ID_CALL, call)
    Alerts.wake(this)
    handler.removeCallbacks(unanswered)
    handler.postDelayed(unanswered, Alerts.RING_MS)
  }

  private fun missed() {
    if (!Alerts.ringing()) return
    Alerts.drop()
    handler.removeCallbacks(unanswered)
    manager.cancel(ID_CALL)
    show(ID_MISSED, plain(MESSAGES, text.optString("missed", "Missed call")))
  }

  // ---------- waking while the phone sleeps ----------

  private fun wake() =
      PendingIntent.getForegroundService(
          this, 2, Intent(this, AlertService::class.java).setAction(WAKE), PendingIntent.FLAG_IMMUTABLE)

  private fun alarm() {
    getSystemService(AlarmManager::class.java)
        .setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + ALARM_MS, wake())
  }

  companion object {
    @Volatile var running = false

    const val LISTEN = "listen"
    const val PAUSE = "pause"
    private const val IGNORE = "ignore"
    private const val WAKE = "wake"
    private const val STATUS = "alerts.status"
    private const val MESSAGES = "alerts.messages"
    private const val CALLS = "alerts.calls"
    private const val ID_STATUS = 10
    private const val ID_MESSAGE = Alerts.ID_MESSAGE
    private const val ID_CALL = 12
    private const val ID_MISSED = 13
    // The server closes a socket that says nothing for ten minutes.
    private const val PING_MS = 4 * 60_000L
    private const val ALARM_MS = 8 * 60_000L
  }
}
