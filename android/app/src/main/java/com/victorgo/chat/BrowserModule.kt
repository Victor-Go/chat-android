package com.victorgo.chat

import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.SystemClock
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentDialog
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/** Our own sites, the same rule as isOwnSite() in chat-front/src/chat/links.ts (test/own-sites.test.ts holds the two together). */
private val OWN_HOSTS = listOf("victor-go.github.io")
private val OWN_DOMAINS = listOf("cubicinnovative.com", "waterwoodgames.com")

private fun ownSite(u: Uri): Boolean {
  if (u.scheme != "https" || !u.encodedUserInfo.isNullOrEmpty()) return false
  val h = u.host?.lowercase()?.removeSuffix(".") ?: return false
  return h in OWN_HOSTS || OWN_DOMAINS.any { h == it || h.endsWith(".$it") }
}

/**
 * Shows a page of one of our own sites over the app, so that reading it is not leaving the app (which would lock it). It is a plain
 * WebView: the page is given no way to call into the app, no files, no camera or microphone, and nothing it stores outlives it.
 * A step to any other address closes it and is handed back ("chatBrowserOut"), where the usual warning is shown.
 */
class BrowserModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "ChatBrowser"

  private var dialog: ComponentDialog? = null
  private var touched = 0L

  @ReactMethod
  fun open(url: String, barColor: String, textColor: String, closeLabel: String) {
    val activity = context.currentActivity ?: return
    val address = Uri.parse(url)
    if (!ownSite(address)) return
    activity.runOnUiThread {
      dialog?.dismiss()
      val d = ComponentDialog(activity, android.R.style.Theme_DeviceDefault_DayNight)
      d.requestWindowFeature(android.view.Window.FEATURE_NO_TITLE)
      // Its own window: no screenshots here either.
      if (!BuildConfig.ALLOW_SCREENSHOTS) d.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
      val dp = activity.resources.displayMetrics.density
      val bar = Color.parseColor(barColor)
      val ink = Color.parseColor(textColor)

      // Always in sight, so that it is clear whose page this is.
      val host = TextView(activity).apply {
        text = address.host
        setTextColor(ink)
        textSize = 16f
        maxLines = 1
      }
      val close = TextView(activity).apply {
        text = "✕"
        contentDescription = closeLabel
        setTextColor(ink)
        textSize = 20f
        gravity = Gravity.CENTER
        setOnClickListener { d.dismiss() }
      }
      val top = LinearLayout(activity).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        addView(close, LinearLayout.LayoutParams((52 * dp).toInt(), (52 * dp).toInt()))
        addView(host, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
      }

      val web = WebView(activity)
      forget(web)
      web.settings.apply {
        javaScriptEnabled = true
        domStorageEnabled = true
        allowFileAccess = false
        allowContentAccess = false
        mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        cacheMode = WebSettings.LOAD_NO_CACHE
        setGeolocationEnabled(false)
      }
      web.importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
      // Reading a page is use of the app: the idle lock must hear of it.
      web.setOnTouchListener { _, _ ->
        val now = SystemClock.elapsedRealtime()
        if (now - touched > 5000) {
          touched = now
          context.emitDeviceEvent("chatBrowserTouch", null)
        }
        false
      }
      val leave = { to: Uri ->
        d.dismiss()
        if (to.scheme == "https" || to.scheme == "http") context.emitDeviceEvent("chatBrowserOut", to.toString())
      }
      web.webViewClient = object : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
          if (!request.isForMainFrame || ownSite(request.url)) return false
          if (request.url.scheme == "https" || request.url.scheme == "http") leave(request.url)
          return true // any other kind of address (an app's, a phone number) goes nowhere
        }

        // What the call above is not asked about (a form being sent).
        override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
          val to = Uri.parse(url)
          if (ownSite(to)) host.text = to.host
          else if (url != "about:blank") {
            view.stopLoading()
            leave(to)
          }
        }
      }

      val root = LinearLayout(activity).apply {
        orientation = LinearLayout.VERTICAL
        setBackgroundColor(bar)
        addView(top, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        addView(web, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
      }
      // Clear of the status bar, the navigation bar and the keyboard.
      ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
        val i = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime() or WindowInsetsCompat.Type.displayCutout())
        v.setPadding(i.left, i.top, i.right, i.bottom)
        WindowInsetsCompat.CONSUMED
      }
      d.setContentView(root)
      d.onBackPressedDispatcher.addCallback(d, object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() {
          if (web.canGoBack()) web.goBack() else d.dismiss()
        }
      })
      d.setOnDismissListener {
        forget(web)
        (web.parent as? ViewGroup)?.removeView(web)
        web.destroy()
        if (dialog === d) dialog = null
      }
      dialog = d
      d.show()
      d.window?.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
      web.loadUrl(url)
    }
  }

  /** The app locked, or a call came in: nothing stays over that. */
  @ReactMethod
  fun close() {
    context.currentActivity?.runOnUiThread { dialog?.dismiss() }
  }

  private fun forget(web: WebView) {
    CookieManager.getInstance().removeAllCookies(null)
    WebStorage.getInstance().deleteAllData()
    web.clearCache(true)
  }
}
