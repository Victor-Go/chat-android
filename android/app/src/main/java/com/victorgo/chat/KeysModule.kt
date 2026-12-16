package com.victorgo.chat

import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.security.keystore.StrongBoxUnavailableException
import android.util.AtomicFile
import android.util.Base64
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.ProviderException
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.Mac
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * The phone's own keys (Android Keystore, never exported) and the one small file the app keeps: the registration for sign-in with a
 * code. Binary values cross as base64url without padding.
 */
class KeysModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "ChatKeys"

  private fun store() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

  private val file: AtomicFile
    get() = AtomicFile(stateFile(context))

  private fun b64(bytes: ByteArray) = Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)

  private fun bytes(text: String) = Base64.decode(text, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)

  private fun spec(alias: String, purposes: Int, strongBox: Boolean, more: KeyGenParameterSpec.Builder.() -> Unit) =
      KeyGenParameterSpec.Builder(alias, purposes)
          .apply(more)
          .apply { if (strongBox && Build.VERSION.SDK_INT >= 28) setIsStrongBoxBacked(true) }
          .build()

  /** The secure element where the phone has one, else the ordinary hardware keystore. */
  private fun <T> preferStrongBox(make: (Boolean) -> T): T =
      try {
        make(true)
      } catch (e: StrongBoxUnavailableException) {
        make(false)
      } catch (e: ProviderException) {
        make(false)
      }

  /** New keys, replacing any earlier ones. Answers the signing key's public half (SPKI). */
  @ReactMethod
  fun create(promise: Promise) =
      run(promise) {
        val pair = preferStrongBox { strong ->
          KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore")
              .apply {
                initialize(spec(SIGN, KeyProperties.PURPOSE_SIGN, strong) {
                  setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
                  setDigests(KeyProperties.DIGEST_SHA256)
                })
              }
              .generateKeyPair()
        }
        preferStrongBox { strong ->
          KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_HMAC_SHA256, "AndroidKeyStore")
              .apply { init(spec(MAC, KeyProperties.PURPOSE_SIGN, strong) {}) }
              .generateKey()
        }
        preferStrongBox { strong ->
          KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
              .apply {
                init(spec(BOX, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT, strong) {
                  setKeySize(256)
                  setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                  setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                })
              }
              .generateKey()
        }
        b64(pair.public.encoded)
      }

  /** The public half (SPKI) of the signing key there is. */
  @ReactMethod
  fun current(promise: Promise) =
      run(promise) { b64(store().getCertificate(SIGN).publicKey.encoded) }

  @ReactMethod
  fun hmac(data: String, promise: Promise) =
      run(promise) {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(store().getKey(MAC, null) as SecretKey)
        b64(mac.doFinal(bytes(data)))
      }

  /** ECDSA over SHA-256 of the UTF-8 text, DER. */
  @ReactMethod
  fun sign(text: String, promise: Promise) =
      run(promise) {
        signWithPhoneKey(text)
      }

  @ReactMethod
  fun seal(plain: String, promise: Promise) =
      run(promise) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, store().getKey(BOX, null) as SecretKey)
        b64(cipher.iv + cipher.doFinal(bytes(plain)))
      }

  @ReactMethod
  fun open(sealed: String, promise: Promise) =
      run(promise) {
        val data = bytes(sealed)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, store().getKey(BOX, null) as SecretKey, GCMParameterSpec(128, data, 0, 12))
        b64(cipher.doFinal(data, 12, data.size - 12))
      }

  @ReactMethod
  fun readState(promise: Promise) =
      run(promise) { if (file.baseFile.exists()) String(file.readFully(), Charsets.UTF_8) else null }

  @ReactMethod
  fun writeState(json: String, promise: Promise) =
      run(promise) {
        val out = file.startWrite()
        try {
          out.write(json.toByteArray(Charsets.UTF_8))
          file.finishWrite(out)
        } catch (e: Exception) {
          file.failWrite(out)
          throw e
        }
        null
      }

  /** The newest signed address list the app has had. It is public and signed, so it is kept as it is, and `wipe` leaves it. */
  @ReactMethod
  fun readList(promise: Promise) =
      run(promise) {
        val list = AtomicFile(File(context.noBackupFilesDir, "addresses.json"))
        if (list.baseFile.exists()) String(list.readFully(), Charsets.UTF_8) else null
      }

  @ReactMethod
  fun writeList(json: String, promise: Promise) =
      run(promise) {
        val list = AtomicFile(File(context.noBackupFilesDir, "addresses.json"))
        val out = list.startWrite()
        try {
          out.write(json.toByteArray(Charsets.UTF_8))
          list.finishWrite(out)
        } catch (e: Exception) {
          list.failWrite(out)
          throw e
        }
        null
      }

  /**
   * A tag for one thing the app wants to remember about an account without keeping the account: HMAC-SHA256 under a key of its own that
   * never leaves the Keystore. It is made the first time it is asked for. `wipe` leaves it (a new sign-in must not forget what the
   * person said); only `forgetHints` removes it.
   */
  @ReactMethod
  fun hint(data: String, promise: Promise) =
      run(promise) {
        val keys = store()
        if (!keys.containsAlias(HINT)) {
          preferStrongBox { strong ->
            KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_HMAC_SHA256, "AndroidKeyStore")
                .apply { init(spec(HINT, KeyProperties.PURPOSE_SIGN, strong) {}) }
                .generateKey()
          }
        }
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(store().getKey(HINT, null) as SecretKey)
        b64(mac.doFinal(data.toByteArray(Charsets.UTF_8)))
      }

  private fun hints() = AtomicFile(File(context.noBackupFilesDir, "hints.json"))

  @ReactMethod
  fun readHints(promise: Promise) =
      run(promise) { hints().let { if (it.baseFile.exists()) String(it.readFully(), Charsets.UTF_8) else null } }

  @ReactMethod
  fun writeHints(json: String, promise: Promise) =
      run(promise) {
        val file = hints()
        val out = file.startWrite()
        try {
          out.write(json.toByteArray(Charsets.UTF_8))
          file.finishWrite(out)
        } catch (e: Exception) {
          file.failWrite(out)
          throw e
        }
        null
      }

  /** What the hints stood for can not be found again: the file and the key that made the tags. */
  @ReactMethod
  fun forgetHints(promise: Promise) =
      run(promise) {
        hints().delete()
        val keys = store()
        if (keys.containsAlias(HINT)) keys.deleteEntry(HINT)
        null
      }

  /** The file and every key: nothing that was kept can be opened again. */
  @ReactMethod
  fun wipe(promise: Promise) =
      run(promise) {
        file.delete()
        val keys = store()
        for (alias in listOf(SIGN, MAC, BOX)) if (keys.containsAlias(alias)) keys.deleteEntry(alias)
        null
      }

  private fun run(promise: Promise, work: () -> String?) {
    try {
      promise.resolve(work())
    } catch (e: Exception) {
      promise.reject("key_unavailable", e.javaClass.simpleName)
    }
  }

  companion object {
    /** ECDSA with the phone's signing key, for the unlock request and for the ticket of the alerts. */
    fun signWithPhoneKey(text: String): String {
      val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
      val signature = Signature.getInstance("SHA256withECDSA")
      signature.initSign(store.getKey(SIGN, null) as java.security.PrivateKey)
      signature.update(text.toByteArray(Charsets.UTF_8))
      return Base64.encodeToString(signature.sign(), Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
    }

    /** The one file the app keeps (the registration). */
    fun stateFile(context: android.content.Context) = File(context.noBackupFilesDir, "unlock.json")

    const val SIGN = "chat.sign"
    const val MAC = "chat.mac"
    const val BOX = "chat.box"
    const val HINT = "chat.hint"
  }
}
