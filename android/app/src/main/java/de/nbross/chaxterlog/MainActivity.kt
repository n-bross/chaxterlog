package de.nbross.chaxterlog

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts.RequestMultiplePermissions
import androidx.activity.result.contract.ActivityResultContracts.RequestPermission
import androidx.activity.result.contract.ActivityResultContracts.StartIntentSenderForResult
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedSecureTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private val Petrol = Color(0xFF007CA5)
private val Yellow = Color(0xFFFFFD24)
// Same neutral surfaces as the website; Material's defaults are tinted purple.
private val Light = lightColorScheme(primary = Petrol, background = Color(0xFFF7F7F6), surface = Color(0xFFF7F7F6), onSurfaceVariant = Color(0xFF151515), surfaceContainerHighest = Color.White, surfaceContainerHigh = Color.White, error = Color(0xFFC4372B))
private val Dark = darkColorScheme(primary = Color(0xFF5DCCEA), background = Color(0xFF0B0B0B), surface = Color(0xFF0B0B0B), onSurfaceVariant = Color(0xFFF3F3F3), surfaceContainerHighest = Color(0xFF1A1A1A), surfaceContainerHigh = Color(0xFF1D1D1D))

class MainActivity : ComponentActivity() {
    // Token handed over by the ChaxterLog website, waiting for the user's confirmation.
    private var offered by mutableStateOf<String?>(null)
    // Rises on every return to the app: permissions may have changed in the system settings.
    private var visits by mutableIntStateOf(0)
    private var onScreen by mutableStateOf(false)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        if (savedInstanceState == null) readOffer(intent)
        setContent {
            MaterialTheme(if (isSystemInDarkTheme()) Dark else Light) {
                Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) { App() }
            }
        }
    }

    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); readOffer(intent) }
    override fun onResume() {
        super.onResume()
        visits++; onScreen = true
        // Repairs the arrival detection, e.g. after location had been switched off.
        if (Arrival.enabled(this)) Arrival.register(this, startIfInside = false)
    }
    override fun onPause() { super.onPause(); onScreen = false }

    private fun readOffer(intent: Intent) { offered = intent.getStringExtra("token")?.takeIf(TOKEN::matches) }

    @Composable
    private fun App() {
        val context = LocalContext.current
        var connected by remember { mutableStateOf(Counter.token(context) != null) }
        Column(
            Modifier.safeDrawingPadding().verticalScroll(rememberScrollState()).padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp), horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Column(Modifier.widthIn(max = 520.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                Text("ChaxterLog", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
                if (connected) {
                    Counting(onScreen)
                    NotificationCard(visits)
                    ArrivalCard(visits)
                    Disconnect { connected = false }
                } else Connect { connected = true }
            }
        }
        offered?.let { token -> OfferDialog(token, connected, { offered = null }) { offered = null; connected = true } }
    }
}

@Composable
private fun Section(title: String, content: @Composable ColumnScope.() -> Unit) = Card(Modifier.fillMaxWidth()) {
    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        content()
    }
}

@Composable
private fun Problem(text: String) = Text(text, color = MaterialTheme.colorScheme.error)

