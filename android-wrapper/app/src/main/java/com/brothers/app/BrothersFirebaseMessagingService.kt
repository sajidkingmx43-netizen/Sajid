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
    }

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        // Token is also synced on WebView load / login via MainActivity.fetchAndForwardFcmToken()
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)

        val data = message.data
        val senderId = data["senderId"]?.trim().orEmpty()
        val senderName = data["senderName"]?.trim().takeUnless { it.isNullOrEmpty() } ?: "নতুন বার্তা"
        val preview = data["preview"]?.trim().takeUnless { it.isNullOrEmpty() }
            ?: message.notification?.body
            ?: "একটি নতুন মেসেজ পাঠিয়েছেন"
        val title = message.notification?.title ?: "BROTHERS"

        val launchIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            if (VALID_ID_REGEX.matches(senderId)) {
                putExtra(MainActivity.EXTRA_CHAT_SENDER_ID, senderId)
            }
        }

        val pendingIntent = PendingIntent.getActivity(
            this,
            senderId.hashCode(),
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

        val notification = NotificationCompat.Builder(this, BrothersApplication.MESSAGE_CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle(title)
            .setSubText("নতুন মেসেজ")
            .setContentText("$senderName আপনাকে মেসেজ পাঠিয়েছেন: $preview")
            .setStyle(NotificationCompat.BigTextStyle().bigText("$senderName আপনাকে মেসেজ পাঠিয়েছেন:\n$preview"))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .build()

        val notifId = (data["messageId"] ?: senderId).hashCode()
        NotificationManagerCompat.from(this).notify(notifId, notification)
    }
}
