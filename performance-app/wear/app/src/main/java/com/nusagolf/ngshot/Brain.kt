package com.nusagolf.ngshot

import android.util.Log
import com.dokar.quickjs.QuickJs
import com.dokar.quickjs.binding.function
import com.dokar.quickjs.evaluate
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.Executors

/** What the brain asks of the watch. Called on the brain's own thread. */
interface Body {
    fun load(): String
    fun save(rows: JSONArray)
    fun online(): Boolean
    /** An answer from the internet: status and body. Throws when there is none. Called on a thread of its own. */
    fun fetch(url: String, method: String, headers: JSONObject, body: String?): Pair<Int, String>
    /** Where the watch is right now, roughly, for the courses nearby: {lat, lng} or {error}. */
    fun where(done: (JSONObject) -> Unit)
    fun show(state: JSONObject)
    fun tell(kind: String)
}

/**
 * Runs assets/brain.js: the phone app's own rules, scores and sync (see ../brain/brain.ts). It has one thread for
 * itself, so a slow round of syncing never holds up the drawing.
 */
class Brain(private val code: String, private val body: Body) {
    private val thread = Executors.newSingleThreadExecutor { Thread(null, it, "brain", 8L shl 20) }.asCoroutineDispatcher()
    private val scope = CoroutineScope(SupervisorJob() + thread)
    private lateinit var js: QuickJs

    init {
        scope.launch {
            js = QuickJs.create(thread)
            js.maxStackSize = 4L shl 20
            js.function("__host") { args -> host(args[0] as String, args[1] as String) }
            run(code)
        }
    }

    fun event(kind: String, data: Any = JSONObject.NULL) {
        scope.launch { run("__event(${JSONObject.quote(kind)},${JSONObject.quote(data.toString())})") }
    }

    fun act(what: String, typed: Map<String, String> = emptyMap()) = event("act", JSONObject().put("what", what).put("typed", JSONObject(typed)))

    private suspend fun run(script: String) {
        try {
            js.evaluate<Any?>("$script;undefined")
        } catch (e: Exception) {
            Log.e("NGShot", "brain", e)
        }
    }

    private fun answer(id: Int, value: Any) = event("answer", JSONObject().put("id", id).put("value", value))

    private fun host(kind: String, json: String): String? {
        when (kind) {
            "load" -> return body.load()
            "save" -> body.save(JSONArray(json))
            "uuid" -> return JSONObject.quote(UUID.randomUUID().toString())
            "online" -> return body.online().toString()
            "show" -> body.show(JSONObject(json))
            "timer" -> JSONObject(json).let { d -> scope.launch { delay(d.optLong("ms")); answer(d.getInt("id"), JSONObject.NULL) } }
            "where" -> JSONObject(json).let { d -> body.where { answer(d.getInt("id"), it) } }
            "fetch" -> JSONObject(json).let { d ->
                scope.launch {
                    val reply = withContext(Dispatchers.IO) {
                        try {
                            val (status, text) = body.fetch(d.getString("url"), d.getString("method"), d.getJSONObject("headers"), if (d.isNull("body")) null else d.getString("body"))
                            JSONObject().put("status", status).put("body", text)
                        } catch (e: Exception) {
                            JSONObject().put("error", e.javaClass.simpleName)
                        }
                    }
                    answer(d.getInt("id"), reply)
                }
            }
            else -> body.tell(kind + if (json == "null") "" else " " + json.trim('"'))
        }
        return null
    }
}
