package de.nbross.chaxterlog

import android.content.Context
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
import org.json.JSONObject

/** A song in the list. The player has already loaded a [fixed] one, so it stays where it is. */
data class Entry(val id: String, val title: String, val artist: String, val fixed: Boolean)

data class SongList(
    /** Null until the first answer. */
    val entries: List<Entry>? = null,
    val current: String = "",
    /** Songs just taken off the list that can still be brought back. */
    val leaving: Set<String> = emptySet(),
    val message: String = "",
)

/** The upcoming songs of the Chaxter for [SongsActivity]. Changes show at once and are sent one after the other. */
object Songs {
    private const val MESSAGE_MS = 4_000L
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val requests = Mutex()
    private val removals = mutableMapOf<String, Job>()
    private var message: Job? = null
    private var dragging = false
    // An answer asked for before the latest change would show the old list again.
    private var changes = 0
    private val mutable = MutableStateFlow(SongList())
    val state = mutable.asStateFlow()

    suspend fun refresh(context: Context) {
        val token = Counter.token(context) ?: return
        val change = changes
        val result = runCatching { requests.withLock { Counter.request(token, "GET", "/music/queue") } }
        if (change != changes || dragging) return
        result.onSuccess { json -> mutable.update { parse(json).copy(leaving = it.leaving, message = it.message) } }
        result.onFailure { if (state.value.entries == null) say(describe(it)) }
    }

    fun parse(json: JSONObject): SongList {
        val items = json.getJSONArray("items")
        return SongList(
            List(items.length()) { items.getJSONObject(it).run { Entry(getString("id"), getString("title"), optString("artist"), optBoolean("fixed")) } },
            if (json.isNull("title")) "" else Music.label(json.getString("title"), json.optString("artist")),
        )
    }

    fun grab() { dragging = true; changes++ }

    /** Swaps places on screen while a finger drags [id] over [over]. */
    fun drag(id: String, over: String) = mutable.update { list ->
        val entries = list.entries.orEmpty().toMutableList()
        val from = entries.indexOfFirst { it.id == id }
        val to = entries.indexOfFirst { it.id == over }
        if (from < 0 || to < 0 || entries[to].fixed) return
        entries.add(to, entries.removeAt(from))
        list.copy(entries = entries)
    }

    fun drop(context: Context, id: String) { dragging = false; place(context, id) }

    fun playNext(context: Context, id: String) {
        val entries = state.value.entries.orEmpty()
        val song = entries.find { it.id == id && !it.fixed } ?: return
        val (fixed, free) = (entries - song).partition { it.fixed }
        mutable.update { it.copy(entries = fixed + song + free) }
        place(context, id)
    }

    /** Takes a song off the list once the time to undo is over. */
    fun remove(context: Context, id: String) {
        mutable.update { it.copy(leaving = it.leaving + id) }
        removals[id] = scope.launch {
            delay(UNDO_MS)
            removals -= id
            mutable.update { list -> list.copy(entries = list.entries?.filter { it.id != id }, leaving = list.leaving - id) }
            send(context, JSONObject().put("action", "remove").put("id", id))
        }
    }

    fun keep(id: String) {
        removals.remove(id)?.cancel()
        mutable.update { it.copy(leaving = it.leaving - id) }
    }

    private fun place(context: Context, id: String) {
        val entries = state.value.entries.orEmpty()
        val at = entries.indexOfFirst { it.id == id }
        if (at < 0) return
        val body = JSONObject().put("action", "move").put("id", id).put("after", if (at == 0) JSONObject.NULL else entries[at - 1].id)
        scope.launch { send(context, body) }
    }

    private suspend fun send(context: Context, body: JSONObject) {
        val token = Counter.token(context) ?: return
        val change = ++changes
        runCatching { requests.withLock { Counter.request(token, "POST", "/music", body.toString()) } }.onFailure { say(describe(it)) }
        // Only after the last change, so quick changes do not jump back in between. Also corrects the screen after a failure.
        if (change == changes) { refresh(context); Music.refresh(context) }
    }

    private fun describe(error: Throwable) = (error as? ApiException)?.message ?: "Keine Verbindung"

    private fun say(text: String) {
        message?.cancel()
        mutable.update { it.copy(message = text) }
        message = scope.launch { delay(MESSAGE_MS); mutable.update { it.copy(message = "") } }
    }
}
