package com.victorgo.chat

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import java.io.File
import java.util.concurrent.Executors

/**
 * Where the local data goes (chat-front/src/chat/lockbox): one SQLite file of names and bytes. Everything that reaches it is already
 * encrypted. A write is one transaction, so a process that dies in it leaves the state before or the state after. Binary values cross as
 * base64url without padding.
 */
class StoreModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "ChatStore"

  private val work = Executors.newSingleThreadExecutor()

  private fun b64(bytes: ByteArray) = Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)

  private fun bytes(text: String) = Base64.decode(text, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)

  private fun run(promise: Promise, body: (SQLiteDatabase) -> Any?) {
    work.execute {
      try {
        promise.resolve(body(database(context)))
      } catch (e: Exception) {
        promise.reject("store", e.javaClass.simpleName)
      }
    }
  }

  private fun <T> SQLiteDatabase.atomically(body: () -> T): T {
    beginTransaction()
    try {
      val out = body()
      setTransactionSuccessful()
      return out
    } finally {
      endTransaction()
    }
  }

  private fun SQLiteDatabase.value(key: String): ByteArray? =
      rawQuery("SELECT v FROM data WHERE k = ?", arrayOf(key)).use { if (it.moveToFirst()) it.getBlob(0) else null }

  private fun SQLiteDatabase.put(key: String, value: ByteArray) {
    insertWithOnConflict("data", null, ContentValues().apply {
      put("k", key)
      put("v", value)
    }, SQLiteDatabase.CONFLICT_REPLACE)
  }

  @ReactMethod
  fun get(key: String, promise: Promise) = run(promise) { db -> db.value(key)?.let(::b64) }

  /** Answers [name, value, name, value, …]. */
  @ReactMethod
  fun list(prefix: String, promise: Promise) =
      run(promise) { db ->
        val out = Arguments.createArray()
        db.rawQuery("SELECT k, v FROM data WHERE k >= ? AND k < ? ORDER BY k", arrayOf(prefix, prefix + '￿')).use {
          while (it.moveToNext()) {
            out.pushString(it.getString(0))
            out.pushString(b64(it.getBlob(1)))
          }
        }
        out
      }

  /** `puts` is [name, value, name, value, …]. Refused when the store is not `owner`'s. */
  @ReactMethod
  fun write(owner: String, puts: ReadableArray, deletes: ReadableArray, prefixes: ReadableArray, promise: Promise) =
      run(promise) { db ->
        db.atomically {
          val held = db.value(OWNER)
          check(held != null && held.contentEquals(bytes(owner))) { "another owner" }
          for (i in 0 until prefixes.size()) {
            val p = prefixes.getString(i)!!
            db.delete("data", "k >= ? AND k < ?", arrayOf(p, p + '￿'))
          }
          for (i in 0 until deletes.size()) db.delete("data", "k = ?", arrayOf(deletes.getString(i)!!))
          for (i in 0 until puts.size() step 2) db.put(puts.getString(i)!!, bytes(puts.getString(i + 1)!!))
        }
        null
      }

  @ReactMethod
  fun reset(owner: String, promise: Promise) =
      run(promise) { db ->
        db.atomically {
          db.delete("data", null, null)
          db.put(OWNER, bytes(owner))
        }
        null
      }

  @ReactMethod
  fun wipe(promise: Promise) =
      run(promise) { db ->
        db.delete("data", null, null)
        null
      }

  companion object {
    private const val OWNER = "!owner"
    private var open: SQLiteDatabase? = null

    @Synchronized
    fun database(context: Context): SQLiteDatabase =
        open
            ?: SQLiteDatabase.openDatabase(
                    File(context.noBackupFilesDir, "lockbox.db").path,
                    null,
                    SQLiteDatabase.CREATE_IF_NECESSARY or SQLiteDatabase.ENABLE_WRITE_AHEAD_LOGGING,
                )
                .also {
                  it.rawQuery("PRAGMA secure_delete = ON", null).use { c -> c.moveToFirst() }
                  it.execSQL("CREATE TABLE IF NOT EXISTS data (k TEXT PRIMARY KEY NOT NULL, v BLOB NOT NULL)")
                  open = it
                }
  }
}
