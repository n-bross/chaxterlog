package de.nbross.chaxterlog

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import android.view.View
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch

/** Keeps the counter notification visible and its totals current while the phone is at the workplace. */
class CounterService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var polling: Job? = null
    private val music by lazy { MusicControls(this) }
    private var startedAt = 0L
    // Totals only matter while someone can see them, so nothing runs while the screen is off.
    private val screen = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) = if (intent.action == Intent.ACTION_SCREEN_ON) poll() else { polling?.cancel(); Unit }
    }

    override fun onCreate() {
        super.onCreate()
        startedAt = SystemClock.elapsedRealtime()
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL, "Zähler", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "Dauerhafte Mitteilung mit den Zählknöpfen"
                setSound(null, null)
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            },
        )
        show()
        running.value = true
        // Android drops updates that come too fast; the pause merges them, and the latest state always follows.
        scope.launch { Counter.state.collect { show(); delay(250) } }
        scope.launch { Music.state.collect { music.show(it); delay(250) } }
        ContextCompat.registerReceiver(this, screen, IntentFilter(Intent.ACTION_SCREEN_ON).apply { addAction(Intent.ACTION_SCREEN_OFF) }, ContextCompat.RECEIVER_NOT_EXPORTED)
        if (getSystemService(PowerManager::class.java).isInteractive) poll()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Every startForegroundService call must be answered, also when the service already runs.
        // It also brings the notification back after a swipe (possible since Android 14).
        show()
        when (intent?.action) {
            U15 -> Counter.count(this, Group.U15)
            O15 -> Counter.count(this, Group.O15)
            UNDO_U15 -> Counter.undoTaps(this, Group.U15)
            UNDO_O15 -> Counter.undoTaps(this, Group.O15)
            else -> MusicKey.entries.find { it.id == intent?.action }?.let { Music.press(this, it) }
        }
        if (Counter.token(this) == null) stopSelf()
        return START_STICKY
    }

    override fun onDestroy() {
        running.value = false
        unregisterReceiver(screen)
        scope.cancel()
        music.close()
        Music.clear()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun poll() {
        polling?.cancel()
        polling = scope.launch {
            launch { while (true) { Music.refresh(this@CounterService); delay(Music.nextLook(POLL_MS)) } }
            while (true) {
                // Safety net when the departure was never noticed.
                if (SystemClock.elapsedRealtime() - startedAt > MAX_MS) return@launch stopSelf()
                Counter.refresh(this@CounterService)
                delay(POLL_MS)
            }
        }
    }

    private fun show() {
        val type = if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0
        ServiceCompat.startForeground(this, ID, notification(Counter.state.value), type)
    }

    private fun action(name: String) = action(this, name)

    private fun notification(state: CounterState): Notification {
        return NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_tally)
            .setColor(getColor(R.color.petrol))
            .setContentTitle("Ü15: ${state.o15} · U15: ${state.u15}")
            .setContentText(state.status)
            .setContentIntent(PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE))
            .setDeleteIntent(action(SHOW))
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false)
            // Normal notifications hide their buttons while collapsed, so the buttons are the content itself.
            .setStyle(NotificationCompat.DecoratedCustomViewStyle())
            .setCustomContentView(views(R.layout.notification_small, state))
            .setCustomBigContentView(views(R.layout.notification_big, state).apply { setTextViewText(R.id.status, state.status) })
            .build()
    }

    private fun views(layout: Int, state: CounterState) = RemoteViews(packageName, layout).apply {
        setTextViewText(R.id.u15_value, state.u15)
        setTextViewText(R.id.o15_value, state.o15)
        setTextViewText(R.id.u15_last, state.counts?.lastU15?.name.orEmpty())
        setTextViewText(R.id.u15_time, state.counts?.lastU15?.time.orEmpty())
        setTextViewText(R.id.o15_last, state.counts?.lastO15?.name.orEmpty())
        setTextViewText(R.id.o15_time, state.counts?.lastO15?.time.orEmpty())
        setContentDescription(R.id.u15, "U15 plus eins, Stand ${state.u15}${state.counts?.lastU15.spoken()}")
        setContentDescription(R.id.o15, "Ü15 plus eins, Stand ${state.o15}${state.counts?.lastO15.spoken()}")
        setOnClickPendingIntent(R.id.u15, action(U15))
        setOnClickPendingIntent(R.id.o15, action(O15))
        undo(state, Group.U15, R.id.u15_undo, R.id.u15_timer, R.id.u15_icon, R.id.u15_undo_label)
        undo(state, Group.O15, R.id.o15_undo, R.id.o15_timer, R.id.o15_icon, R.id.o15_undo_label)
    }

    private fun Last?.spoken() = if (this == null) "" else ", zuletzt $name um $time"

    /** Undo covers the button once the tapping stops, like the book key of the Kasse. */
    private fun RemoteViews.undo(state: CounterState, group: Group, area: Int, timer: Int, icon: Int, label: Int) {
        val undo = state.undo[group]
        setViewVisibility(area, if (undo == null) View.GONE else View.VISIBLE)
        setProgressBar(timer, UNDO_STEPS, UNDO_STEPS - (undo?.step ?: UNDO_STEPS), false)
        val alpha = if (undo?.open == true) 255 else 90
        setInt(icon, "setImageAlpha", alpha)
        setTextViewText(label, if (undo != null && undo.taps > 1) "Rückgängig (${undo.taps})" else "Rückgängig")
        setTextColor(label, Color.argb(alpha, 255, 255, 255))
        setContentDescription(area, "${group.label} plus ${undo?.taps ?: 1} rückgängig machen")
        setOnClickPendingIntent(area, action(if (group == Group.U15) UNDO_U15 else UNDO_O15))
    }

    companion object {
        private const val CHANNEL = "counter"
        private const val ID = 1
        private const val U15 = "u15"
        private const val O15 = "o15"
        private const val UNDO_U15 = "undo-u15"
        private const val UNDO_O15 = "undo-o15"
        private const val SHOW = "show"
        private const val POLL_MS = 10_000L
        private const val MAX_MS = 14 * 60 * 60 * 1000L
        val running = MutableStateFlow(false)

        fun action(context: Context, name: String): PendingIntent = PendingIntent.getForegroundService(context, 0, Intent(context, CounterService::class.java).setAction(name), PendingIntent.FLAG_IMMUTABLE)
        fun start(context: Context) = ContextCompat.startForegroundService(context, Intent(context, CounterService::class.java).setAction(SHOW))
        fun stop(context: Context) { context.stopService(Intent(context, CounterService::class.java)) }
    }
}
