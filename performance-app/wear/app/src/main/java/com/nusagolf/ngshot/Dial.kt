package com.nusagolf.ngshot

import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.ScalingLazyListAnchorType
import androidx.wear.compose.foundation.lazy.ScalingLazyColumnDefaults
import androidx.wear.compose.foundation.lazy.rememberScalingLazyListState
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

/*
 * Draws what the brain says, and nothing else. The look is that of the watch page (src/pages/Watch.css):
 * everything is measured in hundredths of the glass, so 40 to 47 mm get the same picture.
 */

private val White = Color.White
private val Night = Color(0xFF0A0A0B)
private val Key = Color(0xFF2A2B31)
private val KeyDark = Color(0xFF1C1C21)
private val Silver300 = Color(0xFFC7C9CE)
private val Silver400 = Color(0xFFA9ACB3)
private val Silver500 = Color(0xFF8D9097)
private val Silver600 = Color(0xFF6F727A)
private val Slate = Color(0xFF5B6068)
private val Amber = Color(0xFFF5C76B)

@OptIn(ExperimentalTextApi::class)
private val Geist = FontFamily(listOf(500, 600, 700).map { Font(R.font.geist, FontWeight(it), variationSettings = FontVariation.Settings(FontVariation.weight(it))) })

/** One hundredth of the glass. */
private val LocalUnit = compositionLocalOf { 2.dp }
private val Number.u: Dp @Composable get() = LocalUnit.current * toFloat()

typealias Act = (what: String, typed: Map<String, String>) -> Unit

private fun JSONArray.objects() = (0 until length()).map(::getJSONObject)
private fun JSONObject.text(k: String): String? = if (isNull(k)) null else getString(k)

@Composable
private fun T(text: AnnotatedString, size: Number, modifier: Modifier = Modifier, color: Color = White, weight: Int = 600, lines: Int = Int.MAX_VALUE, tight: Boolean = false) {
    // In dp, not sp: the glass has no room for larger letters, and the numbers are as big as they can be.
    val px = with(LocalDensity.current) { size.u.toSp() }
    BasicText(
        // The large numbers are taller than their place, which is measured without the room for tails.
        text, if (tight) modifier.wrapContentHeight(unbounded = true) else modifier, maxLines = lines, overflow = if (tight) TextOverflow.Visible else TextOverflow.Ellipsis, softWrap = lines > 1,
        style = TextStyle(lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None), color = color, fontSize = px, lineHeight = if (tight) 1.em else 1.2.em, fontWeight = FontWeight(weight), fontFamily = Geist, textAlign = TextAlign.Center, fontFeatureSettings = "tnum", letterSpacing = if (tight) (-0.045).em else 0.em),
    )
}

@Composable
private fun T(text: String, size: Number, modifier: Modifier = Modifier, color: Color = White, weight: Int = 600, lines: Int = Int.MAX_VALUE, tight: Boolean = false) = T(AnnotatedString(text), size, modifier, color, weight, lines, tight)

/** `minute` is set while the screen is dimmed and counts up once a minute. */
@Composable
fun Dial(state: JSONObject?, minute: Int?, act: Act) {
    BoxWithConstraints(Modifier.fillMaxSize().background(Color.Black), contentAlignment = Alignment.Center) {
        val side = minOf(maxWidth, maxHeight)
        CompositionLocalProvider(LocalUnit provides side / 100f) {
            val screen = state?.getJSONObject("screen") ?: return@CompositionLocalProvider
            if (minute != null) Box(Modifier.size(side)) { Dimmed(screen, state.optString("title"), minute) }
            else BackSwipe({ act("back", emptyMap()) }) {
                val tap: (String) -> Unit = { act(it, emptyMap()) }
                when (screen.getString("is")) {
                    "list" -> Rows(screen, act)
                    "face" -> Box(Modifier.size(side).align(Alignment.Center)) { Face(screen, tap) }
                    "score" -> Box(Modifier.size(side).align(Alignment.Center)) { Score(screen, tap) }
                    "pars" -> Box(Modifier.size(side).align(Alignment.Center)) { Pars(screen, tap) }
                }
            }
        }
    }
}

/** To the right is back, as everywhere on Wear OS. The screen follows the finger, so a half swipe can be taken back. */
@Composable
private fun BackSwipe(back: () -> Unit, content: @Composable BoxScope.() -> Unit) {
    val x = remember { Animatable(0f) }
    val scope = rememberCoroutineScope()
    val go = rememberUpdatedState(back)
    Box(
        Modifier.fillMaxSize().pointerInput(Unit) {
            detectHorizontalDragGestures(
                onDragEnd = {
                    val far = x.value > size.width * .3f
                    scope.launch { if (far) x.snapTo(0f) else x.animateTo(0f) }
                    if (far) go.value()
                },
                onDragCancel = { scope.launch { x.animateTo(0f) } },
            ) { _, dx -> scope.launch { x.snapTo((x.value + dx).coerceAtLeast(0f)) } }
        }.graphicsLayer { translationX = x.value },
        content = content,
    )
}

