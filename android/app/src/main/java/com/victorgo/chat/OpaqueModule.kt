package com.victorgo.chat

import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class OpaqueModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "ChatOpaque"

  @ReactMethod(isBlockingSynchronousMethod = true)
  fun call(op: String, args: String): String = OpaqueNative.call(op, args)
}
