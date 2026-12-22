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
import java.util.UUID

enum class Group(val key: String, val label: String) { U15("u15", "U15"), O15("o15", "Ü15") }

data class Counts(val u15: Int, val o15: Int)

/** Undo covering the button just tapped. [step] runs from 0 to [UNDO_STEPS]; from then on it only fades out. */
data class Undo(val group: Group, val step: Int) {
    val open get() = step < UNDO_STEPS
    // The second half of an accidental double tap lands here and must not take the visitor back.
    val accepts get() = open && step > 0
}

// Same time as the undo key of the Kasse on the website.
const val UNDO_MS = 4_000L
const val UNDO_STEPS = 8
// A late or double tap on undo must not land on the counting button beneath it.
const val UNDO_FADE_MS = 500L

data class CounterState(
    val counts: Counts? = null,
    // Taps shown at once but not confirmed by the server yet.
    val pending: Counts = Counts(0, 0),
    val message: String = "",
    val undo: Undo? = null,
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
    private var undoTimer: Job? = null
    private var lastTapFailed = false
    private val mutable = MutableStateFlow(CounterState())
    val state = mutable.asStateFlow()

    fun prefs(context: Context): SharedPreferences = context.applicationContext.getSharedPreferences("chaxterlog", Context.MODE_PRIVATE)
    fun token(context: Context) = prefs(context).getString("token", null)

    /** Checks the token with the server and keeps it only when it works. */
    suspend fun connect(context: Context, token: String) {
        val counts = call(token, "GET", "/today")
        prefs(context).edit { putString("token", token) }
        mutable.value = CounterState(counts)
    }

    fun disconnect(context: Context) {
        undoTimer?.cancel()
        prefs(context).edit { clear() }
        mutable.value = CounterState()
    }

    fun count(context: Context, group: Group) {
        val token = token(context) ?: return
        fun pend(by: Int) = mutable.update {
            it.copy(pending = if (group == Group.U15) it.pending.copy(u15 = it.pending.u15 + by) else it.pending.copy(o15 = it.pending.o15 + by), message = "")
        }
        // The fixed ID lets a repeated request count only once.
        val body = JSONObject().put("group", group.key).put("id", UUID.randomUUID().toString()).toString()
        pend(1)
        offerUndo(group)
        scope.launch {
            requests.withLock {
                val result = runCatching { retrying { call(token, "POST", "/visit", body) } }
                pend(-1)
                lastTapFailed = result.isFailure
                if (lastTapFailed) endUndo()
                finish(result, "${group.label} +1 nicht gezählt")
            }
        }
    }

    /** Takes back the latest visitor of the day. */
    fun undo(context: Context) = undo(context, null)

    /** Takes back the last tap, only while its timer runs. */
    fun undoTap(context: Context) { state.value.undo?.takeIf { it.accepts }?.let { undo(context, it.group) } }

    private fun undo(context: Context, tapped: Group?) {
        val token = token(context) ?: return
        endUndo()
        val body = JSONObject().apply { if (tapped != null) put("group", tapped.key) }.toString()
        scope.launch {
            requests.withLock {
                // The tap never reached the server, so this would take back an earlier visitor.
                if (tapped != null && lastTapFailed) return@withLock
                // Not repeated on failure: a second undo would take back one more visitor.
                finish(runCatching { call(token, "POST", "/undo", body) }, "Rückgängig unklar, Stand prüfen")
            }
        }
    }

    private fun offerUndo(group: Group) {
        undoTimer?.cancel()
        undoTimer = scope.launch {
            for (step in 0 until UNDO_STEPS) {
                mutable.update { it.copy(undo = Undo(group, step)) }
                delay(UNDO_MS / UNDO_STEPS)
            }
            fadeUndo(group)
        }
    }

    private fun endUndo() {
        val undo = state.value.undo ?: return
        undoTimer?.cancel()
        undoTimer = scope.launch { fadeUndo(undo.group) }
    }

    private suspend fun fadeUndo(group: Group) {
        mutable.update { it.copy(undo = Undo(group, UNDO_STEPS)) }
        delay(UNDO_FADE_MS)
        mutable.update { it.copy(undo = null) }
    }

    suspend fun refresh(context: Context) {
        val token = token(context) ?: return
        if (!requests.tryLock()) return
        try {
            val result = runCatching { call(token, "GET", "/today") }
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

    private suspend fun call(token: String, method: String, path: String, body: String? = null): Counts = withContext(Dispatchers.IO) {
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
            parse(status, text)
        } finally { connection.disconnect() }
    }

    fun parse(status: Int, text: String): Counts {
        // A Wi-Fi login page answers with HTML; treat it like a missing connection, never as zero visitors.
        val json = runCatching { JSONObject(text) }.getOrNull() ?: throw IOException("Unexpected answer")
        if (status == 401) throw ApiException(status, "Zugang ungültig. Bitte in der App neu verbinden.")
        if (status >= 400) throw ApiException(status, json.optString("text", "Fehler $status"))
        if (!json.has("u15") || !json.has("o15")) throw IOException("Unexpected answer")
        return Counts(json.getInt("u15"), json.getInt("o15"))
    }
}
