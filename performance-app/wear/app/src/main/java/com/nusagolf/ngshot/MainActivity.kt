package com.nusagolf.ngshot

import android.Manifest.permission.ACCESS_COARSE_LOCATION
import android.Manifest.permission.ACCESS_FINE_LOCATION
import android.Manifest.permission.POST_NOTIFICATIONS
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.util.Log
import android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts.RequestMultiplePermissions
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.lifecycleScope
import androidx.wear.ambient.AmbientLifecycleObserver
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private val app get() = App.of(this)
    private var ambient by mutableStateOf(false)
    private var minute by mutableIntStateOf(0)

    private var after: (() -> Unit)? = null
    private val permissions = registerForActivityResult(RequestMultiplePermissions()) {
        after?.invoke()
        after = null
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        app.brain
        app.askPermission = ::ask
        try {
            stayWhenDimmed()
        } catch (e: LinkageError) {
            // A watch without Google's wearable library: the screen just goes off.
            Log.w("NGShot", "dimmed", e)
        }
        lifecycleScope.launch { app.exit.collect { finish() } }
        lifecycleScope.launch {
            app.state.map { it?.optBoolean("keepOn") == true }.distinctUntilChanged().collect { if (it) window.addFlags(FLAG_KEEP_SCREEN_ON) else window.clearFlags(FLAG_KEEP_SCREEN_ON) }
        }
        setContent {
            val state by app.state.collectAsState()
            // The first time a hole opens, the watch asks for the location by itself.
            val track = state?.optBoolean("track") == true
            LaunchedEffect(track) { if (track && !app.gps.allowed) ask { app.track() } }
            BackHandler { app.brain.act("back") }
            Dial(state, if (ambient) minute else null, app.brain::act)
        }
    }

    private fun stayWhenDimmed() = lifecycle.addObserver(AmbientLifecycleObserver(this, object : AmbientLifecycleObserver.AmbientLifecycleCallback {
        override fun onEnterAmbient(ambientDetails: AmbientLifecycleObserver.AmbientDetails) = dim(true)
        override fun onExitAmbient() = dim(false)
        override fun onUpdateAmbient() {
            minute++
            app.brain.event("minute")
        }
    }))

    private fun dim(on: Boolean) {
        ambient = on
        app.ambient = on
    }

    private var asked = false
    private fun ask(done: () -> Unit) {
        // Refused twice: Android no longer asks, so go to the place where it can be allowed.
        if (asked && !shouldShowRequestPermissionRationale(ACCESS_FINE_LOCATION)) {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)))
            return done()
        }
        asked = true
        after = done
        permissions.launch(listOfNotNull(ACCESS_FINE_LOCATION, ACCESS_COARSE_LOCATION, POST_NOTIFICATIONS.takeIf { Build.VERSION.SDK_INT >= 33 }).toTypedArray())
    }

    override fun onStart() {
        super.onStart()
        app.visible(true)
    }

    override fun onStop() {
        super.onStop()
        app.visible(false)
    }

    override fun onDestroy() {
        if (app.askPermission == ::ask) app.askPermission = null
        super.onDestroy()
    }
}
