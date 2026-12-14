package com.victorgo.chat

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Listens again after the phone has restarted or the app was updated. */
class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
    if (Alerts.possible(context)) Alerts.send(context, AlertService.LISTEN)
  }
}
