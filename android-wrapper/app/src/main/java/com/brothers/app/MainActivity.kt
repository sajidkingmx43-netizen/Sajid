package com.brothers.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationManagerCompat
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
        private const val PREFS_NAME = "brothers_push_prefs"
        private const val KEY_NOTIF_PROMPTED = "notif_permission_prompted"
        private const val KEY_NOTIF_DENIED = "notif_permission_denied"
        // Live published HTTPS BROTHERS web app URL
        private const val APP_BASE_URL = "https://ais-pre-5xi7yag7v4g4u3g7fcchaa-579575187890.asia-southeast1.run.app"
        private val VALID_ID_REGEX = Regex("^[a-zA-Z0-9_-]{1,128}$")
    }

    private lateinit var webView: WebView
    private var cachedFcmToken: String? = null
    private var pendingChatSenderId: String? = null
    private var permissionDialogOpen = false
    private var filePathCallback: ValueCallback<Array<Uri>>? = null

    private val prefs by lazy {
        getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = filePathCallback
        filePathCallback = null
        if (callback == null) return@registerForActivityResult
        val uris = WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
        callback.onReceiveValue(uris)
    }

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        permissionDialogOpen = false
        prefs.edit()
            .putBoolean(KEY_NOTIF_PROMPTED, true)
            .putBoolean(KEY_NOTIF_DENIED, !granted)
            .apply()

        if (granted) {
            CoroutineScope(Dispatchers.Main).launch {
                OneSignal.User.pushSubscription.optIn()
            }
            fetchAndForwardFcmToken()
            dispatchPermissionResultToWeb("granted")
        } else {
            dispatchPermissionResultToWeb("denied")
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
            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(
                    webView: WebView?,
                    filePathCallback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?
                ): Boolean {
                    this@MainActivity.filePathCallback?.onReceiveValue(null)
                    this@MainActivity.filePathCallback = filePathCallback

                    val acceptTypes = fileChooserParams?.acceptTypes
                        ?.filter { it.isNotBlank() }
                        ?.takeIf { it.isNotEmpty() }
                        ?.toTypedArray()

                    val pickIntent = Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = acceptTypes?.firstOrNull() ?: "*/*"
                        if (acceptTypes != null && acceptTypes.size > 1) {
                            putExtra(Intent.EXTRA_MIME_TYPES, acceptTypes)
                        }
                    }

                    return try {
                        val chooser = Intent.createChooser(pickIntent, "ছবি বা ভিডিও নির্বাচন করুন")
                        fileChooserLauncher.launch(chooser)
                        true
                    } catch (_: Exception) {
                        this@MainActivity.filePathCallback = null
                        false
                    }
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

    private fun currentPermissionState(): String {
        val notificationsEnabled = NotificationManagerCompat.from(this).areNotificationsEnabled()
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return if (notificationsEnabled) "granted" else "denied"
        }
        val granted = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
        if (granted && notificationsEnabled) {
            return "granted"
        }
        if (granted && !notificationsEnabled) {
            return "denied"
        }
        val alreadyPrompted = prefs.getBoolean(KEY_NOTIF_PROMPTED, false)
        val wasDenied = prefs.getBoolean(KEY_NOTIF_DENIED, false)
        val canShowRationale = ActivityCompat.shouldShowRequestPermissionRationale(
            this,
            Manifest.permission.POST_NOTIFICATIONS
        )
        if (alreadyPrompted && wasDenied && !canShowRationale) {
            return "denied"
        }
        return "default"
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

    private fun dispatchPermissionResultToWeb(status: String) {
        val quoted = JSONObject.quote(status)
        runOnUiThread {
            webView.evaluateJavascript(
                "window.__brothersOnNativePermissionResult && window.__brothersOnNativePermissionResult($quoted);",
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
        fun getPermissionStatus(): String = currentPermissionState()

        @JavascriptInterface
        fun hasPromptedBefore(): Boolean = prefs.getBoolean(KEY_NOTIF_PROMPTED, false)

        @JavascriptInterface
        fun requestPermission(): String {
            val status = currentPermissionState()
            if (status == "granted") {
                fetchAndForwardFcmToken()
                dispatchPermissionResultToWeb("granted")
                return "granted"
            }
            if (status == "denied") {
                dispatchPermissionResultToWeb("denied")
                return "denied"
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                if (!permissionDialogOpen) {
                    permissionDialogOpen = true
                    runOnUiThread {
                        notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                    }
                }
                return "pending"
            }
            return "denied"
        }

        @JavascriptInterface
        fun openNotificationSettings() {
            runOnUiThread {
                val intent = Intent().apply {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        action = Settings.ACTION_APP_NOTIFICATION_SETTINGS
                        putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
                    } else {
                        action = Settings.ACTION_APPLICATION_DETAILS_SETTINGS
                        data = Uri.fromParts("package", packageName, null)
                    }
                }
                startActivity(intent)
            }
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
