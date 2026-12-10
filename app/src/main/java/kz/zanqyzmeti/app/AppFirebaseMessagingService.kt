package kz.zanqyzmeti.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

class AppFirebaseMessagingService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        super.onNewToken(token)
        getSharedPreferences("zanqyzmeti_push", Context.MODE_PRIVATE)
            .edit()
            .putString("pending_fcm_token", token)
            .apply()
        ApiClient.registerPushToken(token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)
        val title = message.notification?.title
            ?: message.data["title"]
            ?: "Заң Қызметі"
        val body = message.notification?.body
            ?: message.data["body"]
            ?: "У вас новое уведомление."

        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Уведомления Заң Қызметі",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Сообщения, заявки и изменения статусов"
            }
            manager.createNotificationChannel(channel)
        }

        val destinationTab = when (message.data["entityType"]) {
            "SERVICE_REQUEST", "SERVICE_PAYMENT" -> "Заявки"
            "COMPLAINT" -> "Жалобы"
            "CONSULTATION_BOOKING" -> "Консультации"
            "CHAMBER_MEMBERSHIP" -> "Палаты"
            else -> "Главная"
        }
        val openApp = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra("destination_tab", destinationTab)
            putExtra("notification_id", message.data["notificationId"])
            putExtra("entity_id", message.data["entityId"])
        }
        val pending = PendingIntent.getActivity(
            this,
            (message.messageId ?: System.currentTimeMillis().toString()).hashCode(),
            openApp,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        val notification = builder
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title.take(120))
            .setContentText(body.take(300))
            .setStyle(Notification.BigTextStyle().bigText(body.take(1500)))
            .setAutoCancel(true)
            .setContentIntent(pending)
            .build()
        manager.notify((message.messageId ?: System.currentTimeMillis().toString()).hashCode(), notification)
    }

    companion object {
        const val CHANNEL_ID = "zanqyzmeti_general"
    }
}
