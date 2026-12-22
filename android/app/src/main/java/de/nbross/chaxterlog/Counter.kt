package de.nbross.chaxterlog

import android.content.Context
import android.content.SharedPreferences
import androidx.core.content.edit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.UUID

enum class Group(val key: String, val label: String) { U15("u15", "U15"), O15("o15", "Ü15") }

/** Who counted last in a group; [time] is ready to show, like 18:32. */
data class Last(val name: String, val time: String)

data class Counts(val u15: Int, val o15: Int, val lastU15: Last? = null, val lastO15: Last? = null)

/** Undo covering a counting button. [step] runs from 0 to [UNDO_STEPS]; from then on it only fades out. */
data class Undo(val taps: Int, val step: Int) { val open get() = step < UNDO_STEPS }

// Same time as the undo key of the Kasse on the website.
const val UNDO_MS = 4_000L
const val UNDO_STEPS = 8
// Guests come in groups: undo waits until the tapping stops, so every quick tap counts.
const val GROUP_MS = 1_000L
// A late or double tap on undo must not land on the counting button beneath it.
const val UNDO_FADE_MS = 500L

data class CounterState(
    val counts: Counts? = null,
    // Taps shown at once but not confirmed by the server yet.
    val pending: Counts = Counts(0, 0),
    val message: String = "",
    val undo: Map<Group, Undo> = emptyMap(),
) {
    val u15 get() = counts?.let { (it.u15 + pending.u15).toString() } ?: "–"
    val o15 get() = counts?.let { (it.o15 + pending.o15).toString() } ?: "–"
    val total get() = counts?.let { (it.u15 + it.o15 + pending.u15 + pending.o15).toString() } ?: "–"
    val status get() = message.ifEmpty { "Heute gesamt: $total" }
}

class ApiException(val status: Int, message: String) : Exception(message)

val TOKEN = Regex("chx_[0-9a-f]{64}")

/** The day's totals, shared by the notification and the app screen. */
object Counter {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    // One request at a time: a refresh overlapping a tap could already contain it and count it twice on screen.
    private val requests = Mutex()
    /** Quick taps on one button; undo takes them back together, but only those the server has [counted]. */
    private class Tapping { var taps = 0; var counted = 0; var timer: Job? = null }
    private val tapping = mutableMapOf<Group, Tapping>()
    // Bumped on connect and disconnect: work started for an earlier account must not touch the new state.
    @Volatile private var session = 0
    private val mutable = MutableStateFlow(CounterState())
    val state = mutable.asStateFlow()

    fun prefs(context: Context): SharedPreferences = context.applicationContext.getSharedPreferences("chaxterlog", Context.MODE_PRIVATE)
    fun token(context: Context) = prefs(context).getString("token", null)

    /** Checks the token with the server and keeps it only when it works. */
    suspend fun connect(context: Context, token: String) {
        val counts = call(token, "GET", "/today")
        session++
        prefs(context).edit { putString("token", token) }
        mutable.value = CounterState(counts)
    }

    fun disconnect(context: Context) {
        session++
        tapping.values.forEach { it.timer?.cancel() }
        tapping.clear()
        prefs(context).edit { clear() }
        mutable.value = CounterState()
        Music.clear()
    }

    fun count(context: Context, group: Group) {
        val token = token(context) ?: return
        fun pend(by: Int) = mutable.update {
            it.copy(pending = if (group == Group.U15) it.pending.copy(u15 = it.pending.u15 + by) else it.pending.copy(o15 = it.pending.o15 + by), message = "")
        }
        // The fixed ID lets a repeated request count only once.
        val body = JSONObject().put("group", group.key).put("id", UUID.randomUUID().toString()).toString()
        pend(1)
        val tapping = offerUndo(group)
        val started = session
        scope.launch {
            requests.withLock {
                if (session != started) return@withLock
                val result = runCatching { retrying { call(token, "POST", "/visit", body) } }
                if (session != started) return@withLock
                pend(-1)
                if (result.isSuccess) tapping.counted++
                else if (--tapping.taps == 0) endUndo(group, tapping)
                finish(result, "${group.label} +1 nicht gezählt")
            }
        }
    }

    /** Takes back the latest visitor of the day. */
    fun undo(context: Context) {
        val token = token(context) ?: return
        tapping.toMap().forEach { (group, it) -> endUndo(group, it) }
        val started = session
        scope.launch { requests.withLock { takeBack(token, null, started) } }
    }

    /** Takes back all quick taps on this button, only while its timer runs. */
    fun undoTaps(context: Context, group: Group) {
        val token = token(context) ?: return
        val undo = state.value.undo[group] ?: return
        val taps = tapping[group] ?: return
        // Undo appeared under a finger that was still counting.
        if (undo.step == 0) return count(context, group)
        endUndo(group, taps)
        val started = session
        scope.launch { requests.withLock { for (i in 1..taps.counted) if (!takeBack(token, group, started)) break } }
    }

