package de.nbross.chaxterlog

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import sh.calvin.reorderable.ReorderableCollectionItemScope
import sh.calvin.reorderable.ReorderableItem
import sh.calvin.reorderable.rememberReorderableLazyListState

/** The upcoming songs, also above the lock screen: choose the next one, change the order, take songs off. */
class SongsActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            MaterialTheme(if (isSystemInDarkTheme()) Dark else Light) {
                Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) { SongsScreen { finish() } }
            }
        }
    }

    // Otherwise it would cover the counter the next time the screen goes on.
    override fun onStop() { super.onStop(); if (!isChangingConfigurations) finish() }
}

@Composable
private fun SongsScreen(close: () -> Unit) {
    val context = LocalContext.current
    val haptics = LocalHapticFeedback.current
    val list by Songs.state.collectAsState()
    val owner = LocalLifecycleOwner.current
    LaunchedEffect(owner) { owner.repeatOnLifecycle(Lifecycle.State.RESUMED) { while (true) { Songs.refresh(context); delay(5_000) } } }

    val scroll = rememberLazyListState()
    val order = rememberReorderableLazyListState(scroll) { from, to ->
        Songs.drag(from.key as String, to.key as String)
        haptics.performHapticFeedback(HapticFeedbackType.SegmentFrequentTick)
    }
    Column(Modifier.safeDrawingPadding()) {
        Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 8.dp, top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Nächste Lieder", Modifier.weight(1f), style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            IconButton(close) { Icon(painterResource(R.drawable.ic_remove), "Schließen") }
        }
        Column(Modifier.padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            if (list.current.isNotEmpty()) Text("Jetzt: ${list.current}", maxLines = 1, overflow = TextOverflow.Ellipsis)
            when {
                list.message.isNotEmpty() -> Text(list.message, color = MaterialTheme.colorScheme.error)
                list.entries == null -> Text("Wird geladen …")
                list.entries!!.isEmpty() -> Text(if (list.current.isEmpty()) "Gerade läuft keine Musik." else "Danach ist die Liste leer.")
                else -> Text("Antippen: kommt als Nächstes. Am Griff ziehen: Reihenfolge ändern.", style = MaterialTheme.typography.bodySmall)
            }
        }
        LazyColumn(Modifier.fillMaxSize(), scroll, PaddingValues(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            items(list.entries.orEmpty(), key = { it.id }) { entry ->
                ReorderableItem(order, key = entry.id, enabled = !entry.fixed) { held ->
                    Surface(Modifier.fillMaxWidth().height(60.dp), RoundedCornerShape(14.dp), MaterialTheme.colorScheme.surfaceContainerHighest, shadowElevation = if (held) 8.dp else 0.dp) {
                        if (entry.id in list.leaving) Undo(entry) else Song(entry)
                    }
                }
            }
        }
    }
}

@Composable
private fun ReorderableCollectionItemScope.Song(entry: Entry) {
    val context = LocalContext.current
    val haptics = LocalHapticFeedback.current
    Row(verticalAlignment = Alignment.CenterVertically) {
        if (entry.fixed) Box(Modifier.size(16.dp))
        else Box(
            Modifier.size(52.dp, 60.dp).draggableHandle(
                onDragStarted = { Songs.grab(); haptics.performHapticFeedback(HapticFeedbackType.GestureThresholdActivate) },
                onDragStopped = { Songs.drop(context, entry.id) },
            ),
            Alignment.Center,
        ) { Icon(painterResource(R.drawable.ic_drag), "${entry.title} verschieben") }
        Column(
            Modifier.weight(1f).fillMaxHeight().clickable(!entry.fixed, onClickLabel = "Als Nächstes spielen") {
                haptics.performHapticFeedback(HapticFeedbackType.LongPress); Songs.playNext(context, entry.id)
            },
            Arrangement.Center,
        ) {
            Text(entry.title, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val line = listOf(if (entry.fixed) "Kommt gleich" else "", entry.artist).filter { it.isNotEmpty() }.joinToString(" · ")
            if (line.isNotEmpty()) Text(line, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (!entry.fixed) IconButton({ Songs.remove(context, entry.id) }) { Icon(painterResource(R.drawable.ic_remove), "${entry.title} entfernen") }
    }
}

/** Covers the whole row while its time runs down, like undo on the counting buttons. */
@Composable
private fun Undo(entry: Entry) {
    val left = remember { Animatable(1f) }
    LaunchedEffect(Unit) { left.animateTo(0f, tween(UNDO_MS.toInt(), easing = LinearEasing)) }
    Box(Modifier.fillMaxSize().clip(RoundedCornerShape(14.dp)).background(Color(0xFF003F55)).clickable { Songs.keep(entry.id) }) {
        Box(Modifier.fillMaxHeight().fillMaxWidth(left.value).background(Petrol))
        Row(Modifier.fillMaxSize().padding(horizontal = 16.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
            Icon(painterResource(R.drawable.ic_undo), null, tint = Color.White)
            Text("Rückgängig", color = Color.White, fontWeight = FontWeight.SemiBold)
            Text(entry.title, Modifier.weight(1f), color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}
