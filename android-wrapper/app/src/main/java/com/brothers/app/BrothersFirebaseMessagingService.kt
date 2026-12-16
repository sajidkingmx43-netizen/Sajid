package com.brothers.app

import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

class BrothersFirebaseMessagingService : FirebaseMessagingService() {
    companion object {
        private val VALID_ID_REGEX = Regex("^[a-zA-Z0-9_-]{1,128}$")
        private const val DEDUPE_TTL_MS = 5 * 60 * 1000L
        private val recentMessageIds = java.util.concurrent.ConcurrentHashMap<String, Long>()

        private fun isDuplicateMessage(messageId: String): Boolean {
            if (messageId.isEmpty()) return false
            val now = System.currentTimeMillis()
            val iterator = recentMessageIds.entries.iterator()
            while (iterator.hasNext()) {
                val entry = iterator.next()
                if (entry.value <= now) {
                    iterator.remove()
                }
            }
            val existing = recentMessageIds.putIfAbsent(messageId, now + DEDUPE_TTL_MS)
            return existing != null && existing > now
        }
    }

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        // Token is also synced on WebView load / login via MainActivity.fetchAndForwardFcmToken()
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)

        val data = message.data
        // Avoid duplicate notifications when OneSignal's FCM receiver handles this payload
        if (data.containsKey("custom")) {
            return
        }

        val messageId = data["messageId"]?.trim().orEmpty()
        if (isDuplicateMessage(messageId)) {
            return
        }

        val senderId = data["senderId"]?.trim().orEmpty()
        val conversationId = data["conversationId"]?.trim().orEmpty()
        if (!BrothersApplication.activeConversationId.isNullOrEmpty() &&
            BrothersApplication.activeConversationId == conversationId
        ) {
            return
        }

        val groupName = data["groupName"]?.trim().orEmpty()
        val chatTarget = data["chatTarget"]?.trim().takeUnless { it.isNullOrEmpty() }
            ?: if (conversationId.startsWith("grp_")) conversationId else senderId
        val senderName = data["senderName"]?.trim().takeUnless { it.isNullOrEmpty() } ?: "Someone"
        val preview = data["preview"]?.trim().takeUnless { it.isNullOrEmpty() }
            ?: message.notification?.body
            ?: "Sent a new message"
        val title = if (groupName.isNotEmpty()) groupName else "BROTHERS"

        val launchIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_CLEAR_TOP or
                Intent.FLAG_ACTIVITY_SINGLE_TOP
            if (VALID_ID_REGEX.matches(chatTarget)) {
                putExtra(MainActivity.EXTRA_CHAT_SENDER_ID, chatTarget)
            }
        }

        val pendingIntent = PendingIntent.getActivity(
            this,
            chatTarget.hashCode(),
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                android.Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return
        }

        val bodySummary = "$senderName sent you a message: $preview"

        val notification = NotificationCompat.Builder(this, BrothersApplication.MESSAGE_CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle(title)
            .setSubText(if (groupName.isNotEmpty()) "Group Message · BROTHERS" else "New Message · BROTHERS")
            .setContentText(bodySummary)
            .setStyle(NotificationCompat.BigTextStyle().bigText(bodySummary))
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setGroup(if (conversationId.isNotEmpty()) "chat-$conversationId" else "brothers-chat")
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .build()

        val notifId = (messageId.ifEmpty { chatTarget }).hashCode()
        NotificationManagerCompat.from(this).notify(notifId, notification)
    }
}
