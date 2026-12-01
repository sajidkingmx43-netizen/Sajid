package com.brothers.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import com.google.firebase.messaging.FirebaseMessaging
import com.onesignal.OneSignal
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONObject

class MainActivity : AppCompatActivity() {
    companion object {
        const val EXTRA_CHAT_SENDER_ID = "brothers_chat_sender_id"
        // Live published HTTPS BROTHERS web app URL
        private const val APP_BASE_URL = "https://ais-pre-5xi7yag7v4g4u3g7fcchaa-579575187890.asia-southeast1.run.app"
        private val VALID_ID_REGEX = Regex("^[a-zA-Z0-9_-]{1,128}$")
    }

    private lateinit var webView: WebView
    private var cachedFcmToken: String? = null
    private var pendingChatSenderId: String? = null

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) {
            fetchAndForwardFcmToken()
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.allowFileAccess = false
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            addJavascriptInterface(BrothersAndroidPushBridge(), "BrothersAndroidPush")
            webViewClient = object : WebViewClient() {
                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    pendingChatSenderId?.let { senderId ->
                        dispatchChatDeepLinkToWeb(senderId)
                        pendingChatSenderId = null
                    }
                    cachedFcmToken?.let { token ->
                        forwardFcmTokenToWeb(token)
                    }
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    val uri = request?.url ?: return false
                    val baseHost = Uri.parse(APP_BASE_URL).host
                    if (uri.scheme == "https" && uri.host == baseHost) {
                        return false
                    }
                    return false
                }
            }
        }
        setContentView(webView)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })

        pendingChatSenderId = extractValidSenderId(intent)
        fetchAndForwardFcmToken()

        val initialUrl = pendingChatSenderId?.let {
            "$APP_BASE_URL/?chat=${Uri.encode(it)}"
        } ?: APP_BASE_URL
        webView.loadUrl(initialUrl)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val senderId = extractValidSenderId(intent)
        if (senderId != null) {
            pendingChatSenderId = senderId
            dispatchChatDeepLinkToWeb(senderId)
        }
    }

    private fun extractValidSenderId(intent: Intent?): String? {
        val raw = intent?.getStringExtra(EXTRA_CHAT_SENDER_ID)?.trim() ?: return null
        return if (VALID_ID_REGEX.matches(raw)) raw else null
    }

    private fun fetchAndForwardFcmToken() {
        FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
            if (!token.isNullOrBlank()) {
                cachedFcmToken = token
                forwardFcmTokenToWeb(token)
            }
        }
    }

    private fun forwardFcmTokenToWeb(token: String) {
        val quoted = JSONObject.quote(token)
        runOnUiThread {
            webView.evaluateJavascript(
                "window.__brothersOnNativeFcmToken && window.__brothersOnNativeFcmToken($quoted);",
                null
            )
        }
    }

    private fun dispatchChatDeepLinkToWeb(senderId: String) {
        if (!VALID_ID_REGEX.matches(senderId)) return
        val quoted = JSONObject.quote(senderId)
        runOnUiThread {
            webView.evaluateJavascript(
                "window.__brothersOnNotificationTap && window.__brothersOnNotificationTap($quoted);",
                null
            )
        }
    }

    inner class BrothersAndroidPushBridge {
        @JavascriptInterface
        fun isSupported(): Boolean = true

        @JavascriptInterface
        fun getPlatform(): String = "android"

        @JavascriptInterface
        fun getPermissionStatus(): String {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                return "granted"
            }
            val granted = ContextCompat.checkSelfPermission(
                this@MainActivity,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            return if (granted) "granted" else "default"
        }

        @JavascriptInterface
        fun requestPermission(): String {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                val granted = ContextCompat.checkSelfPermission(
                    this@MainActivity,
                    Manifest.permission.POST_NOTIFICATIONS
                ) == PackageManager.PERMISSION_GRANTED
                if (!granted) {
                    runOnUiThread {
                        notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                    }
                    CoroutineScope(Dispatchers.Main).launch {
                        OneSignal.Notifications.requestPermission(true)
                    }
                    return "default"
                }
            }
            fetchAndForwardFcmToken()
            return "granted"
        }

        @JavascriptInterface
        fun getFcmToken(): String? = cachedFcmToken

        @JavascriptInterface
        fun getOneSignalId(): String? = OneSignal.User.pushSubscription.id

        @JavascriptInterface
        fun setExternalUserId(uid: String) {
            if (VALID_ID_REGEX.matches(uid)) {
                OneSignal.login(uid)
            }
        }

        @JavascriptInterface
        fun clearExternalUserId() {
            OneSignal.logout()
        }

        @JavascriptInterface
        fun setOneSignalUser(uid: String) {
            if (VALID_ID_REGEX.matches(uid)) {
                OneSignal.login(uid)
            }
        }

        @JavascriptInterface
        fun logoutOneSignalUser() {
            OneSignal.logout()
        }
    }
}
