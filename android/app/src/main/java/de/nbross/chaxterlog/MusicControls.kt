package de.nbross.chaxterlog

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.view.View
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat

/** The music keys on the lock screen, a notification as small as the counter. Unfolded it also lists the next songs. */
class MusicControls(private val context: Context) {
    private val manager = context.getSystemService(NotificationManager::class.java)
    private var shown: Song? = null

    init {
        // Android keeps the importance a channel was created with, so the one of version 1.5.0 is replaced.
        manager.deleteNotificationChannel("music")
        // Silent, but not of low importance: many phones hide such notifications on the lock screen.
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "Musik", NotificationManager.IMPORTANCE_DEFAULT).apply {
            description = "Musik im Chaxter steuern"
            setSound(null, null)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        })
    }

    fun show(song: Song?) {
        // A new position alone is not visible; showing it would also bring back a notification that was swiped away.
        val look = song?.copy(position = 0, at = 0)
        if (look == shown) return
        val first = shown == null
        shown = look
        if (look == null) { manager.cancel(ID); manager.cancel(HEAD_ID) } else {
            if (first) manager.notify(HEAD_ID, head())
            manager.notify(ID, notification(look))
        }
    }

    fun close() = show(null)

    /**
     * From Android 16 on, two loose notifications of an app are bundled into one line without keys, the counter included.
     * A group of its own prevents that; of a group with a single entry Android shows only the entry, never this head.
     */
    private fun head() = NotificationCompat.Builder(context, CHANNEL)
        .setSmallIcon(R.drawable.ic_music)
        .setContentTitle("Musik im Chaxter")
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setGroup(CHANNEL).setGroupSummary(true)
        .setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false)
        .build()

    private fun notification(song: Song) = NotificationCompat.Builder(context, CHANNEL)
        .setSmallIcon(R.drawable.ic_music)
        .setColor(context.getColor(R.color.petrol))
        .setContentTitle(song.title)
        .setContentText(song.artist)
        .setContentIntent(PendingIntent.getActivity(context, 0, Intent(context, SongsActivity::class.java), PendingIntent.FLAG_IMMUTABLE))
        .setCategory(NotificationCompat.CATEGORY_STATUS)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setGroup(CHANNEL)
        .setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false)
        .setStyle(NotificationCompat.DecoratedCustomViewStyle())
        .setCustomContentView(keys(R.layout.music_small, song))
        .setCustomBigContentView(keys(R.layout.music_big, song).apply {
            setTextViewText(R.id.song, Music.label(song.title, song.artist))
            setTextViewText(R.id.next_title, if (song.next.isEmpty()) "Danach ist die Liste leer" else "Als Nächstes  ·  Antippen zum Ändern")
            removeAllViews(R.id.next)
            song.next.forEachIndexed { index, next ->
                addView(R.id.next, RemoteViews(context.packageName, R.layout.music_next).apply { setTextViewText(R.id.next_song, "${index + 1}.  $next") })
            }
        })
        .build()

    private fun keys(layout: Int, song: Song) = RemoteViews(context.packageName, layout).apply {
        val toggle = if (song.playing) MusicKey.Pause else MusicKey.Play
        setImageViewResource(R.id.toggle, toggle.icon)
        setContentDescription(R.id.toggle, toggle.label)
        for ((view, key) in listOf(R.id.previous to MusicKey.Previous, R.id.toggle to toggle, R.id.skip to MusicKey.Next, R.id.quieter to MusicKey.Quieter, R.id.louder to MusicKey.Louder))
            setOnClickPendingIntent(view, CounterService.action(context, key.id))
        setViewVisibility(R.id.volume, if (song.volume == null) View.GONE else View.VISIBLE)
        setTextViewText(R.id.level, "${song.volume} %")
        setViewVisibility(R.id.note, if (song.note == null) View.GONE else View.VISIBLE)
        setTextViewText(R.id.note, song.note)
    }

    private companion object {
        const val CHANNEL = "music_keys"
        const val ID = 2
        const val HEAD_ID = 3
    }
}
