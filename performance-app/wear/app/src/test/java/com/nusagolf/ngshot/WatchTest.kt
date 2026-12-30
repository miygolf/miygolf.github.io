package com.nusagolf.ngshot

import android.Manifest
import android.app.Application
import android.content.Context
import android.graphics.Bitmap
import android.location.Location
import android.location.LocationManager
import android.os.SystemClock
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.swipeRight
import androidx.compose.ui.test.swipeUp
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.net.URLDecoder

/** The app as it is, with the course map of tests/fixtures in place of the internet. */
class TestApp : App() {
    val fx = JSONObject(File("../../tests/fixtures/kgpa.json").readText())
    val asked = mutableListOf<String>()
    var refuse: Pair<Int, String>? = null
    override fun online() = true
    override fun fetch(url: String, method: String, headers: JSONObject, body: String?): Pair<Int, String> {
        asked += "$method $url"
        refuse?.let { return it }
        val q = URLDecoder.decode(body ?: "", "UTF-8")
        val elements = when {
            "out tags bb" in q -> JSONArray().put(fx.getJSONObject("course"))
            "around" in q -> JSONArray().put(JSONObject(fx.getJSONObject("course").toString()).put("center", JSONObject("""{"lat":3.135,"lon":101.642}""")))
            else -> fx.getJSONArray("features")
        }
        return 200 to JSONObject().put("elements", elements).toString()
    }
}

