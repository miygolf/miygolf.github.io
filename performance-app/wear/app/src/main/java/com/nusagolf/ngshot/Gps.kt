package com.nusagolf.ngshot

import android.Manifest.permission.ACCESS_COARSE_LOCATION
import android.Manifest.permission.ACCESS_FINE_LOCATION
import android.annotation.SuppressLint
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.location.LocationManager.FUSED_PROVIDER
import android.location.LocationManager.GPS_PROVIDER
import android.location.LocationManager.NETWORK_PROVIDER
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import org.json.JSONObject

/** The watch's own GPS, once a second while someone looks and slower with the arm down. Nothing is ever estimated here. */
@SuppressLint("MissingPermission") // `allowed` is asked first, everywhere.
class Gps(private val app: App) {
    private val manager = app.getSystemService(LocationManager::class.java)
    private val main = Looper.getMainLooper()
    private var running: LocationListener? = null

    val roughly get() = app.checkSelfPermission(ACCESS_COARSE_LOCATION) == PERMISSION_GRANTED
    val allowed get() = app.checkSelfPermission(ACCESS_FINE_LOCATION) == PERMISSION_GRANTED

    /** Arm down: a position every five seconds is enough to be right when it comes up again. */
    var calm = false
        set(on) {
            if (field == on) return
            field = on
            if (running != null) {
                stop()
                start()
            }
        }

    /** False when it cannot run; the brain knows why. */
    fun start(): Boolean {
        if (running != null) return true
        if (!allowed) return no("denied")
        val has = manager.allProviders
        // A few watches have no GPS of their own and use the phone's.
        val from = if (GPS_PROVIDER in has) GPS_PROVIDER else if (FUSED_PROVIDER in has) FUSED_PROVIDER else return no("unavailable")
        val listen = object : LocationListener {
            override fun onLocationChanged(l: Location) {
                app.brain.event("fix", JSONObject().put("lat", l.latitude).put("lng", l.longitude).put("accuracy", if (l.hasAccuracy()) l.accuracy.toDouble() else 999.0).put("at", timeOf(l)))
                app.track()
            }
            override fun onProviderDisabled(provider: String) { no("denied") }
            override fun onProviderEnabled(provider: String) { app.brain.event("looking") }
        }
        running = listen
        app.brain.event("looking")
        manager.requestLocationUpdates(from, if (calm) 5000L else 1000L, 0f, listen, main)
        if (!manager.isLocationEnabled) no("denied")
        return true
    }

    fun stop() {
        running?.let(manager::removeUpdates)
        running = null
    }

    private fun no(why: String): Boolean {
        app.brain.event("nofix", JSONObject().put("why", why))
        return false
    }

    /** By the watch's own clock: the time inside a position comes from the satellites and may differ. */
    private fun timeOf(l: Location) = System.currentTimeMillis() - (SystemClock.elapsedRealtimeNanos() - l.elapsedRealtimeNanos) / 1_000_000

    /** One quick position for the courses nearby. It may be rough. */
    fun once(done: (JSONObject) -> Unit) {
        if (!roughly || !manager.isLocationEnabled) return done(JSONObject().put("error", "Location is off. Allow it for NGShot in the watch's settings, then try again."))
        val from = listOf(FUSED_PROVIDER, NETWORK_PROVIDER, GPS_PROVIDER).filter { it in manager.allProviders && manager.isProviderEnabled(it) && (allowed || it != GPS_PROVIDER) }
        fun at(l: Location) = JSONObject().put("lat", l.latitude).put("lng", l.longitude)
        val known = from.mapNotNull(manager::getLastKnownLocation).filter { System.currentTimeMillis() - timeOf(it) < 10 * 60_000 }.maxByOrNull(::timeOf)
        if (known != null) return done(at(known))
        // All of them at once: the first answer is good enough.
        val stop = CancellationSignal()
        var over = false
        fun end(l: Location?) {
            if (over) return
            over = true
            stop.cancel()
            done(l?.let(::at) ?: JSONObject().put("error", "Could not get your location. Try again outside."))
        }
        for (p in from) manager.getCurrentLocation(p, stop, app.mainExecutor) { if (it != null) end(it) }
        Handler(main).postDelayed({ end(null) }, 30_000)
    }
}
