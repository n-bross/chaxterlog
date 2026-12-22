package de.nbross.chaxterlog

import android.Manifest
import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.os.Build
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.core.content.edit
import com.google.android.gms.common.api.ResolvableApiException
import com.google.android.gms.location.CurrentLocationRequest
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingEvent
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.LocationSettingsRequest
import com.google.android.gms.location.Priority

/** Starts the counter on arrival at the saved place and ends it on leaving. The place stays on the phone. */
object Arrival {
    // Below about 100 m indoor positioning jumps in and out of the circle.
    private const val RADIUS_M = 150f

    fun granted(context: Context, permission: String) = ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED
    fun allowed(context: Context) = granted(context, Manifest.permission.ACCESS_FINE_LOCATION) &&
        (Build.VERSION.SDK_INT < 29 || granted(context, Manifest.permission.ACCESS_BACKGROUND_LOCATION))
    fun enabled(context: Context) = Counter.prefs(context).contains("latitude")

    /** Calls [ask] with a system dialog when location or its accuracy is off, otherwise [ready]. */
    fun checkSettings(context: Context, ready: () -> Unit, ask: (PendingIntent) -> Unit) {
        val request = LocationSettingsRequest.Builder().addLocationRequest(LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 10_000).build()).build()
        LocationServices.getSettingsClient(context).checkLocationSettings(request)
            .addOnSuccessListener { ready() }
            .addOnFailureListener { if (it is ResolvableApiException) ask(it.resolution) else ready() }
    }

    /** Saves the current position as the workplace. The callback gets an error text, or null on success. */
    @SuppressLint("MissingPermission")
    fun saveHere(context: Context, done: (String?) -> Unit) {
        val request = CurrentLocationRequest.Builder().setPriority(Priority.PRIORITY_HIGH_ACCURACY).setDurationMillis(20_000).build()
        LocationServices.getFusedLocationProviderClient(context).getCurrentLocation(request, null)
            .addOnSuccessListener { here ->
                if (here == null || here.accuracy > 100) return@addOnSuccessListener done("Standort zu ungenau. Bitte am Fenster oder draußen vor der Tür noch einmal versuchen.")
                Counter.prefs(context).edit { putString("latitude", here.latitude.toString()); putString("longitude", here.longitude.toString()) }
                register(context) { error ->
                    // The user is here right now; waiting for Android to report the arrival can take minutes.
                    if (error != null) forget(context) else runCatching { CounterService.start(context) }
                    done(error)
                }
            }
            .addOnFailureListener { done("Standort nicht verfügbar. Bitte den Standort am Handy einschalten.") }
    }

    /** Looks up the position right now, because Android can report arrivals and departures late or miss them. */
    @SuppressLint("MissingPermission")
    fun check(context: Context) {
        val place = place(context)
        if (place == null || !allowed(context)) return
        val request = CurrentLocationRequest.Builder().setPriority(Priority.PRIORITY_HIGH_ACCURACY).setMaxUpdateAgeMillis(0).setDurationMillis(20_000).build()
        LocationServices.getFusedLocationProviderClient(context).getCurrentLocation(request, null).addOnSuccessListener { here ->
            // The place may have been removed while waiting. An inexact position decides nothing.
            if (here == null || here.accuracy > 100 || !enabled(context)) return@addOnSuccessListener
            val distance = here.distanceTo(place)
            if (distance <= RADIUS_M) runCatching { CounterService.start(context) } // Android refuses the start when the app was left meanwhile.
            else if (distance > RADIUS_M + here.accuracy) CounterService.stop(context)
        }
    }

    private fun place(context: Context): Location? {
        val prefs = Counter.prefs(context)
        return Location("").apply {
            latitude = prefs.getString("latitude", null)?.toDoubleOrNull() ?: return null
            longitude = prefs.getString("longitude", null)?.toDoubleOrNull() ?: return null
        }
    }

    /** Android forgets geofences on restart, on app updates and when location is switched off. */
    @SuppressLint("MissingPermission")
    fun register(context: Context, done: (String?) -> Unit = {}) {
        val place = place(context)
        if (place == null || !allowed(context)) return done("Standort-Berechtigung fehlt.")
        val fence = Geofence.Builder().setRequestId("chaxter").setCircularRegion(place.latitude, place.longitude, RADIUS_M)
            .setExpirationDuration(Geofence.NEVER_EXPIRE)
            .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_ENTER or Geofence.GEOFENCE_TRANSITION_EXIT).build()
        val request = GeofencingRequest.Builder().addGeofence(fence)
            .setInitialTrigger(GeofencingRequest.INITIAL_TRIGGER_ENTER or GeofencingRequest.INITIAL_TRIGGER_EXIT).build()
        LocationServices.getGeofencingClient(context).addGeofences(request, pending(context))
            .addOnSuccessListener { done(null) }
            .addOnFailureListener { Log.w("ChaxterLog", "Geofence", it); done("Automatik nicht verfügbar. Bitte in den Einstellungen die Standortgenauigkeit einschalten.") }
    }

    /** Ends the automatic start, and with it the counter: it is only ever shown at the saved place. */
    fun forget(context: Context) {
        CounterService.stop(context)
        Counter.prefs(context).edit { remove("latitude"); remove("longitude") }
        LocationServices.getGeofencingClient(context).removeGeofences(pending(context))
    }

    // Google Play services adds the event to the intent, so it has to be mutable. It is explicit, so no other app receives it.
    private fun pending(context: Context) = PendingIntent.getBroadcast(
        context, 0, Intent(context, ArrivalReceiver::class.java),
        PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0,
    )
}

class ArrivalReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != null) return Arrival.register(context)
        val event = GeofencingEvent.fromIntent(intent) ?: return
        if (event.hasError()) { Log.w("ChaxterLog", "Geofence error ${event.errorCode}"); return }
        when (event.geofenceTransition) {
            Geofence.GEOFENCE_TRANSITION_ENTER -> if (Counter.token(context) != null) CounterService.start(context)
            Geofence.GEOFENCE_TRANSITION_EXIT -> CounterService.stop(context)
        }
    }
}
