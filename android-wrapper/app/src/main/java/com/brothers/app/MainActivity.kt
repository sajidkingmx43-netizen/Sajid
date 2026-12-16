package com.brothers.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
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
        private const val KEY_MIC_PROMPTED = "mic_permission_prompted"
        private const val KEY_MIC_DENIED = "mic_permission_denied"
        private const val KEY_CAM_PROMPTED = "cam_permission_prompted"
        private const val KEY_CAM_DENIED = "cam_permission_denied"

        // Live published HTTPS BROTHERS web app URL
        private const val APP_BASE_URL =
            "https://ais-pre-5xi7yag7v4g4u3g7fcchaa-579575187890.asia-southeast1.run.app"

        private val ALLOWED_APP_HOSTS = setOf(
            "ais-pre-5xi7yag7v4g4u3g7fcchaa-579575187890.asia-southeast1.run.app",
            "ais-dev-5xi7yag7v4g4u3g7fcchaa-579575187890.asia-southeast1.run.app"
        )

        private val VALID_ID_REGEX = Regex("^[a-zA-Z0-9_-]{1,128}$")
    }

    private lateinit var webView: WebView
    private var cachedFcmToken: String? = null
    private var pendingChatSenderId: String? = null
    private var currentWebConversationId: String? = null
    private var permissionDialogOpen = false
    private var mediaPermissionDialogOpen = false
    private var pendingWebPermissionRequest: PermissionRequest? = null
    private var filePathCallback: ValueCallback<Array<Uri>>? = null

    @Volatile
    private var isCurrentOriginTrusted = false

    private val prefs by lazy {
        getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    }

    private fun isTrustedAppOrigin(uri: Uri?): Boolean {
        if (uri == null) return false
        if (!uri.scheme.equals("https", ignoreCase = true)) return false
        val host = uri.host?.lowercase() ?: return false
        return host in ALLOWED_APP_HOSTS
    }

    private fun isAllowedAuthNavigation(uri: Uri?): Boolean {
        if (uri == null) return false
        if (!uri.scheme.equals("https", ignoreCase = true)) return false
        val host = uri.host?.lowercase() ?: return false
        return host in ALLOWED_APP_HOSTS ||
            host == "accounts.google.com" ||
            host == "apis.google.com" ||
            host.endsWith(".firebaseapp.com") ||
            host.endsWith(".web.app")
    }

    private fun syncGrantedPermissionsInPrefs() {
        val editor = prefs.edit()
        var changed = false

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) ==
            PackageManager.PERMISSION_GRANTED &&
            prefs.getBoolean(KEY_MIC_DENIED, false)
        ) {
            editor.putBoolean(KEY_MIC_DENIED, false)
            changed = true
        }

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED &&
            prefs.getBoolean(KEY_CAM_DENIED, false)
        ) {
            editor.putBoolean(KEY_CAM_DENIED, false)
            changed = true
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED &&
                prefs.getBoolean(KEY_NOTIF_DENIED, false)
            ) {
                editor.putBoolean(KEY_NOTIF_DENIED, false)
                changed = true
            }
        }

        if (changed) {
            editor.apply()
        }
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

        if (granted && NotificationManagerCompat.from(this).areNotificationsEnabled()) {
            CoroutineScope(Dispatchers.Main).launch {
                OneSignal.User.pushSubscription.optIn()
            }
            fetchAndForwardFcmToken()
            dispatchPermissionResultToWeb("granted")
        } else {
            dispatchPermissionResultToWeb(currentPermissionState())
        }
    }

    private val micPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        mediaPermissionDialogOpen = false
        prefs.edit()
            .putBoolean(KEY_MIC_PROMPTED, true)
            .putBoolean(KEY_MIC_DENIED, !granted)
            .apply()
        val state = currentMediaPermissionState("microphone")
        dispatchMediaPermissionResultToWeb("microphone", state)
    }

    private val cameraPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        mediaPermissionDialogOpen = false
        prefs.edit()
            .putBoolean(KEY_CAM_PROMPTED, true)
            .putBoolean(KEY_CAM_DENIED, !granted)
            .apply()
        val state = currentMediaPermissionState("camera")
        dispatchMediaPermissionResultToWeb("camera", state)
    }

    private val webPermissionRequestLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        mediaPermissionDialogOpen = false
        val request = pendingWebPermissionRequest
        pendingWebPermissionRequest = null
        if (request == null) return@registerForActivityResult

        if (results.containsKey(Manifest.permission.RECORD_AUDIO)) {
            val micGranted = results[Manifest.permission.RECORD_AUDIO] == true
            prefs.edit()
                .putBoolean(KEY_MIC_PROMPTED, true)
                .putBoolean(KEY_MIC_DENIED, !micGranted)
                .apply()
            dispatchMediaPermissionResultToWeb("microphone", currentMediaPermissionState("microphone"))
        }
        if (results.containsKey(Manifest.permission.CAMERA)) {
            val camGranted = results[Manifest.permission.CAMERA] == true
            prefs.edit()
                .putBoolean(KEY_CAM_PROMPTED, true)
                .putBoolean(KEY_CAM_DENIED, !camGranted)
                .apply()
            dispatchMediaPermissionResultToWeb("camera", currentMediaPermissionState("camera"))
        }

        if (!isTrustedAppOrigin(request.origin)) {
            request.deny()
            return@registerForActivityResult
        }

        val grantedResources = mutableListOf<String>()
        for (resource in request.resources.orEmpty()) {
            when (resource) {
                PermissionRequest.RESOURCE_AUDIO_CAPTURE -> {
                    if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) ==
                        PackageManager.PERMISSION_GRANTED
                    ) {
                        grantedResources.add(resource)
                    }
                }
                PermissionRequest.RESOURCE_VIDEO_CAPTURE -> {
                    if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) ==
                        PackageManager.PERMISSION_GRANTED
                    ) {
                        grantedResources.add(resource)
                    }
                }
            }
        }

        if (grantedResources.isNotEmpty()) {
            request.grant(grantedResources.toTypedArray())
        } else {
            request.deny()
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Never request RECORD_AUDIO, CAMERA, or POST_NOTIFICATIONS at app launch.
        // Runtime permissions are triggered only when the user actually uses those features.
        webView = WebView(this).apply {
            setBackgroundColor(android.graphics.Color.parseColor("#020617"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.allowFileAccess = false
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            addJavascriptInterface(BrothersAndroidPushBridge(), "BrothersAndroidPush")
            addJavascriptInterface(BrothersAndroidMediaBridge(), "BrothersAndroidMedia")
            webViewClient = object : WebViewClient() {
                override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                    super.onPageStarted(view, url, favicon)
                    isCurrentOriginTrusted = isTrustedAppOrigin(url?.let { Uri.parse(it) })
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    isCurrentOriginTrusted = isTrustedAppOrigin(url?.let { Uri.parse(it) })
                    if (!isCurrentOriginTrusted) return

                    val target = pendingChatSenderId ?: BrothersApplication.consumePendingChatTarget()
                    if (target != null) {
                        dispatchChatDeepLinkToWeb(target)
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
                    val uri = request?.url ?: return true
                    val scheme = uri.scheme?.lowercase().orEmpty()
                    if (scheme != "https") {
                        return true
                    }
                    if (isAllowedAuthNavigation(uri)) {
                        return false
                    }
                    // Open external HTTPS links safely outside the privileged app WebView
                    return try {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                        true
                    } catch (_: Exception) {
                        true
                    }
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onPermissionRequest(request: PermissionRequest?) {
                    if (request == null) return
                    runOnUiThread {
                        if (!isTrustedAppOrigin(request.origin)) {
                            request.deny()
                            return@runOnUiThread
                        }

                        val neededAndroidPerms = mutableListOf<String>()
                        val requestedResources = request.resources ?: emptyArray()
                        var hasRecognizedResource = false

                        for (res in requestedResources) {
                            when (res) {
                                PermissionRequest.RESOURCE_AUDIO_CAPTURE -> {
                                    hasRecognizedResource = true
                                    if (ContextCompat.checkSelfPermission(
                                            this@MainActivity,
                                            Manifest.permission.RECORD_AUDIO
                                        ) != PackageManager.PERMISSION_GRANTED
                                    ) {
                                        neededAndroidPerms.add(Manifest.permission.RECORD_AUDIO)
                                    }
                                }
                                PermissionRequest.RESOURCE_VIDEO_CAPTURE -> {
                                    hasRecognizedResource = true
                                    if (ContextCompat.checkSelfPermission(
                                            this@MainActivity,
                                            Manifest.permission.CAMERA
                                        ) != PackageManager.PERMISSION_GRANTED
                                    ) {
                                        neededAndroidPerms.add(Manifest.permission.CAMERA)
                                    }
                                }
                            }
                        }

                        if (!hasRecognizedResource) {
                            request.deny()
                            return@runOnUiThread
                        }

                        if (neededAndroidPerms.isEmpty()) {
                            val grantable = requestedResources.filter {
                                it == PermissionRequest.RESOURCE_AUDIO_CAPTURE ||
                                    it == PermissionRequest.RESOURCE_VIDEO_CAPTURE
                            }
                            if (grantable.isNotEmpty()) {
                                request.grant(grantable.toTypedArray())
                            } else {
                                request.deny()
                            }
                        } else {
                            if (mediaPermissionDialogOpen) {
                                request.deny()
                                return@runOnUiThread
                            }
                            pendingWebPermissionRequest?.deny()
                            pendingWebPermissionRequest = request
                            mediaPermissionDialogOpen = true
                            webPermissionRequestLauncher.launch(neededAndroidPerms.distinct().toTypedArray())
                        }
                    }
                }

                override fun onPermissionRequestCanceled(request: PermissionRequest?) {
                    if (pendingWebPermissionRequest === request) {
                        pendingWebPermissionRequest = null
                    }
                }

                override fun onShowFileChooser(
                    webView: WebView?,
                    filePathCallback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?
                ): Boolean {
                    this@MainActivity.filePathCallback?.onReceiveValue(null)
                    this@MainActivity.filePathCallback = filePathCallback

                    val acceptTypes = fileChooserParams?.acceptTypes
                        ?.flatMap { it.split(",") }
                        ?.map { it.trim() }
                        ?.filter { it.isNotBlank() }
                        ?.distinct()
                        ?.toTypedArray()

                    val pickIntent = Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = if (acceptTypes != null && acceptTypes.size == 1) {
                            acceptTypes[0]
                        } else {
                            "*/*"
                        }
                        if (acceptTypes != null && acceptTypes.size > 1) {
                            putExtra(Intent.EXTRA_MIME_TYPES, acceptTypes)
                        }
                        if (fileChooserParams?.mode == FileChooserParams.MODE_OPEN_MULTIPLE) {
                            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                        }
                    }

                    return try {
                        val chooser = Intent.createChooser(pickIntent, "Select file")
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

        pendingChatSenderId = extractValidSenderId(intent) ?: BrothersApplication.consumePendingChatTarget()
        fetchAndForwardFcmToken()

        val initialUrl = pendingChatSenderId?.let {
            "$APP_BASE_URL/?chat=${Uri.encode(it)}"
        } ?: APP_BASE_URL
        isCurrentOriginTrusted = isTrustedAppOrigin(Uri.parse(initialUrl))
        webView.loadUrl(initialUrl)
    }

    override fun onResume() {
        super.onResume()
        syncGrantedPermissionsInPrefs()
        BrothersApplication.activeConversationId = currentWebConversationId
        val target = BrothersApplication.consumePendingChatTarget()
        if (target != null && isCurrentOriginTrusted) {
            pendingChatSenderId = target
            dispatchChatDeepLinkToWeb(target)
        }
        if (isCurrentOriginTrusted) {
            val notifState = currentPermissionState()
            if (notifState == "granted") {
                fetchAndForwardFcmToken()
            }
            dispatchPermissionResultToWeb(notifState)
            webView.evaluateJavascript(
                "window.__brothersOnAppResumePermissions && window.__brothersOnAppResumePermissions(); window.dispatchEvent(new CustomEvent('brothers:app-resume-permissions'));",
                null
            )
        }
    }

    override fun onPause() {
        super.onPause()
        BrothersApplication.activeConversationId = null
    }

    override fun onDestroy() {
        pendingWebPermissionRequest?.deny()
        pendingWebPermissionRequest = null
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null
        super.onDestroy()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val senderId = extractValidSenderId(intent) ?: BrothersApplication.consumePendingChatTarget()
        if (senderId != null && isCurrentOriginTrusted) {
            pendingChatSenderId = senderId
            dispatchChatDeepLinkToWeb(senderId)
        }
    }

    private fun extractValidSenderId(intent: Intent?): String? {
        val fromExtra = intent?.getStringExtra(EXTRA_CHAT_SENDER_ID)?.trim()
        if (!fromExtra.isNullOrEmpty() && VALID_ID_REGEX.matches(fromExtra)) {
            return fromExtra
        }
        val fromUri = intent?.data?.getQueryParameter("chat")?.trim()
        if (!fromUri.isNullOrEmpty() && VALID_ID_REGEX.matches(fromUri)) {
            return fromUri
        }
        return null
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

    private fun currentMediaPermissionState(kind: String): String {
        val (manifestPerm, promptedKey, deniedKey) = when (kind) {
            "microphone" -> Triple(Manifest.permission.RECORD_AUDIO, KEY_MIC_PROMPTED, KEY_MIC_DENIED)
            "camera" -> Triple(Manifest.permission.CAMERA, KEY_CAM_PROMPTED, KEY_CAM_DENIED)
            else -> return "unsupported"
        }
        val granted = ContextCompat.checkSelfPermission(this, manifestPerm) == PackageManager.PERMISSION_GRANTED
        if (granted) return "granted"

        val alreadyPrompted = prefs.getBoolean(promptedKey, false)
        val wasDenied = prefs.getBoolean(deniedKey, false)
        val canShowRationale = ActivityCompat.shouldShowRequestPermissionRationale(this, manifestPerm)
        if (alreadyPrompted && wasDenied && !canShowRationale) {
            return "permanently_denied"
        }
        if (alreadyPrompted && wasDenied) {
            return "denied"
        }
        return "default"
    }

    private fun launchMediaPermissionRequest(kind: String): String {
        if (!isCurrentOriginTrusted) return "denied"
        val current = currentMediaPermissionState(kind)
        if (current == "granted") {
            dispatchMediaPermissionResultToWeb(kind, "granted")
            return "granted"
        }
        if (current == "permanently_denied") {
            dispatchMediaPermissionResultToWeb(kind, "permanently_denied")
            return "permanently_denied"
        }
        if (mediaPermissionDialogOpen) {
            return "pending"
        }
        mediaPermissionDialogOpen = true
        runOnUiThread {
            when (kind) {
                "microphone" -> micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                "camera" -> cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
                else -> mediaPermissionDialogOpen = false
            }
        }
        return "pending"
    }

    private fun openNativeAppSettingsScreen() {
        if (!isCurrentOriginTrusted) return
        runOnUiThread {
            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.fromParts("package", packageName, null)
            }
            startActivity(intent)
        }
    }

    private fun fetchAndForwardFcmToken() {
        FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
            if (!token.isNullOrBlank()) {
                cachedFcmToken = token
                if (isCurrentOriginTrusted) {
                    forwardFcmTokenToWeb(token)
                }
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
                "window.__brothersOnNativePermissionResult && window.__brothersOnNativePermissionResult($quoted); window.dispatchEvent(new CustomEvent('brothers:native-push-permission', { detail: $quoted }));",
                null
            )
        }
    }

    private fun dispatchMediaPermissionResultToWeb(kind: String, status: String) {
        val qKind = JSONObject.quote(kind)
        val qStatus = JSONObject.quote(status)
        runOnUiThread {
            webView.evaluateJavascript(
                "window.__brothersOnNativeMediaPermissionResult && window.__brothersOnNativeMediaPermissionResult($qKind, $qStatus);",
                null
            )
        }
    }

    private fun dispatchChatDeepLinkToWeb(senderId: String) {
        if (!VALID_ID_REGEX.matches(senderId)) return
        val quoted = JSONObject.quote(senderId)
        runOnUiThread {
            webView.evaluateJavascript(
                "window.__brothersPendingChatTarget = $quoted; if (window.__brothersOnNotificationTap) { window.__brothersOnNotificationTap($quoted); }",
                null
            )
        }
    }

    inner class BrothersAndroidMediaBridge {
        @JavascriptInterface
        fun isSupported(): Boolean = isCurrentOriginTrusted

        @JavascriptInterface
        fun getMediaPermissionState(kind: String): String {
            if (!isCurrentOriginTrusted) return "denied"
            return currentMediaPermissionState(kind.trim().lowercase())
        }

        @JavascriptInterface
        fun requestMediaPermission(kind: String): String {
            if (!isCurrentOriginTrusted) return "denied"
            return launchMediaPermissionRequest(kind.trim().lowercase())
        }

        @JavascriptInterface
        fun openAppSettings() {
            openNativeAppSettingsScreen()
        }
    }

    inner class BrothersAndroidPushBridge {
        @JavascriptInterface
        fun isSupported(): Boolean = isCurrentOriginTrusted

        @JavascriptInterface
        fun getPlatform(): String = "android"

        @JavascriptInterface
        fun getPermissionStatus(): String {
            if (!isCurrentOriginTrusted) return "denied"
            return currentPermissionState()
        }

        @JavascriptInterface
        fun hasPromptedBefore(): Boolean = prefs.getBoolean(KEY_NOTIF_PROMPTED, false)

        @JavascriptInterface
        fun getMediaPermissionState(kind: String): String {
            if (!isCurrentOriginTrusted) return "denied"
            return currentMediaPermissionState(kind.trim().lowercase())
        }

        @JavascriptInterface
        fun requestMediaPermission(kind: String): String {
            if (!isCurrentOriginTrusted) return "denied"
            return launchMediaPermissionRequest(kind.trim().lowercase())
        }

        @JavascriptInterface
        fun openAppSettings() {
            openNativeAppSettingsScreen()
        }

        @JavascriptInterface
        fun setActiveConversation(conversationId: String?) {
            if (!isCurrentOriginTrusted) return
            val cleaned = conversationId?.trim().orEmpty()
            currentWebConversationId = cleaned.takeIf { it.isNotEmpty() && VALID_ID_REGEX.matches(it) }
            BrothersApplication.activeConversationId = currentWebConversationId
        }

        @JavascriptInterface
        fun requestPermission(): String {
            if (!isCurrentOriginTrusted) return "denied"
            val status = currentPermissionState()
            if (status == "granted") {
                CoroutineScope(Dispatchers.Main).launch {
                    OneSignal.User.pushSubscription.optIn()
                }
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
            if (!isCurrentOriginTrusted) return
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
        fun getFcmToken(): String? = if (isCurrentOriginTrusted) cachedFcmToken else null

        @JavascriptInterface
        fun getOneSignalId(): String? =
            if (isCurrentOriginTrusted) OneSignal.User.pushSubscription.id else null

        @JavascriptInterface
        fun setExternalUserId(uid: String) {
            if (!isCurrentOriginTrusted) return
            if (VALID_ID_REGEX.matches(uid)) {
                OneSignal.login(uid)
                if (currentPermissionState() == "granted") {
                    CoroutineScope(Dispatchers.Main).launch {
                        OneSignal.User.pushSubscription.optIn()
                    }
                }
            }
        }

        @JavascriptInterface
        fun clearExternalUserId() {
            if (!isCurrentOriginTrusted) return
            OneSignal.logout()
        }

        @JavascriptInterface
        fun setOneSignalUser(uid: String) {
            if (!isCurrentOriginTrusted) return
            if (VALID_ID_REGEX.matches(uid)) {
                OneSignal.login(uid)
                if (currentPermissionState() == "granted") {
                    CoroutineScope(Dispatchers.Main).launch {
                        OneSignal.User.pushSubscription.optIn()
                    }
                }
            }
        }

        @JavascriptInterface
        fun logoutOneSignalUser() {
            if (!isCurrentOriginTrusted) return
            OneSignal.logout()
        }
    }
}