@Composable
private fun Connect(done: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val input = rememberTextFieldState()
    var problem by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    Section("Mit deinem Konto verbinden") {
        Text("1. ChaxterLog im Browser öffnen und anmelden.\n2. Konto → Handy-Widget & Kurzbefehle → Token erstellen.\n3. „In ChaxterLog-App übernehmen“ antippen oder den Token kopieren und hier einfügen.")
        OutlinedButton({ context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://chaxterlog.jufo-grafing.de/konto"))) }) { Text("ChaxterLog öffnen") }
        OutlinedSecureTextField(input, Modifier.fillMaxWidth(), label = { Text("Token (chx_…)") })
        if (problem.isNotEmpty()) Problem(problem)
        Button(enabled = !busy && input.text.isNotBlank(), onClick = {
            val token = input.text.trim().toString()
            problem = ""
            if (!TOKEN.matches(token)) problem = "Das ist kein vollständiger Token. Er beginnt mit chx_."
            else scope.launch {
                busy = true
                runCatching { Counter.connect(context, token) }.onSuccess { done() }.onFailure { problem = connectProblem(it) }
                busy = false
            }
        }) { Text(if (busy) "Wird geprüft …" else "Verbinden") }
    }
}

private fun connectProblem(error: Throwable) = when ((error as? ApiException)?.status) {
    null -> "Keine Verbindung zu ChaxterLog."
    401 -> "Dieser Token ist ungültig oder wurde gelöscht."
    else -> error.message.orEmpty()
}

@Composable
private fun OfferDialog(token: String, replaces: Boolean, dismiss: () -> Unit, done: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var problem by remember { mutableStateOf("") }
    // Any website can open this dialog, so nothing changes without a tap.
    AlertDialog(
        onDismissRequest = dismiss,
        title = { Text("App verbinden?") },
        text = { Text(problem.ifEmpty { if (replaces) "Der bisherige Zugang auf diesem Handy wird ersetzt." else "Nur bestätigen, wenn du das gerade selbst in ChaxterLog angetippt hast." }) },
        confirmButton = { Button({ scope.launch { runCatching { Counter.connect(context, token) }.onSuccess { done() }.onFailure { problem = connectProblem(it) } } }) { Text("Verbinden") } },
        dismissButton = { TextButton(dismiss) { Text("Abbrechen") } },
    )
}

@Composable
private fun Counting(visible: Boolean) {
    val context = LocalContext.current
    val haptics = LocalHapticFeedback.current
    val state by Counter.state.collectAsState()
    LaunchedEffect(visible) { while (visible) { Counter.refresh(context); delay(10_000) } }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        for ((group, value) in listOf(Group.U15 to state.u15, Group.O15 to state.o15)) Button(
            { haptics.performHapticFeedback(HapticFeedbackType.LongPress); Counter.count(context, group) },
            Modifier.weight(1f).height(150.dp).semantics { contentDescription = "${group.label} plus eins, Stand $value" },
            shape = RoundedCornerShape(24.dp), colors = ButtonDefaults.buttonColors(Petrol, Color.White),
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text("${group.label} +1", fontSize = 18.sp)
                Text(value, color = Yellow, fontSize = 52.sp, fontWeight = FontWeight.Bold, maxLines = 1)
            }
        }
    }
    Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) {
        if (state.message.isEmpty()) Text(state.status, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
        else Text(state.message, Modifier.weight(1f), color = MaterialTheme.colorScheme.error)
        OutlinedButton({ Counter.undo(context) }) { Text("Rückgängig") }
    }
}

@Composable
private fun NotificationCard(visits: Int) {
    val context = LocalContext.current
    val running by CounterService.running.collectAsState()
    var denied by remember(visits) { mutableStateOf(false) }
    val ask = rememberLauncherForActivityResult(RequestPermission()) { if (it) CounterService.start(context) else denied = true }
    Section("Zähler als Mitteilung") {
        val toggle = { on: Boolean ->
            if (!on) CounterService.stop(context)
            else if (Build.VERSION.SDK_INT >= 33 && !Arrival.granted(context, Manifest.permission.POST_NOTIFICATIONS)) ask.launch(Manifest.permission.POST_NOTIFICATIONS)
            else CounterService.start(context)
        }
        // The whole row is the switch, so screen readers announce it with its text.
        Row(Modifier.toggleable(running, role = Role.Switch, onValueChange = toggle), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Zählknöpfe in der Mitteilungsleiste und auf dem Sperrbildschirm", Modifier.weight(1f))
            Switch(running, null)
        }
        if (denied) {
            Problem("Mitteilungen sind für ChaxterLog gesperrt.")
            OutlinedButton({ context.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)) }) { Text("Einstellungen öffnen") }
        }
    }
}

