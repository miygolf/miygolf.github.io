package com.nusagolf.ngshot

import android.app.AlarmManager
import android.app.Application
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/** One brain and one GPS for the screen and for the service that runs with the arm down. */
open class App : Application(), Body {
    /** What the brain says the screen shows, or null for the first moment. */
    val state = MutableStateFlow<JSONObject?>(null)
    /** Leave the app: the back swipe on the first screen. */
    val exit = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
    /** The brain needs the position and the player has not said yes yet: the screen asks. */
    var askPermission: ((done: () -> Unit) -> Unit)? = null

    private val main = Handler(Looper.getMainLooper())
    private val store by lazy { Store(this) }
    val gps by lazy { Gps(this) }
    val brain by lazy { Brain(assets.open("brain.js").bufferedReader().readText(), this) }

    private var visible = false
    /** Dimmed with the arm down: the app is still on the glass, but nobody reads it. */
    var ambient = false
        set(on) {
            if (field == on) return
            field = on
            looked()
        }

    fun visible(on: Boolean) {
        visible = on
        brain.event("visible", JSONObject().put("on", on))
        looked()
    }

    /** Since when nobody looks, or null while someone does. */
    private var since: Long? = null

    /**
     * Nobody has looked for half an hour: the round is over or forgotten, and the battery is worth more. The alarm is
     * for a watch lying indoors, where no position comes in to notice it by.
     */
    private val forgotten get() = since?.let { SystemClock.elapsedRealtime() - it >= FORGOTTEN } == true
    private val alarm = AlarmManager.OnAlarmListener { track() }

    private fun looked() {
        val looking = visible && !ambient
        gps.calm = !looking
        val alarms = getSystemService(AlarmManager::class.java)
        if (looking) {
            since = null
            alarms.cancel(alarm)
        } else if (since == null) {
            since = SystemClock.elapsedRealtime()
            alarms.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, since!! + FORGOTTEN, "forgotten", alarm, main)
        }
        track()
    }

    /** GPS and service follow the brain: on while there is a hole on screen. */
    fun track() {
        val on = state.value?.optBoolean("track") == true && !forgotten
        if (!on) {
            gps.stop()
            RoundService.stop(this)
        } else if (visible) {
            if (gps.start()) RoundService.start(this, state.value!!.optString("title"))
        }
    }

    // ---- What the brain asks for

    override fun load() = store.all().toString()
    override fun save(rows: JSONArray) = store.save(rows)
    override fun online(): Boolean {
        val c = getSystemService(ConnectivityManager::class.java)
        return c.getNetworkCapabilities(c.activeNetwork)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
    }

    override fun fetch(url: String, method: String, headers: JSONObject, body: String?): Pair<Int, String> {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.requestMethod = method
            c.connectTimeout = 15_000
            c.readTimeout = 40_000
            c.setRequestProperty("User-Agent", "NGShot-WearOS")
            for (k in headers.keys()) c.setRequestProperty(k, headers.getString(k))
            if (body != null) {
                c.doOutput = true
                c.outputStream.use { it.write(body.toByteArray()) }
            }
            val status = c.responseCode
            return status to ((if (status < 400) c.inputStream else c.errorStream)?.use { it.readBytes().decodeToString() } ?: "")
        } finally {
            c.disconnect()
        }
    }

    override fun where(done: (JSONObject) -> Unit) {
        main.post {
            if (gps.roughly) gps.once(done)
            else askPermission?.invoke { gps.once(done) } ?: gps.once(done)
        }
    }

    override fun show(state: JSONObject) {
        val was = this.state.value
        this.state.value = state
        if (was?.optBoolean("track") != state.optBoolean("track") || was.optString("title") != state.optString("title")) main.post(::track)
    }

    override fun tell(kind: String) {
        when (kind) {
            "tick" -> getSystemService(Vibrator::class.java)?.vibrate(VibrationEffect.createPredefined(VibrationEffect.EFFECT_CLICK))
            "exit" -> exit.tryEmit(Unit)
            "gps again" -> main.post { if (gps.allowed) { gps.stop(); track() } else askPermission?.invoke { track() } }
        }
    }

    companion object {
        private const val FORGOTTEN = 30 * 60_000L
        fun of(context: Context) = context.applicationContext as App
    }
}
