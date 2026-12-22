package de.nbross.chaxterlog

import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import android.widget.FrameLayout
import android.widget.ProgressBar
import androidx.core.content.edit
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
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
@Config(sdk = [35], application = Application::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class NotificationTest {
    private val app: Application = RuntimeEnvironment.getApplication()
    private lateinit var service: ServiceController<CounterService>

    @Before fun start() {
        installServer
        requests.clear(); visits = 5; reject = false
        Counter.prefs(app).edit { putString("token", "chx_" + "a".repeat(64)) }
        service = Robolectric.buildService(CounterService::class.java, Intent()).create()
        until { Counter.state.value.counts?.u15 == 5 }
    }

    @After fun stop() { service.destroy(); Counter.disconnect(app) }

    @Test fun undoRunsDownInFourSeconds() {
        assertEquals("nothing counted yet", UNDO_STEPS, veil())
        tap("u15"); settle()
        assertEquals(0, veil()); save("nach-dem-zaehlen")
        pass(2_000)
        assertTrue("half way: ${veil()}", veil() in 3..5); save("halb-abgelaufen")
        pass(2_300)
        assertEquals(UNDO_STEPS, veil()); save("abgelaufen")
        assertNull(Counter.state.value.undo)
        tap("undo"); settle()
        assertEquals("a late tap does nothing", 0, sent("/undo").size)
    }

    @Test fun undoTakesBackTheTappedGroupOnce() {
        tap("u15"); until { visits == 6 }
        tap("undo"); tap("undo"); until { visits == 5 }; settle()
        assertEquals(listOf("""/undo {"group":"u15"}"""), sent("/undo"))
        assertEquals(UNDO_STEPS, veil())
    }

    @Test fun everyTapRestartsTheTimer() {
        tap("u15"); settle(); pass(3_000)
        tap("u15"); settle(); pass(1_500)
        assertTrue("runs again: ${veil()}", veil() in 2..4)
        until { visits == 7 }
    }

    @Test fun aTapThatWasNotCountedCannotBeTakenBack() {
        reject = true
        tap("u15"); tap("undo")
        until { Counter.state.value.message.contains("nicht gezählt") }; settle()
        assertEquals("must not take back an earlier visitor", 0, sent("/undo").size)
    }

    private fun tap(action: String) { service.get().onStartCommand(Intent().setAction(action), 0, 0) }
    private fun pass(ms: Long) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))
    private fun settle() { Thread.sleep(100); pass(260) }
    private fun until(done: () -> Boolean) {
        repeat(200) { shadowOf(Looper.getMainLooper()).idle(); if (done()) return; Thread.sleep(10) }
        throw AssertionError("Timed out: ${Counter.state.value} $requests")
    }
    private fun sent(path: String) = requests.filter { it.startsWith(path) }

    private fun content(): View {
        val notification: Notification = shadowOf(app.getSystemService(NotificationManager::class.java)).allNotifications.lastOrNull() ?: shadowOf(service.get()).lastForegroundNotification
        return notification.bigContentView.apply(app, FrameLayout(app))
    }
    private fun veil() = content().findViewById<ProgressBar>(R.id.undo_timer).progress

    /** Pictures for looking at, in app/build/notification. */
    private fun save(name: String) {
        val view = content()
        val width = (360 * app.resources.displayMetrics.density).toInt()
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
            if (path == "/visit" && reject) 400 to """{"text":"abgelehnt"}"""
            else {
                if (path == "/visit") visits++ else if (path == "/undo") visits--
                200 to """{"u15":$visits,"o15":3}"""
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