// ---------------------------------------------------------------- One hole

/** A part of the glass, in hundredths from the left and the top. */
@Composable
private fun At(x: Number, y: Number, w: Number, h: Number, modifier: Modifier = Modifier, align: Alignment = Alignment.Center, content: @Composable BoxScope.() -> Unit) =
    Box(Modifier.offset(x.u, y.u).size(w.u, h.u).then(modifier), align, content = content)

private fun Modifier.tap(says: String, on: Boolean = true, onTap: () -> Unit) =
    clickable(enabled = on, role = Role.Button, onClickLabel = null, onClick = onTap).semantics { contentDescription = says }.graphicsLayer { alpha = if (on) 1f else .25f }

@Composable
private fun Title(screen: JSONObject, says: String, back: Boolean, onTap: () -> Unit) = At(14, 0, 72, 20, Modifier.tap("${screen.getString("hole")}. $says", onTap = onTap)) {
    Row(Modifier.padding(top = 5.u), Arrangement.spacedBy(2.u), Alignment.CenterVertically) {
        if (back) Chevron(7, -1f, Silver400)
        T(buildAnnotatedString {
            append(screen.getString("hole"))
            val par = screen.optString("par")
            if (par.isNotEmpty()) withStyle(SpanStyle(color = Silver400, fontWeight = FontWeight(500))) { append(" $par") }
        }, 7.6, weight = 700, lines = 1)
        if (!back) Chevron(7, 0f, Silver400)
    }
}

/** The whole bottom of the glass is one button: the easiest thing to hit while walking. */
@Composable
private fun Edge(edge: JSONObject, tap: (String) -> Unit) {
    val quiet = edge.getBoolean("quiet")
    At(0, 77, 100, 23, Modifier.background(if (quiet) Key else White).tap(edge.getString("t")) { tap(edge.getString("act")) }) {
        T(edge.getString("t"), 8.6, Modifier.padding(bottom = 5.u), if (quiet) White else Night, 700, 1)
    }
}

@Composable
private fun Face(s: JSONObject, tap: (String) -> Unit) {
    val faint = s.getBoolean("faint")
    Title(s, "Open the menu", false) { tap("menu") }
    val lost = s.getBoolean("lost")
    At(8, 20, 84, 9, if (lost) Modifier.tap("${s.getString("say")}. Try again") { tap("gps") } else Modifier.semantics { liveRegion = LiveRegionMode.Polite }) {
        T(s.getString("say") + if (lost) " · try again" else "", 6.4, color = if (s.getBoolean("calm")) Silver400 else Amber, lines = 1)
    }
    At(17, 29, 66, 31, Modifier.testTag("dist").semantics { contentDescription = s.getString("spoken") }) {
        val main = s.getString("main")
        T(main, if (main.length > 3) 25 else 33, color = if (faint) Silver500 else White, weight = 700, lines = 1, tight = true)
    }
    val (prev, next) = s.getBoolean("prev") to s.getBoolean("next")
    At(0, 25, 18, 38, Modifier.tap("Previous hole", prev) { tap("previous") }) { Chevron(11, -1f, Silver300) }
    At(82, 25, 18, 38, Modifier.tap("Next hole", next) { tap("next") }) { Chevron(11, 1f, Silver300) }
    At(5, 60, 90, 16) {
        val b = s.optJSONObject("button")
        val front = s.text("front")
        if (b != null) {
            val on = !b.getBoolean("off")
            Box(Modifier.heightIn(min = 14.u).clip(CircleShape).background(KeyDark).tap(b.getString("t"), on) { tap(b.getString("act")) }.padding(horizontal = 6.u), Alignment.Center) {
                T(b.getString("t"), 7.4, color = if (b.getBoolean("warn")) Amber else White, lines = 1)
            }
        } else if (front != null) Row(horizontalArrangement = Arrangement.spacedBy(6.u), verticalAlignment = Alignment.CenterVertically) {
            for ((name, m) in listOf("Front" to front, "Back" to s.getString("back"))) T(buildAnnotatedString {
                withStyle(SpanStyle(color = Silver400, fontWeight = FontWeight(500), fontSize = .61.em)) { append("$name ") }
                append(m)
            }, 10.5, color = if (faint) Silver500 else White, weight = 700, lines = 1)
        }
    }
    Edge(s.getJSONObject("edge"), tap)
}