@Composable
private fun ArrivalCard(visits: Int) {
    val context = LocalContext.current
    var enabled by remember { mutableStateOf(Arrival.enabled(context)) }
    val allowed = remember(visits) { Arrival.allowed(context) }
    var problem by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var explain by remember { mutableStateOf(false) }

    fun store() = Arrival.saveHere(context) { error -> busy = false; problem = error.orEmpty(); if (error == null) enabled = true }
    // Android's own dialog for switching on location and its accuracy; arrival detection needs both.
    val improve = rememberLauncherForActivityResult(StartIntentSenderForResult()) { store() }
    fun save() {
        if (!Arrival.allowed(context)) { problem = "Dafür muss der Standort auf „Immer zulassen“ und „Genau“ stehen."; return }
        busy = true; problem = ""
        Arrival.checkSettings(context, ready = { store() }) { improve.launch(IntentSenderRequest.Builder(it).build()) }
    }
    // Android only offers "always" in a second step, after the normal location permission.
    val background = rememberLauncherForActivityResult(RequestPermission()) { save() }
    val foreground = rememberLauncherForActivityResult(RequestMultiplePermissions()) {
        if (Build.VERSION.SDK_INT >= 29 && Arrival.granted(context, Manifest.permission.ACCESS_FINE_LOCATION)) background.launch(Manifest.permission.ACCESS_BACKGROUND_LOCATION) else save()
    }

    Section("Automatisch bei Ankunft") {
        if (enabled) {
            Text("An. Der Zähler erscheint, wenn du ankommst, und verschwindet, wenn du gehst.")
            if (!allowed) Problem("Die Standort-Berechtigung fehlt, deshalb startet gerade nichts von selbst.")
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton({ explain = true }, enabled = !busy) { Text("Ort neu setzen") }
                TextButton({ Arrival.forget(context); enabled = false }) { Text("Ausschalten") }
            }
        } else {
            Text("Einmal einrichten, während du im Chaxter bist. Danach erscheint der Zähler bei jeder Ankunft von selbst.")
            Button({ explain = true }, enabled = !busy) { Text(if (busy) "Standort wird bestimmt …" else "Ich bin gerade im Chaxter") }
        }
        if (problem.isNotEmpty()) {
            Problem(problem)
            if (!allowed) OutlinedButton({ context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))) }) { Text("Einstellungen öffnen") }
        }
    }
    // Without notifications the counter would start on arrival but stay invisible.
    val permissions = arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION) +
        if (Build.VERSION.SDK_INT >= 33) arrayOf(Manifest.permission.POST_NOTIFICATIONS) else emptyArray()
    if (explain) AlertDialog(
        onDismissRequest = { explain = false },
        title = { Text("Standort im Hintergrund") },
        text = { Text("ChaxterLog verwendet deinen Standort, um den Zähler bei Ankunft im Chaxter einzublenden und beim Gehen auszublenden, auch wenn die App geschlossen ist oder nicht verwendet wird.\n\nDein Standort bleibt auf diesem Handy. Er wird weder an ChaxterLog noch an deine Kollegen gesendet.\n\nWähle danach „Genau“ und „Immer zulassen“.") },
        confirmButton = { Button({ explain = false; foreground.launch(permissions) }) { Text("Weiter") } },
        dismissButton = { TextButton({ explain = false }) { Text("Abbrechen") } },
    )
}

@Composable
private fun Disconnect(done: () -> Unit) {
    val context = LocalContext.current
    var ask by remember { mutableStateOf(false) }
    TextButton({ ask = true }) { Text("Von ChaxterLog trennen") }
    if (ask) AlertDialog(
        onDismissRequest = { ask = false },
        title = { Text("Verbindung trennen?") },
        text = { Text("Zum Zählen brauchst du danach einen neuen Token. Den alten kannst du in ChaxterLog unter Konto löschen.") },
        confirmButton = { Button({ ask = false; CounterService.stop(context); Arrival.forget(context); Counter.disconnect(context); done() }) { Text("Trennen") } },
        dismissButton = { TextButton({ ask = false }) { Text("Abbrechen") } },
    )
}
