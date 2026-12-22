package de.nbross.chaxterlog

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Bundle

/** Android's own media controls on the lock screen, filled with the music of the Chaxter. */
class MusicControls(private val context: Context) {
    private val manager = context.getSystemService(NotificationManager::class.java)
    private var session: MediaSession? = null
    private var shown: Song? = null

    init {
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "Musik", NotificationManager.IMPORTANCE_LOW).apply {
            description = "Musik im Chaxter steuern"
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        })
    }

    fun show(song: Song?) {
        if (song == null) return close()
        val session = session ?: open()
        session.setMetadata(MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, song.title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, song.subtitle)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, song.duration ?: -1)
            .apply { if (song.cover != null) putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, song.cover) }
            .build())
        // From Android 13 on the keys come from here, before that from the notification's actions.
        session.setPlaybackState(PlaybackState.Builder()
            .setState(if (song.playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED, song.position, if (song.playing) 1f else 0f, song.at)
            .setActions(PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SKIP_TO_PREVIOUS)
            .apply { if (song.volume != null) for (key in listOf(MusicKey.Quieter, MusicKey.Louder)) addCustomAction(key.id, key.label, key.icon) }
            .build())
        // A new position alone needs no new notification; it would also bring back one that was swiped away.
        if (shown?.look() != song.look()) manager.notify(ID, notification(song, session))
        shown = song
    }

    fun close() {
        session?.release()
        session = null
        shown = null
        manager.cancel(ID)
    }

    private val Song.subtitle get() = note ?: artist
    private fun Song.look() = listOf(title, subtitle, playing, cover, volume == null)

    private fun open() = MediaSession(context, "ChaxterLog").apply {
        setCallback(object : MediaSession.Callback() {
            override fun onPlay() = Music.press(context, MusicKey.Play)
            override fun onPause() = Music.press(context, MusicKey.Pause)
            override fun onSkipToNext() = Music.press(context, MusicKey.Next)
            override fun onSkipToPrevious() = Music.press(context, MusicKey.Previous)
            override fun onCustomAction(action: String, extras: Bundle?) { MusicKey.entries.find { it.id == action }?.let { Music.press(context, it) } }
        })
        isActive = true
        session = this
    }

    private fun notification(song: Song, session: MediaSession): Notification {
        val keys = listOf(MusicKey.Previous, if (song.playing) MusicKey.Pause else MusicKey.Play, MusicKey.Next) +
            if (song.volume != null) listOf(MusicKey.Quieter, MusicKey.Louder) else emptyList()
        return Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_music)
            .setContentTitle(song.title)
            .setContentText(song.subtitle)
            .setSubText("Musik im Chaxter")
            .setLargeIcon(song.cover)
            .setContentIntent(PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE))
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOnlyAlertOnce(true).setShowWhen(false)
            .setActions(*keys.map { Notification.Action.Builder(Icon.createWithResource(context, it.icon), it.label, CounterService.action(context, it.id)).build() }.toTypedArray())
            .setStyle(Notification.MediaStyle().setMediaSession(session.sessionToken).setShowActionsInCompactView(0, 1, 2))
            .build()
    }

    private companion object {
        const val CHANNEL = "music"
        const val ID = 2
    }
}
