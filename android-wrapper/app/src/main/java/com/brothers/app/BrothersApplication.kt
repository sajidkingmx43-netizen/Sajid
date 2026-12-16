package com.brothers.app

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Intent
import android.os.Build
import com.onesignal.OneSignal
import com.onesignal.notifications.INotificationClickEvent
import com.onesignal.notifications.INotificationClickListener
import com.onesignal.notifications.INotificationLifecycleListener
import com.onesignal.notifications.INotificationWillDisplayEvent
import org.json.JSONObject

class BrothersApplication : Application() {
    companion object {
        // Public OneSignal App ID (never put REST API Key in Android app)
        const val ONESIGNAL_APP_ID = "d5fce64c-f522-4d00-86c0-5bd5ebf963cb"
        const val MESSAGE_CHANNEL_ID = "brothers_messages"
        private val VALID_ID_REGEX = Regex("^[a-zA-Z0-9_-]{1,128}$")

        @Volatile
        var pendingChatTarget: String? = null

        @Volatile
        var activeConversationId: String? = null

        fun consumePendingChatTarget(): String? {
            val target = pendingChatTarget
            pendingChatTarget = null
            return target
        }

        fun extractTargetFromData(data: JSONObject?): String? {
            if (data == null) return null
            val chatTarget = data.optString("chatTarget", "").trim()
            if (VALID_ID_REGEX.matches(chatTarget)) return chatTarget
            val conversationId = data.optString("conversationId", "").trim()
            if (conversationId.startsWith("grp_") && VALID_ID_REGEX.matches(conversationId)) {
                return conversationId
            }
            val senderId = data.optString("senderId", "").trim()
            if (VALID_ID_REGEX.matches(senderId)) return senderId
            return null
        }
    }

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()

        if (ONESIGNAL_APP_ID.isNotBlank() && ONESIGNAL_APP_ID != "YOUR_ONESIGNAL_APP_ID") {
            OneSignal.initWithContext(this, ONESIGNAL_APP_ID)

            OneSignal.Notifications.addForegroundLifecycleListener(object : INotificationLifecycleListener {
                override fun onWillDisplay(event: INotificationWillDisplayEvent) {
                    val data = event.notification.additionalData
                    val incomingConvId = data?.optString("conversationId", "")?.trim().orEmpty()
                    val currentActive = activeConversationId
                    if (!currentActive.isNullOrEmpty() && currentActive == incomingConvId) {
                        event.preventDefault()
                    }
                }
            })

            OneSignal.Notifications.addClickListener(object : INotificationClickListener {
                override fun onClick(event: INotificationClickEvent) {
                    val target = extractTargetFromData(event.notification.additionalData) ?: return
                    pendingChatTarget = target
                    val intent = Intent(this@BrothersApplication, MainActivity::class.java).apply {
                        flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                            Intent.FLAG_ACTIVITY_CLEAR_TOP or
                            Intent.FLAG_ACTIVITY_SINGLE_TOP
                        putExtra(MainActivity.EXTRA_CHAT_SENDER_ID, target)
                    }
                    startActivity(intent)
                }
            })
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                MESSAGE_CHANNEL_ID,
                "BROTHERS Messages",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Real-time message notifications from BROTHERS"
                enableVibration(true)
            }
            val manager = getSystemService(NotificationManager::class.java)
            manager?.createNotificationChannel(channel)
        }
    }
}