@Composable
private fun Score(s: JSONObject, tap: (String) -> Unit) {
    Title(s, "Back to the distances", true) { tap("back") }
    Step(5, 25, 25, 11, Key, false, "Score minus one", s.getBoolean("less")) { tap("step -1") }
    Step(70, 25, 25, 11, Key, true, "Score plus one", s.getBoolean("more")) { tap("step 1") }
    At(30, 20, 40, 25) { T(s.getString("score"), 28, Modifier.testTag("score"), if (s.getBoolean("faint")) Silver600 else White, 700, 1, true) }
    At(28, 45, 44, 9, Modifier.semantics { liveRegion = LiveRegionMode.Polite }) { T(s.getString("name"), 6.8, color = Silver300, lines = 1) }
    Step(13, 55, 19, 8, KeyDark, false, "One putt less", s.getBoolean("lessPutts")) { tap("putt -1") }
    Step(68, 55, 19, 8, KeyDark, true, "One putt more", s.getBoolean("morePutts")) { tap("putt 1") }
    At(32, 55, 36, 19) { T(s.getString("putts"), 7.4, lines = 1) }
    Edge(s.getJSONObject("edge"), tap)
}

@Composable
private fun Pars(s: JSONObject, tap: (String) -> Unit) {
    Title(s, "Back to the distances", true) { tap("back") }
    At(8, 20, 84, 9) { T("What is the par?", 6.8, color = Silver300, lines = 1) }
    for (par in 3..5) At(9 + (par - 3) * 28.5, 36, 25, 25, Modifier.clip(CircleShape).background(Key).tap("Par $par") { tap("par $par") }) { T("$par", 14, weight = 700) }
    Edge(s.getJSONObject("edge"), tap)
}

@Composable
private fun Step(x: Number, y: Number, size: Number, sign: Number, color: Color, plus: Boolean, says: String, on: Boolean, onTap: () -> Unit) =
    At(x, y, size, size, Modifier.clip(CircleShape).background(color).tap(says, on, onTap)) {
        Canvas(Modifier.size(sign.u)) {
            val w = this.size.width
            val a = w * .2f
            drawLine(White, Offset(a, w / 2), Offset(w - a, w / 2), w * .085f, StrokeCap.Round)
            if (plus) drawLine(White, Offset(w / 2, a), Offset(w / 2, w - a), w * .085f, StrokeCap.Round)
        }
    }

/** -1 points left, 1 right, 0 down. */
@Composable
private fun Chevron(size: Number, way: Float, color: Color) = Canvas(Modifier.size(size.u)) {
    val w = this.size.width
    fun p(x: Float, y: Float) = if (way == 0f) Offset(w * y, w * (.5f + x)) else Offset(w * (.5f + x * way), w * y)
    drawLine(color, p(-.125f, .25f), p(.125f, .5f), w * .085f, StrokeCap.Round)
    drawLine(color, p(.125f, .5f), p(-.125f, .75f), w * .085f, StrokeCap.Round)
}

/** Arm down: few pixels, no large light areas, and moved a little each minute to spare the screen. */
@Composable
private fun BoxScope.Dimmed(s: JSONObject, title: String, minute: Int) {
    val dx = listOf(0, 1, 0, -1)[minute % 4]
    val dy = listOf(-1, 0, 1, 0)[minute % 4]
    Column(Modifier.align(Alignment.Center).offset(dx.u, dy.u).padding(horizontal = 12.u), Arrangement.spacedBy(2.u), Alignment.CenterHorizontally) {
        if (s.getString("is") != "face") return@Column T(title.ifEmpty { "NGShot" }, 7.6, color = Silver500, lines = 2)
        T(s.getString("hole"), 7.6, color = Silver500, lines = 1)
        T(s.getString("main"), 33, color = if (s.getBoolean("faint")) Silver600 else Silver300, weight = 500, lines = 1, tight = true)
        T(if (s.isNull("front") || s.getBoolean("faint")) s.getString("say") else "${s.getString("front")}   ${s.getString("back")}", 8, color = Silver500, weight = 500, lines = 1)
    }
}

// ---------------------------------------------------------------- Lists

