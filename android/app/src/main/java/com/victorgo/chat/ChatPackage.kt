package com.victorgo.chat

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class ChatPackage : ReactPackage {
  @Deprecated("Deprecated in Java")
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
      listOf(OpaqueModule(context), AudioModule(context), KeysModule(context), ShellModule(context), MediaModule(context), AlertsModule(context), BrowserModule(context), UpdateModule(context), KeySoundModule(context), StoreModule(context))

  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
