package de.nbross.chaxterlog

import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.core.content.edit
import androidx.core.view.children
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ServiceController
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLConnection
import java.net.URLStreamHandler
import java.time.Duration
import java.util.concurrent.CopyOnWriteArrayList

/** Runs the real service and notification against a server that only exists in this test. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "xxhdpi", application = Application::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class NotificationTest {
    private val app: Application = RuntimeEnvironment.getApplication()
    private lateinit var service: ServiceController<CounterService>

    @Before fun start() {
        installServer
        requests.clear(); visits = 5; reject = false; rejectMusic = false; music = SONG
        Counter.prefs(app).edit { putString("token", "chx_" + "a".repeat(64)) }
        service = Robolectric.buildService(CounterService::class.java, Intent()).create()
        until { Counter.state.value.counts?.u15 == 5 }
    }

    @After fun stop() { service.destroy(); Counter.disconnect(app) }

    @Test fun undoRunsDownInFourSeconds() {
        assertEquals("nothing counted yet", View.GONE, area(R.id.u15_undo))
        tap("u15"); settle()
        assertEquals("still counting", View.GONE, area(R.id.u15_undo)); save("nach-dem-zaehlen")
        assertEquals(listOf("Nico", "18:32"), listOf(R.id.u15_last, R.id.u15_time).map { content().findViewById<TextView>(it).text.toString() })
        pass(1_000)
        assertTrue("undo appears: ${left()}", left() >= UNDO_STEPS - 1); assertEquals(View.VISIBLE, area(R.id.u15_undo))
        assertEquals("only over the tapped button", View.GONE, area(R.id.o15_undo))
        pass(2_000)
        assertTrue("half way: ${left()}", left() in 2..5)
        pass(1_900)
        assertEquals(0, left()); assertEquals("still catches a late tap", View.VISIBLE, area(R.id.u15_undo))
        tap("undo-u15"); settle()
        assertEquals("a late tap does nothing", 0, sent("/undo").size)
        pass(600)
        assertTrue(Counter.state.value.undo.isEmpty()); assertEquals(View.GONE, area(R.id.u15_undo))
    }

    @Test fun aGroupIsCountedByQuickTapsAndTakenBackTogether() {
        repeat(3) { tap("u15"); pass(700) }
        until { visits == 8 }
        pass(2_000)
        assertEquals("Rückgängig (3)", content().findViewById<TextView>(R.id.u15_undo_label).text.toString()); save("gruppe")
        tap("undo-u15"); tap("undo-u15"); until { visits == 5 }; settle()
        assertEquals(List(3) { """/undo {"group":"u15"}""" }, sent("/undo"))
    }

    @Test fun aTapJustAsUndoAppearsStillCounts() {
        tap("u15"); pass(1_100)
        tap("undo-u15"); until { visits == 7 }
        assertEquals(0, sent("/undo").size)
        pass(1_700); tap("undo-u15"); until { visits == 5 }
    }

    @Test fun bothButtonsHaveTheirOwnUndo() {
        tap("o15"); tap("u15"); until { visits == 7 }; pass(1_800)
        assertEquals(listOf(View.VISIBLE, View.VISIBLE), listOf(area(R.id.o15_undo), area(R.id.u15_undo)))
        tap("undo-o15"); until { visits == 6 }; settle()
        assertEquals(listOf("""/undo {"group":"o15"}"""), sent("/undo"))
    }

    @Test fun aNewGroupStartsAtOne() {
        tap("u15"); tap("u15"); until { visits == 7 }; pass(6_000)
        tap("u15"); until { visits == 8 }; pass(1_800)
        tap("undo-u15"); until { visits == 7 }; settle()
        assertEquals(1, sent("/undo").size)
    }

    @Test fun aTapThatWasNotCountedCannotBeTakenBack() {
        reject = true
        tap("u15"); pass(1_700); tap("undo-u15")
        until { Counter.state.value.message.contains("nicht gezählt") }; settle()
        assertEquals("must not take back an earlier visitor", 0, sent("/undo").size)
    }

    @Test fun theMusicKeysSteerTheChaxter() {
        until { Music.state.value != null }; settle()
        assertEquals(listOf("Crno Oko", "Nucci"), listOf(Notification.EXTRA_TITLE, Notification.EXTRA_TEXT).map { player()!!.extras.getString(it) })
        assertEquals("Pause", keys().findViewById<View>(R.id.toggle).contentDescription); save("musik-klein", keys()); save("musik-liste", list())
        tap("pause"); settle()
        assertEquals("shown at once", "Abspielen", keys().findViewById<View>(R.id.toggle).contentDescription)
        tap("next"); until { sent("/music {").size == 2 }
        assertEquals(listOf("""/music {"action":"pause"}""", """/music {"action":"next"}"""), sent("/music {"))
    }

    @Test fun quickVolumeTapsAreSentOnce() {
        until { Music.state.value != null }
        repeat(3) { tap("louder") }; settle()
        assertEquals("55 %", keys().findViewById<TextView>(R.id.level).text.toString())
        pass(300); until { sent("/music {").isNotEmpty() }; settle()
        assertEquals(1, sent("/music {").size)
        assertTrue(sent("/music {").single().let { "\"volume\"" in it && "55" in it })
    }

    @Test fun unfoldedTheMusicListsTheNextSongs() {
        until { Music.state.value != null }; settle()
        assertEquals("Crno Oko · Nucci", list().findViewById<TextView>(R.id.song).text.toString())
        assertEquals(listOf("1.  Tango · Voyage", "2.  Radio"), nextSongs())
        music = SONG.replace(Regex(""""next":\[.*]"""), """"next":[]""")
        pass(10_000); until { Music.state.value!!.next.isEmpty() }; settle()
        assertEquals(emptyList<String>(), nextSongs())
        assertEquals("Danach ist die Liste leer", list().findViewById<TextView>(R.id.next_title).text.toString())
    }

    @Test fun theListIsReorderedAndSongsCanComeBack() {
        load()
        assertEquals(listOf("a", "b", "c", "d"), songs())
        Songs.playNext(app, "d")
        assertEquals("behind the one the player already holds", listOf("a", "d", "b", "c"), songs())
        until { moves().size == 1 }; settle()
        Songs.grab(); Songs.drag("d", "b"); Songs.drag("d", "c"); Songs.drag("d", "a")
        assertEquals("not in front of the fixed one", listOf("a", "b", "c", "d"), songs())
        Songs.drop(app, "d"); until { moves().size == 2 }; settle()
        assertEquals(listOf("a", "c"), moves().map { JSONObject(it.substringAfter(" ")).getString("after") })

        Songs.remove(app, "b"); pass(3_900); assertTrue("b" in songs()); Songs.keep("b"); pass(1_000); settle()
        assertEquals(0, sent("/music {").count { "remove" in it })
        Songs.remove(app, "b"); pass(4_000); assertEquals(listOf("a", "c", "d"), songs())
        until { sent("/music {").any { "remove" in it } }
    }

    @Test fun aRefusedChangeShowsTheRealListAgain() {
        load(); rejectMusic = true
        Songs.playNext(app, "c"); until { Songs.state.value.message == "Kein Abspielgerät" }
        until { songs() == listOf("a", "b", "c", "d") }
    }

    @Test fun aRefusedMusicKeySaysWhy() {
        until { Music.state.value != null }; settle()
        rejectMusic = true
        tap("next"); until { Music.state.value!!.note != null }; settle()
        assertEquals("Kein Abspielgerät", keys().findViewById<TextView>(R.id.note).text.toString()); save("musik-fehler", keys())
        pass(3_000); settle()
        assertEquals(View.GONE, keys().findViewById<View>(R.id.note).visibility)
    }

    @Test fun withoutAPlayerOnlyTheCounterIsShown() {
        until { Music.state.value != null }; settle()
        music = """{"available":false,"title":null}"""
        pass(10_000); until { Music.state.value == null }; settle()
        assertEquals("nothing left over, not even the group's head", 1, shadowOf(app.getSystemService(NotificationManager::class.java)).allNotifications.size)
        assertEquals(null, player())
        assertEquals("5", content().findViewById<TextView>(R.id.u15_value).text.toString())
    }

    private fun player(): Notification? = shadowOf(app.getSystemService(NotificationManager::class.java)).getNotification(2)
    private fun load() { runBlocking { withTimeout(5_000) { launch(Dispatchers.Default) { Songs.refresh(app) } } }; until { Songs.state.value.entries?.size == 4 } }
    private fun songs() = Songs.state.value.entries!!.map { it.id }
    private fun moves() = sent("/music {").filter { "\"move\"" in it }
    private fun keys() = player()!!.contentView.apply(app, FrameLayout(app))
    private fun list() = player()!!.bigContentView.apply(app, FrameLayout(app))
    private fun nextSongs() = list().findViewById<ViewGroup>(R.id.next).children.map { it.findViewById<TextView>(R.id.next_song).text.toString() }.toList()
    private fun tap(action: String) { service.get().onStartCommand(Intent().setAction(action), 0, 0) }
    private fun pass(ms: Long) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))
    private fun settle() { Thread.sleep(100); pass(260) }
    private fun until(done: () -> Boolean) {
        repeat(200) { shadowOf(Looper.getMainLooper()).idle(); if (done()) return; Thread.sleep(10) }
        throw AssertionError("Timed out: ${Counter.state.value} $requests")
    }
    private fun sent(path: String) = requests.filter { it.startsWith(path) }

    private fun content(): View {
        val notification: Notification = shadowOf(app.getSystemService(NotificationManager::class.java)).getNotification(1) ?: shadowOf(service.get()).lastForegroundNotification
        return notification.bigContentView.apply(app, FrameLayout(app))
    }
    private fun left() = content().findViewById<ProgressBar>(R.id.u15_timer).progress
    private fun area(id: Int) = content().findViewById<View>(id).visibility

    /** Pictures for looking at, as wide as on a Pixel lock screen, in app/build/notification. */
    private fun save(name: String, view: View = content()) {
        val width = (271 * app.resources.displayMetrics.density).toInt()
        view.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED))
        view.layout(0, 0, view.measuredWidth, view.measuredHeight)
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap).apply { drawColor(app.getColor(android.R.color.white)) })
        File("build/notification").apply { mkdirs() }.resolve("$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private companion object {
        val requests = CopyOnWriteArrayList<String>()
        @Volatile var visits = 5
        @Volatile var reject = false
        @Volatile var rejectMusic = false
        const val SONG = """{"available":true,"playing":true,"title":"Crno Oko","artist":"Nucci","next":[{"title":"Tango","artist":"Voyage"},{"title":"Radio","artist":""}],"position":30.5,"duration":132,"volume":40}"""
        @Volatile var music = SONG

        // The JVM accepts this only once.
        val installServer by lazy {
            URL.setURLStreamHandlerFactory { protocol -> if (protocol != "https") null else object : URLStreamHandler() { override fun openConnection(url: URL): URLConnection = Answer(url) } }
        }
    }

    private class Answer(url: URL) : HttpURLConnection(url) {
        private val body = ByteArrayOutputStream()
        private val result by lazy {
            val path = url.path.substringAfter("/v1")
            requests += "$path $body"
            if (path == "/music/queue") 200 to """{"available":true,"title":"Crno Oko","artist":"Nucci","items":[{"id":"a","title":"A","artist":"","fixed":true},{"id":"b","title":"B","artist":"X","fixed":false},{"id":"c","title":"C","artist":"","fixed":false},{"id":"d","title":"D","artist":"","fixed":false}]}"""
            else if (path == "/music" && body.size() > 0 && rejectMusic) 400 to """{"text":"Kein Abspielgerät"}"""
            else if (path == "/music") 200 to (if (body.size() > 0) """{"text":"Erledigt."}""" else music)
            else if (path == "/visit" && reject) { Thread.sleep(300); 400 to """{"text":"abgelehnt"}""" }
            else {
                if (path == "/visit") visits++ else if (path == "/undo") visits--
                200 to """{"u15":$visits,"o15":123,"last":{"u15":{"name":"Nico","at":"2026-12-22T17:32:00.000Z"},"o15":{"name":"Annalena-Sophie","at":"2026-12-22T17:30:00.000Z"}}}"""
            }
        }
        override fun connect() = Unit
        override fun disconnect() = Unit
        override fun usingProxy() = false
        override fun getOutputStream() = body
        override fun getResponseCode() = result.first
        override fun getInputStream() = ByteArrayInputStream(result.second.toByteArray())
        override fun getErrorStream() = inputStream
    }
}
