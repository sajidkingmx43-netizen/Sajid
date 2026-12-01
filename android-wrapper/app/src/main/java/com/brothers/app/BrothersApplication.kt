package com.brothers.app

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Intent
import android.os.Build
import com.onesignal.OneSignal
import com.onesignal.notifications.INotificationClickEvent
import com.onesignal.notifications.INotificationClickListener

class BrothersApplication : Application() {
    companion object {
        // Replace with your public OneSignal App ID (never put REST API Key in Android app)
        const val ONESIGNAL_APP_ID = "d5fce64c-f522-4d00-86c0-5bd5ebf963cb"
        const val MESSAGE_CHANNEL_ID = "brothers_messages"
        private val VALID_ID_REGEX = Regex("^[a-zA-Z0-9_-]{1,128}$")
    }

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()

        if (ONESIGNAL_APP_ID.isNotBlank() && ONESIGNAL_APP_ID != "YOUR_ONESIGNAL_APP_ID") {
            OneSignal.initWithContext(this, ONESIGNAL_APP_ID)
            OneSignal.Notifications.addClickListener(object : INotificationClickListener {
                override fun onClick(event: INotificationClickEvent) {
                    val data = event.notification.additionalData
                    val senderId = data?.optString("senderId", "")?.trim().orEmpty()
                    if (VALID_ID_REGEX.matches(senderId)) {
                        val intent = Intent(this@BrothersApplication, MainActivity::class.java).apply {
                            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                            putExtra(MainActivity.EXTRA_CHAT_SENDER_ID, senderId)
                        }
                        startActivity(intent)
                    }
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
