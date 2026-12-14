package com.victorgo.chat

/** rust/opaque, built by scripts/build-rust.mjs. */
object OpaqueNative {
  init {
    System.loadLibrary("chat_opaque")
  }

  @JvmStatic external fun call(op: String, args: String): String
}
