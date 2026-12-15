package com.victorgo.chat

import android.media.AudioAttributes
import android.media.SoundPool
import android.os.SystemClock
import android.provider.Settings
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.sin

/**
 * The key sounds of the app's own keyboard: three short clicks made here (a normal key, delete, and the keys that change the
 * keyboard). They are heard only while the phone's "touch sounds" are on, with the volume and the silent mode of the system's
 * own sounds. The clicks are written once into the cache folder as small WAV files.
 */
class KeySoundModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "ChatKeySound"

  private var pool: SoundPool? = null
  private val ids = HashMap<String, Int>()
  private val loaded = HashSet<Int>()
  private var checked = 0L
  private var allowed = true

  /** The system setting "touch sounds", looked at again after two seconds at the earliest. */
  private fun enabled(): Boolean {
    val now = SystemClock.elapsedRealtime()
    if (now - checked > 2000) {
      checked = now
      allowed = try {
        Settings.System.getInt(context.contentResolver, Settings.System.SOUND_EFFECTS_ENABLED, 1) == 1
      } catch (e: Exception) {
        true
      }
    }
    return allowed
  }

  @Synchronized
  private fun load() {
    if (pool != null) return
    val attributes =
        AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
    val p = SoundPool.Builder().setMaxStreams(6).setAudioAttributes(attributes).build()
    p.setOnLoadCompleteListener { _, id, status -> if (status == 0) synchronized(loaded) { loaded.add(id) } }
    for ((kind, spec) in CLICKS) {
      val file = File(context.cacheDir, "key-$kind.wav")
      file.writeBytes(click(spec.first, spec.second))
      ids[kind] = p.load(file.path, 1)
    }
    pool = p
  }

  /** Called as the keyboard appears, so that the first key already sounds. */
  @ReactMethod
  fun prepare() {
    Thread { load() }.start()
  }

  @ReactMethod
  fun play(kind: String) {
    if (!enabled()) return
    val id = ids[kind] ?: return
    if (synchronized(loaded) { id in loaded }) pool?.play(id, 1f, 1f, 1, 0, 1f)
  }

  /** A damped tone with a breath of noise at the start, as a 16-bit mono WAV. */
  private fun click(frequency: Double, millis: Int): ByteArray {
    val rate = 44100
    val n = rate * millis / 1000
    val random = java.util.Random(7)
    val out = ByteBuffer.allocate(44 + n * 2).order(ByteOrder.LITTLE_ENDIAN)
    out.put("RIFF".toByteArray()).putInt(36 + n * 2).put("WAVEfmt ".toByteArray()).putInt(16).putShort(1).putShort(1).putInt(rate).putInt(rate * 2).putShort(2).putShort(16)
    out.put("data".toByteArray()).putInt(n * 2)
    for (i in 0 until n) {
      val t = i / rate.toDouble()
      val tone = sin(2 * PI * frequency * t) * 0.7 + sin(2 * PI * frequency * 2.3 * t) * 0.25
      val noise = (random.nextDouble() * 2 - 1) * exp(-t * 900.0) * 0.5
      val sample = (tone * exp(-t * 180.0) + noise) * 0.55
      out.putShort((sample * 32767).toInt().coerceIn(-32768, 32767).toShort())
    }
    return out.array()
  }

  companion object {
    /** Pitch in hertz and length in milliseconds. */
    val CLICKS = mapOf("key" to (1500.0 to 40), "delete" to (1100.0 to 45), "modifier" to (850.0 to 45))
  }
}