@Composable
private fun Rows(screen: JSONObject, act: Act) = key(screen.getString("key")) {
    val items = screen.getJSONArray("items").objects()
    val typed = remember { mutableStateMapOf<String, String>() }
    val state = rememberScalingLazyListState(0, 0)
    ScalingLazyColumn(
        Modifier.fillMaxSize().testTag("list"),
        state,
        contentPadding = PaddingValues(start = 8.u, end = 8.u, top = 11.u, bottom = 26.u),
        verticalArrangement = Arrangement.spacedBy(3.u),
        anchorType = ScalingLazyListAnchorType.ItemStart,
        autoCentering = null,
        scalingParams = ScalingLazyColumnDefaults.scalingParams(edgeScale = .82f, edgeAlpha = .6f),
    ) {
        items(items.size) { i ->
            val it = items[i]
            when (val k = it.getString("k")) {
                "logo" -> Image(painterResource(R.drawable.logo), null, Modifier.size(19.u))
                "h1" -> T(it.getString("t"), 8.4, Modifier.padding(horizontal = 10.u).semantics { heading() }, weight = 700)
                "h2" -> T(it.getString("t"), 6.2, Modifier.padding(top = 3.u).semantics { heading() }, Silver400)
                "p", "warn" -> T(it.getString("t"), 6.8, Modifier.padding(horizontal = 5.u), if (k == "warn") Amber else Silver300, 500)
                "total" -> T(it.getString("t"), 25, Modifier.testTag("total"), weight = 700, tight = true)
                "pill" -> Pill(it) { act(it.getString("act"), typed.toMap()) }
                "cells" -> Cells(it.getJSONArray("cells").objects()) { a -> act(a, emptyMap()) }
                "input" -> Input(it, typed) { act("submit", typed.toMap()) }
            }
        }
    }
}

@Composable
private fun Pill(it: JSONObject, onTap: () -> Unit) {
    val main = it.optBoolean("main")
    val note = it.text("note")
    Column(
        Modifier.fillMaxWidth().heightIn(min = 21.u).clip(RoundedCornerShape(11.u)).background(if (main) White else KeyDark)
            .clickable(enabled = !it.optBoolean("off"), role = Role.Button, onClick = onTap).padding(6.u, 2.5.u),
        Arrangement.Center, Alignment.CenterHorizontally,
    ) {
        T(it.getString("t"), 7.4, color = if (main) Night else White)
        if (note != null) T(note, 6, color = if (main) Slate else Silver400, weight = 500)
    }
}

@Composable
private fun Cells(cells: List<JSONObject>, tap: (String) -> Unit) = Column(verticalArrangement = Arrangement.spacedBy(2.5.u)) {
    for (row in cells.chunked(3)) Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(2.5.u)) {
        for (c in row) {
            val on = c.getBoolean("on")
            Column(
                Modifier.weight(1f).heightIn(min = 21.u).clip(RoundedCornerShape(7.u)).background(if (on) White else KeyDark).tap("Hole ${c.getString("t")}") { tap(c.getString("act")) },
                Arrangement.Center, Alignment.CenterHorizontally,
            ) {
                T(c.getString("t"), 9, color = if (on) Night else White, weight = 700, lines = 1)
                T(c.getString("sub"), 5.8, color = if (on) Slate else Silver400, weight = 500, lines = 1)
            }
        }
        repeat(3 - row.size) { Box(Modifier.weight(1f)) }
    }
}

@Composable
private fun Input(it: JSONObject, typed: MutableMap<String, String>, submit: () -> Unit) {
    val id = it.getString("id")
    val kind = it.getString("as")
    val focus = LocalFocusManager.current
    LaunchedEffect(id) { if (id !in typed) typed[id] = it.getString("value") }
    val last = kind != "email"
    Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(1.u), Alignment.CenterHorizontally) {
        T(it.getString("label"), 6.2, color = Silver400)
        BasicTextField(
            typed[id] ?: it.getString("value"), { v -> typed[id] = v },
            Modifier.fillMaxWidth().testTag(id).semantics { contentDescription = it.getString("label") },
            singleLine = true,
            textStyle = TextStyle(color = White, fontSize = with(LocalDensity.current) { 7.4.u.toSp() }, fontFamily = Geist, fontWeight = FontWeight(500), textAlign = TextAlign.Center),
            cursorBrush = SolidColor(White),
            visualTransformation = if (kind == "password") PasswordVisualTransformation() else VisualTransformation.None,
            keyboardOptions = KeyboardOptions(KeyboardCapitalization.None, autoCorrectEnabled = false, keyboardType = when (kind) { "email" -> KeyboardType.Email; "password" -> KeyboardType.Password; else -> KeyboardType.Number }, imeAction = if (last) ImeAction.Done else ImeAction.Next),
            keyboardActions = KeyboardActions(onDone = { focus.clearFocus(); submit() }, onNext = { focus.moveFocus(androidx.compose.ui.focus.FocusDirection.Down) }),
            decorationBox = { field -> Box(Modifier.heightIn(min = 19.u).clip(RoundedCornerShape(9.u)).background(Key).padding(5.u, 2.u), Alignment.Center) { field() } },
        )
    }
}
