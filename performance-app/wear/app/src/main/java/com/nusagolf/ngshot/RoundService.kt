package com.nusagolf.ngshot

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.wear.ongoing.OngoingActivity
import androidx.wear.ongoing.Status

/**
 * Keeps the GPS and the app alive between two looks at the watch, and puts the small NGShot mark on the watch face
 * to get back with one tap. Runs only while a hole is open, and ends by itself (App.forgotten).
 */
class RoundService : Service() {
    override fun onBind(intent: Intent?) = null

    override fun onStartCommand(intent: Intent?, flags: Int, id: Int): Int {
        val title = intent?.getStringExtra(TITLE) ?: "NGShot"
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(CHANNEL, "Round in play", NotificationManager.IMPORTANCE_LOW))
        val note = NotificationCompat.Builder(this, CHANNEL).setSmallIcon(R.drawable.ic_mark).setContentTitle("NGShot").setContentText(title)
            .setContentIntent(open).setOngoing(true).setSilent(true).setCategory(NotificationCompat.CATEGORY_WORKOUT)
        OngoingActivity.Builder(this, NOTE, note).setStaticIcon(R.drawable.ic_mark).setTouchIntent(open)
            .setStatus(Status.Builder().addTemplate(title).build()).build().apply(this)
        try {
            startForeground(NOTE, note.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
        } catch (e: Exception) {
            // Not allowed at this moment: the distances still work while the screen is on.
            Log.w("NGShot", "service", e)
            stopSelf()
        }
        up = true
        // Closed again before it was up.
        if (running == null) stopSelf()
        return START_NOT_STICKY
    }

    override fun onTaskRemoved(intent: Intent?) {
        App.of(this).gps.stop()
        stopSelf()
    }

    companion object {
        private const val CHANNEL = "round"
        private const val NOTE = 1
        private const val TITLE = "title"
        private var running: String? = null
        /** Android ends the app when a service is stopped before it could show itself, so `stop` waits for that. */
        private var up = false

        fun start(context: Context, title: String) {
            if (running == title) return
            running = title
            try {
                context.startForegroundService(Intent(context, RoundService::class.java).putExtra(TITLE, title))
            } catch (e: Exception) {
                running = null
                Log.w("NGShot", "service", e)
            }
        }

        fun stop(context: Context) {
            if (running == null) return
            running = null
            if (up) context.stopService(Intent(context, RoundService::class.java))
        }
    }

    override fun onDestroy() {
        running = null
        up = false
    }
}