    private suspend fun takeBack(token: String, group: Group?, started: Int): Boolean {
        if (session != started) return false
        val body = JSONObject().apply { if (group != null) put("group", group.key) }.toString()
        // Not repeated on failure: a second undo would take back one more visitor.
        val result = runCatching { call(token, "POST", "/undo", body) }
        if (session != started) return false
        finish(result, "Rückgängig unklar, Stand prüfen")
        return result.isSuccess
    }

    private fun offerUndo(group: Group): Tapping {
        val taps = tapping.getOrPut(group) { Tapping() }
        taps.taps++
        taps.timer?.cancel()
        show(group, null)
        taps.timer = scope.launch {
            delay(GROUP_MS)
            for (step in 0 until UNDO_STEPS) {
                show(group, Undo(taps.taps, step))
                delay(UNDO_MS / UNDO_STEPS)
            }
            endUndo(group, taps)
        }
        return taps
    }

    private fun endUndo(group: Group, taps: Tapping) {
        // A newer series of taps on the same button keeps its own undo.
        if (tapping[group] !== taps) return
        tapping.remove(group)
        val shown = state.value.undo[group]
        scope.launch {
            if (shown != null) { show(group, shown.copy(step = UNDO_STEPS)); delay(UNDO_FADE_MS) }
            if (tapping[group] == null) show(group, null)
        }
        taps.timer?.cancel()
    }

    private fun show(group: Group, undo: Undo?) = mutable.update { it.copy(undo = if (undo == null) it.undo - group else it.undo + (group to undo)) }

    suspend fun refresh(context: Context) {
        val token = token(context) ?: return
        if (!requests.tryLock()) return
        try {
            val started = session
            val result = runCatching { call(token, "GET", "/today") }
            if (session != started) return
            // A refresh must not wipe the note about a tap that was not counted; the next tap does.
            result.onSuccess { counts -> mutable.update { it.copy(counts = counts, message = if (it.message == OFFLINE) "" else it.message) } }
            result.onFailure { error -> mutable.update { it.copy(message = it.message.ifEmpty { describe(error) }) } }
        } finally { requests.unlock() }
    }

    private const val OFFLINE = "Keine Verbindung"
    private fun describe(error: Throwable) = (error as? ApiException)?.message ?: OFFLINE
    private fun finish(result: Result<Counts>, failure: String) = mutable.update { state ->
        result.fold({ state.copy(counts = it) }, { state.copy(message = "$failure: ${describe(it)}") })
    }

    private suspend fun <T> retrying(block: suspend () -> T): T {
        for (wait in listOf(1_000L, 3_000L)) {
            try { return block() } catch (error: Exception) {
                if (error !is IOException && (error as? ApiException)?.status !in 500..599) throw error
                delay(wait)
            }
        }
        return block()
    }

    private suspend fun call(token: String, method: String, path: String, body: String? = null) = counts(request(token, method, path, body))

    suspend fun request(token: String, method: String, path: String, body: String? = null): JSONObject = withContext(Dispatchers.IO) {
        val connection = URL(BuildConfig.API + path).openConnection() as HttpURLConnection
        try {
            connection.requestMethod = method
            connection.connectTimeout = 8_000
            connection.readTimeout = 8_000
            connection.setRequestProperty("Authorization", "Bearer $token")
            if (body != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write(body.toByteArray()) }
            }
            val status = connection.responseCode
            val text = (if (status < 400) connection.inputStream else connection.errorStream)?.bufferedReader()?.use { it.readText() }.orEmpty()
            answer(status, text)
        } finally { connection.disconnect() }
    }

    fun parse(status: Int, text: String) = counts(answer(status, text))

    private fun answer(status: Int, text: String): JSONObject {
        // A Wi-Fi login page answers with HTML; treat it like a missing connection, never as zero visitors.
        val json = runCatching { JSONObject(text) }.getOrNull() ?: throw IOException("Unexpected answer")
        if (status == 401) throw ApiException(status, "Zugang ungültig. Bitte in der App neu verbinden.")
        if (status >= 400) throw ApiException(status, json.optString("text", "Fehler $status"))
        return json
    }

    private fun counts(json: JSONObject): Counts {
        if (!json.has("u15") || !json.has("o15")) throw IOException("Unexpected answer")
        return Counts(json.getInt("u15"), json.getInt("o15"), last(json, "u15"), last(json, "o15"))
    }

    // Optional: an older server does not send it, and the totals matter more than a name.
    private fun last(json: JSONObject, group: String): Last? = runCatching {
        val last = json.getJSONObject("last").getJSONObject(group)
        Last(last.getString("name"), DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneId.of("Europe/Berlin")).format(Instant.parse(last.getString("at"))))
    }.getOrNull()
}
