package de.nbross.chaxterlog

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.SystemClock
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
import java.net.HttpURLConnection
import java.net.URL

enum class MusicKey(val id: String, val label: String, val icon: Int) {
    Quieter("quieter", "Leiser", R.drawable.ic_quieter),
    Previous("previous", "Vorheriges Lied", R.drawable.ic_previous),
    Play("play", "Abspielen", R.drawable.ic_play),
    Pause("pause", "Pause", R.drawable.ic_pause),
    Next("next", "Nächstes Lied", R.drawable.ic_next),
    Louder("louder", "Lauter", R.drawable.ic_louder),
}

/** The song in the Chaxter. [position] belongs to the moment [at] on the phone's running clock. */
data class Song(
    val title: String, val artist: String, val image: String?, val playing: Boolean,
    val position: Long, val duration: Long?, val volume: Int?, val at: Long, val cover: Bitmap? = null,
    /** Shown for a moment instead of the artist: the new volume, or why a tap did nothing. */
    val note: String? = null,
)

/** Steers the music of the Chaxter through ChaxterLog; the phone itself plays nothing. Null while no device plays. */
object Music {
    private const val VOLUME_STEP = 5
    private const val NOTE_MS = 3_000L
    // The player needs a moment until it reports the new song.
    private const val SETTLE_MS = 1_500L
    private const val COVER_PX = 400

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val requests = Mutex()
    private var volume: Job? = null
    private var note: Job? = null
    // An answer asked for before the latest tap would show the old state again.
    private var taps = 0
    private var quietUntil = 0L
    private val mutable = MutableStateFlow<Song?>(null)
    val state = mutable.asStateFlow()

    fun clear() { taps++; quietUntil = 0; volume?.cancel(); note?.cancel(); mutable.value = null }

    fun press(context: Context, key: MusicKey) {
        val song = state.value ?: return
        quietUntil = SystemClock.elapsedRealtime() + SETTLE_MS
        when (key) {
            MusicKey.Quieter, MusicKey.Louder -> {
                val level = ((song.volume ?: return) + if (key == MusicKey.Louder) VOLUME_STEP else -VOLUME_STEP).coerceIn(0, 100)
                taps++
                mutable.value = song.copy(volume = level)
                note("Lautstärke $level %")
                // Quick taps add up; only the last one is sent.
                volume?.cancel()
                volume = scope.launch { delay(300); send(context, JSONObject().put("action", "volume").put("level", level)) }
            }
            else -> {
                taps++
                if (key == MusicKey.Play || key == MusicKey.Pause) mutable.value = song.at(SystemClock.elapsedRealtime()).copy(playing = key == MusicKey.Play)
                scope.launch { send(context, JSONObject().put("action", key.id)) }
            }
        }
    }

    private suspend fun send(context: Context, body: JSONObject) {
        val token = Counter.token(context) ?: return
        val tap = taps
        // Not repeated on failure: a second "next" would skip one more song.
        val result = runCatching { requests.withLock { Counter.request(token, "POST", "/music", body.toString()) } }
        result.onFailure { note((it as? ApiException)?.message ?: "Keine Verbindung") }
        delay(SETTLE_MS)
        if (tap == taps) refresh(context)
    }

    suspend fun refresh(context: Context) {
        val token = Counter.token(context) ?: return
        if (SystemClock.elapsedRealtime() < quietUntil) return
        val tap = taps
        // A server without music controls or a lost connection changes nothing on screen.
        val json = runCatching { Counter.request(token, "GET", "/music") }.getOrNull() ?: return
        if (tap != taps) return
        val new = parse(json, SystemClock.elapsedRealtime())
        val old = state.value
        val cover = old?.cover?.takeIf { old.image == new?.image }
        mutable.value = new?.copy(cover = cover, note = old?.note)
        if (new?.image != null && cover == null) scope.launch {
            val loaded = load(new.image) ?: return@launch
            mutable.update { if (it?.image == new.image) it.copy(cover = loaded) else it }
        }
    }

    fun parse(json: JSONObject, now: Long): Song? {
        if (!json.optBoolean("available") || json.isNull("title")) return null
        return Song(
            json.getString("title"), if (json.isNull("artist")) "" else json.getString("artist"),
            if (json.isNull("image")) null else json.getString("image").takeIf { it.startsWith("https://") },
            json.optBoolean("playing"), (json.optDouble("position", 0.0) * 1000).toLong(),
            if (json.isNull("duration")) null else (json.getDouble("duration") * 1000).toLong(),
            if (json.isNull("volume")) null else json.getInt("volume"), now,
        )
    }

    /** Looks again right after the song ends, so the next title does not appear late. */
    fun nextLook(usual: Long): Long {
        val song = state.value ?: return usual
        val left = (song.duration ?: return usual) - song.at(SystemClock.elapsedRealtime()).position
        return if (song.playing && left > 0) minOf(usual, left + SETTLE_MS) else usual
    }

    private fun Song.at(now: Long) = copy(position = if (playing) position + now - at else position, at = now)

    private fun note(text: String) {
        note?.cancel()
        mutable.update { it?.copy(note = text) }
        note = scope.launch { delay(NOTE_MS); mutable.update { it?.copy(note = null) } }
    }

    private suspend fun load(url: String): Bitmap? = withContext(Dispatchers.IO) {
        runCatching {
            val connection = URL(url).openConnection() as HttpURLConnection
            connection.connectTimeout = 8_000
            connection.readTimeout = 8_000
            val bytes = try { connection.inputStream.use { it.readBytes() } } finally { connection.disconnect() }
            val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, size)
            var shrink = 1
            while (minOf(size.outWidth, size.outHeight) / (shrink * 2) >= COVER_PX) shrink *= 2
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = shrink })
        }.getOrNull()
    }
}