/** On a round glass of 45 mm. Pictures of every screen go to build/screens. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], application = TestApp::class, qualifiers = "w225dp-h225dp-round-watch-xhdpi")
class WatchTest {
    @get:Rule val ui = createEmptyComposeRule()
    private val app get() = ApplicationProvider.getApplicationContext<TestApp>()
    private val gps get() = shadowOf(app.getSystemService(LocationManager::class.java))
    private lateinit var watch: ActivityScenario<MainActivity>

    private fun open(allowed: Boolean = true) {
        if (allowed) shadowOf(app as Application).grantPermissions(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.POST_NOTIFICATIONS)
        gps.setProviderEnabled(LocationManager.GPS_PROVIDER, true)
        gps.setLocationEnabled(true)
        watch = ActivityScenario.launch(MainActivity::class.java)
        see("NGShot")
    }
    @After fun close() { if (::watch.isInitialized) watch.close() }

    private fun until(what: String, test: () -> Boolean) = try {
        ui.waitUntil(8000) { shadowOf(android.os.Looper.getMainLooper()).idle(); test() }
    } catch (e: Throwable) {
        throw AssertionError("waited for $what; the brain shows ${app.state.value}", e)
    }
    private fun there(t: String) = ui.onAllNodesWithText(t, substring = true).fetchSemanticsNodes().isNotEmpty()
    private fun see(t: String) = until(t) { there(t) || screen()?.toString()?.contains(t) == true }
    private fun screen() = app.state.value?.getJSONObject("screen")
    private fun main() = screen()?.optString("main")
    private fun tap(t: String) {
        until(t) { screen()?.toString()?.contains(t) == true }
        ui.waitForIdle()
        if (screen()?.getString("is") == "list") down(hasText(t, substring = true).and(hasClickAction()))
        ui.onNode(hasText(t, substring = true).and(hasClickAction())).performClick()
    }
    /** With the finger, until it is well on the glass. */
    private fun down(what: SemanticsMatcher) {
        repeat(30) {
            val at = ui.onAllNodes(what).fetchSemanticsNodes().firstOrNull()?.boundsInRoot
            if (at != null && at.height > 0 && at.center.y < ui.onRoot().fetchSemanticsNode().size.height * .88f) return
            ui.onNodeWithTag("list").performTouchInput { swipeUp(startY = height * .7f, endY = height * .4f, durationMillis = 400) }
            ui.waitForIdle()
        }
        throw AssertionError("not in the list: ${what.description}")
    }
    private fun press(says: String) = ui.onNodeWithContentDescription(says).performClick()
    private fun stand(lat: Double, lng: Double, acc: Float = 4f) = gps.simulateLocation(Location(LocationManager.GPS_PROVIDER).apply {
        latitude = lat; longitude = lng; accuracy = acc; time = System.currentTimeMillis(); elapsedRealtimeNanos = SystemClock.elapsedRealtimeNanos()
    })
    private fun picture(name: String): Bitmap {
        ui.waitForIdle()
        lateinit var b: Bitmap
        watch.onActivity { a ->
            val v = a.window.decorView
            b = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888)
            v.draw(android.graphics.Canvas(b))
        }
        File("build/screens").apply { mkdirs() }.resolve("$name.png").outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
        return b
    }
    /** 60% down the first hole of Hills. */
    private fun onTheFairway() {
        val course = app.load().let(::JSONArray).let { a -> (0 until a.length()).map(a::getJSONArray) }.first { it.getString(0) == "courses" }.getString(2)
        val loops = JSONObject(course).getJSONArray("loops")
        val line = (0 until loops.length()).map(loops::getJSONObject).first { it.getString("name") == "Hills" }.getJSONArray("holes").getJSONObject(0).getJSONArray("line")
        val (a, b) = line.getJSONObject(0) to line.getJSONObject(line.length() - 1)
        fun mix(k: String) = a.getDouble(k) + (b.getDouble(k) - a.getDouble(k)) * .6
        stand(mix("lat"), mix("lng"))
    }
    private fun play() {
        stand(3.13105, 101.6429)
        tap("Courses near me")
        tap("Kelab")
        tap("Hills + Lakes")
        until("the hole") { screen()?.getString("is") == "face" }
    }

    @Test fun aRoundFromTheFirstTapToTheLast() {
        open()
        picture("1-start")
        play()
        onTheFairway()
        until("a distance") { (main()?.toIntOrNull() ?: 0) in 100..200 }
        ui.onNodeWithContentDescription("Previous hole").assertIsNotEnabled()
        picture("2-face")
        assertNotNull("the GPS keeps running with the arm down", shadowOf(app as Application).nextStartedService)
        tap("Score")
        until("the score screen") { screen()?.getString("is") == "score" }
        press("Score plus one")
        press("One putt more")
        until("two putts") { screen()?.getString("putts") == "2 putts" }
        ui.onNodeWithTag("score").assertExists()
        picture("3-score")
        tap("Hole 2")
        until("hole 2") { screen()?.optString("hole") == "Hole 2" }
        ui.onNodeWithContentDescription("Hole 2. Open the menu").performClick()
        see("Thru 1 · 4 (E)")
        down(hasText("5"))
        picture("4-menu")
        tap("Finish round")
        see("17 holes have no score")
        picture("5-finish")
        tap("Finish anyway")
        see("Round saved.")
        picture("6-done")
        until("the GPS to stop") { gps.getLegacyLocationRequests(LocationManager.GPS_PROVIDER).isEmpty() }
    }

    @Test fun theBackSwipeGoesOneScreenBackAndThenOut() {
        open()
        play()
        tap("Score")
        until("the score screen") { screen()?.getString("is") == "score" }
        ui.onRoot().performTouchInput { swipeRight() }
        until("the hole") { screen()?.getString("is") == "face" }
        ui.onRoot().performTouchInput { swipeRight() }
        see("No scores yet")
        ui.onRoot().performTouchInput { swipeRight() }
        see("Courses near me")
    }

    @Test fun withoutTheLocationItSaysSoAndShowsNoNumber() {
        open()
        play()
        gps.setProviderEnabled(LocationManager.GPS_PROVIDER, false)
        gps.setLocationEnabled(false)
        app.brain.act("gps")
        until("the reason") { screen()?.getString("say") == "Location is off" || main() == "–" }
        assertEquals("–", main())
        picture("7-nogps")
    }

    @Test fun signingInSaysWhatIsWrong() {
        open()
        app.refuse = 400 to """{"error_code":"invalid_credentials","msg":"Invalid login credentials"}"""
        tap("Sign in")
        see("Email")
        ui.onNodeWithTag("email").performTextInput("me@example.com")
        down(androidx.compose.ui.test.hasTestTag("password"))
        ui.onNodeWithTag("password").performTextInput("wrong")
        picture("8-signin")
        down(hasText("Not now"))
        ui.onNode(hasText("Sign in").and(hasClickAction())).performClick()
        see("Invalid login credentials")
        assertTrue(app.asked.last().contains("/auth/v1/token?grant_type=password"))
    }

    @Test fun forgottenIndoorsTheGpsStopsAndALookBringsItBack() {
        org.robolectric.shadows.ShadowAlarmManager.setAutoSchedule(true)
        open()
        play()
        fun on() = gps.getLegacyLocationRequests(LocationManager.GPS_PROVIDER).isNotEmpty()
        until("the GPS") { on() }
        app.ambient = true
        shadowOf(android.os.Looper.getMainLooper()).idleFor(java.time.Duration.ofMinutes(29))
        assertTrue("still playing after 29 minutes", on())
        shadowOf(android.os.Looper.getMainLooper()).idleFor(java.time.Duration.ofMinutes(2))
        assertTrue("off after 31 minutes, without any position", !on())
        app.ambient = false
        assertTrue("on again with one look", on())
    }

    @Test fun dimmedItKeepsTheNumberWithoutLargeLightAreas() {
        open()
        play()
        onTheFairway()
        until("a distance") { (main()?.toIntOrNull() ?: 0) in 100..200 }
        val state = app.state.value!!
        watch.onActivity { a -> a.setContentForTest(state) }
        val b = picture("9-dimmed")
        var lit = 0
        for (x in 0 until b.width) for (y in 0 until b.height) if (android.graphics.Color.luminance(b.getPixel(x, y)) > .1f) lit++
        assertTrue("lit ${lit * 100 / (b.width * b.height)}%", lit * 100 / (b.width * b.height) < 15)
    }

    @Test fun whatIsStoredComesBack() {
        val s = Store(ApplicationProvider.getApplicationContext<Context>())
        s.save(JSONArray("""[["rounds","\"a\"","{\"x\":\"é – “\"}"],["local","k","\"v\""]]"""))
        s.save(JSONArray("""[["local","k",null]]"""))
        s.close()
        val again = Store(ApplicationProvider.getApplicationContext<Context>()).all()
        assertEquals("""[["rounds","\"a\"","{\"x\":\"é – “\"}"]]""", again.toString())
    }
}
