package com.victorgo.chat

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import java.util.concurrent.Executors
import kotlin.concurrent.thread

/**
 * The sound of a call: where it comes out (earpiece, speaker, Bluetooth, wired headset), the screen going dark at the ear, and, for a call
 * relayed by the server, the microphone and the player as 16 kHz mono PCM.
 */
class AudioModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private val main = Handler(Looper.getMainLooper())
  private var proximity: PowerManager.WakeLock? = null
  private var focus: AudioFocusRequest? = null
  private var inCall = false
  private var route = "earpiece"

  @Volatile private var recording: AudioRecord? = null
  private var track: AudioTrack? = null
  private val playing = Executors.newSingleThreadExecutor()

  override fun getName() = "ChatAudio"

  private val devices =
      object : AudioDeviceCallback() {
        // A headset that is plugged in or connects takes the sound; when it goes, the earpiece does.
        override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>) {
          val kind = added.mapNotNull { kindOf(it) }.firstOrNull { it == "wired" || it == "bluetooth" }
          if (inCall && kind != null) use(kind) else report()
        }

        override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>) {
          if (inCall && removed.any { kindOf(it) == route }) use(preferred()) else report()
        }
      }

  private fun kindOf(d: AudioDeviceInfo): String? =
      when (d.type) {
        AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> "earpiece"
        AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "speaker"
        AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLE_HEADSET -> "bluetooth"
        AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET -> "wired"
        else -> null
      }

  private fun available(): List<String> {
    val list =
        if (Build.VERSION.SDK_INT >= 31) audio.availableCommunicationDevices
        else audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).toList()
    return list.mapNotNull { kindOf(it) }.distinct()
  }

  private fun preferred(): String = available().let { a -> listOf("bluetooth", "wired", "earpiece").firstOrNull { it in a } ?: "speaker" }

  @Suppress("DEPRECATION")
  private fun use(kind: String) {
    if (Build.VERSION.SDK_INT >= 31) {
      val device = audio.availableCommunicationDevices.firstOrNull { kindOf(it) == kind }
      if (device != null && audio.setCommunicationDevice(device)) route = kind
    } else {
      // Before Android 12 there is no choosing between the earpiece and a plugged headset: the headset has it.
      if (kind == "bluetooth") {
        audio.startBluetoothSco()
        audio.isBluetoothScoOn = true
      } else {
        audio.isBluetoothScoOn = false
        audio.stopBluetoothSco()
      }
      audio.isSpeakerphoneOn = kind == "speaker"
      route = if (kind == "earpiece" && "wired" in available()) "wired" else kind
    }
    updateProximity()
    report()
  }

  /** The screen goes dark at the ear only while the earpiece is in use. */
  private fun updateProximity() {
    val wanted = inCall && route == "earpiece"
    val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
    if (!power.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) return
    val lock = proximity ?: power.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "chat:proximity").also { proximity = it }
    if (wanted && !lock.isHeld) lock.acquire(4 * 60 * 60 * 1000L)
    if (!wanted && lock.isHeld) lock.release()
  }

  private fun state(): WritableMap =
      Arguments.createMap().apply {
        putBoolean("inCall", inCall)
        putString("route", route)
        putArray("available", Arguments.fromList(available()))
        putBoolean("proximity", proximity?.isHeld == true)
      }

  private fun report() = context.emitDeviceEvent("chatAudioState", state())

  /** Asks for a "chatAudioState" event now. */
  @ReactMethod
  fun refresh() {
    main.post { report() }
  }

  @ReactMethod
  fun startCall() {
    main.post {
      if (inCall) return@post
      inCall = true
      context.startForegroundService(Intent(context, CallService::class.java))
      focus =
          AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
              .setAudioAttributes(voiceAttributes())
              .build()
              .also { audio.requestAudioFocus(it) }
      audio.mode = AudioManager.MODE_IN_COMMUNICATION
      // A screen that times out would lock the app in the middle of a call; at the ear the sensor still darkens it.
      context.currentActivity?.window?.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      audio.registerAudioDeviceCallback(devices, main)
      use(preferred())
    }
  }

  @ReactMethod
  fun setRoute(kind: String) {
    main.post { if (inCall) use(kind) }
  }

  @Suppress("DEPRECATION")
  @ReactMethod
  fun endCall() {
    main.post {
      if (!inCall) return@post
      inCall = false
      stopRelay()
      audio.unregisterAudioDeviceCallback(devices)
      if (Build.VERSION.SDK_INT >= 31) audio.clearCommunicationDevice()
      else {
        audio.stopBluetoothSco()
        audio.isSpeakerphoneOn = false
      }
      audio.mode = AudioManager.MODE_NORMAL
      context.currentActivity?.window?.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      focus?.let { audio.abandonAudioFocusRequest(it) }
      context.stopService(Intent(context, CallService::class.java))
      route = "earpiece"
      updateProximity()
      report()
    }
  }

  private fun voiceAttributes() =
      AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
          .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
          .build()

  /** Sends "chatAudioCapture" events: base64 of 100 ms of 16-bit little-endian samples. */
  @SuppressLint("MissingPermission")
  @ReactMethod
  fun startCapture() {
    if (recording != null) return
    val bytes = RATE / 10 * 2
    val min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
    val record =
        AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(min, bytes * 4))
    if (record.state != AudioRecord.STATE_INITIALIZED) return record.release()
    record.startRecording()
    recording = record
    thread(name = "chat-capture") {
      val piece = ByteArray(bytes)
      while (recording === record) {
        val n = record.read(piece, 0, piece.size)
        if (n <= 0) break
        context.emitDeviceEvent("chatAudioCapture", Base64.encodeToString(piece, 0, n, Base64.NO_WRAP))
      }
      record.release()
    }
  }

  /** Plays one piece (base64 of 16-bit samples) after those before it. */
  @ReactMethod
  fun play(data: String) {
    playing.execute {
      val pcm = Base64.decode(data, Base64.NO_WRAP)
      val out =
          track
              ?: AudioTrack.Builder()
                  .setAudioAttributes(voiceAttributes())
                  .setAudioFormat(AudioFormat.Builder().setSampleRate(RATE).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                  .setBufferSizeInBytes(RATE * 2 / 2)
                  .build()
                  .also {
                    it.play()
                    track = it
                  }
      out.write(pcm, 0, pcm.size)
    }
  }

  @ReactMethod
  fun stopRelay() {
    val record = recording
    recording = null
    record?.stop()
    playing.execute {
      track?.release()
      track = null
    }
  }

  // ---------- recordings and call tones ----------
  private var clip: android.media.MediaPlayer? = null
  private var ringtone: android.media.Ringtone? = null
  private var tones: android.media.ToneGenerator? = null
  private val repeat = object : Runnable {
    override fun run() {
      tones?.startTone(android.media.ToneGenerator.TONE_SUP_RINGTONE, 1000)
      main.postDelayed(this, 4000)
    }
  }

  /** Plays MP3 bytes held in memory; "chatClipEnd" says it stopped by itself. */
  @ReactMethod
  fun playClip(data: String, promise: com.facebook.react.bridge.Promise) {
    main.post {
      stopClipNow()
      try {
        val bytes = Base64.decode(data, Base64.NO_WRAP)
        val player = android.media.MediaPlayer()
        player.setDataSource(
            object : android.media.MediaDataSource() {
              override fun readAt(position: Long, buffer: ByteArray, offset: Int, size: Int): Int {
                if (position >= bytes.size) return -1
                val n = minOf(size.toLong(), bytes.size - position).toInt()
                System.arraycopy(bytes, position.toInt(), buffer, offset, n)
                return n
              }

              override fun getSize() = bytes.size.toLong()

              override fun close() {}
            })
        player.setOnCompletionListener {
          stopClipNow()
          context.emitDeviceEvent("chatClipEnd", null)
        }
        player.prepare()
        player.start()
        clip = player
        promise.resolve(null)
      } catch (e: Exception) {
        promise.reject("unplayable", e.javaClass.simpleName)
      }
    }
  }

  private fun stopClipNow() {
    clip?.release()
    clip = null
  }

  @ReactMethod
  fun stopClip() {
    main.post { stopClipNow() }
  }

  /** "ring" (the phone's ringtone, as the ringer is set), "ringback", "chime" or "none". */
  @ReactMethod
  fun tone(kind: String) {
    main.post {
      ringtone?.stop()
      ringtone = null
      main.removeCallbacks(repeat)
      tones?.release()
      tones = null
      val ringerOn = audio.ringerMode == AudioManager.RINGER_MODE_NORMAL
      try {
        if (kind == "ring" && ringerOn) {
          val uri = android.media.RingtoneManager.getDefaultUri(android.media.RingtoneManager.TYPE_RINGTONE)
          ringtone = android.media.RingtoneManager.getRingtone(context, uri)?.also {
            if (Build.VERSION.SDK_INT >= 28) it.isLooping = true
            it.play()
          }
        } else if (kind == "ringback") {
          tones = android.media.ToneGenerator(AudioManager.STREAM_VOICE_CALL, 60)
          repeat.run()
        } else if (kind == "chime" && ringerOn) {
          tones = android.media.ToneGenerator(AudioManager.STREAM_NOTIFICATION, 60)
          tones?.startTone(android.media.ToneGenerator.TONE_PROP_BEEP, 150)
        }
      } catch (e: RuntimeException) {
        // no tone generator free: the screen still shows the call
      }
    }
  }

  @ReactMethod fun addListener(event: String) {}

  @ReactMethod fun removeListeners(count: Int) {}

  override fun invalidate() {
    endCall()
    super.invalidate()
  }

  private companion object {
    const val RATE = 16_000
  }
}
