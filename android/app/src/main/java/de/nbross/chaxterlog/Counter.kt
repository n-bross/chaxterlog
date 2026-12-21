package de.nbross.chaxterlog

import android.content.Context
import android.content.SharedPreferences
import androidx.core.content.edit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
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

data class CounterState(
    val counts: Counts? = null,
    // Taps shown at once but not confirmed by the server yet.
    val pending: Counts = Counts(0, 0),
    val message: String = "",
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
        scope.launch {
            requests.withLock {
                val result = runCatching { retrying { call(token, "POST", "/visit", body) } }
                pend(-1)
                finish(result, "${group.label} +1 nicht gezählt")
            }
        }
    }

    fun undo(context: Context) {
        val token = token(context) ?: return
        // Not repeated on failure: a second undo would take back one more visitor.
        scope.launch { requests.withLock { finish(runCatching { call(token, "POST", "/undo", "{}") }, "Rückgängig unklar, Stand prüfen") } }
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
