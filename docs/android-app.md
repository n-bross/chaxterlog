# ChaxterLog für Android

Kleine App im Ordner `android/`: Im Chaxter steht der Zähler als Mitteilung auf dem Sperrbildschirm und in der Mitteilungsleiste, woanders ist er ausgeblendet. Er hat die Knöpfe **+ Ü15** und **+ U15**; rechts im Knopf steht, wer dort zuletzt gezählt hat. Läuft im Chaxter Musik, erscheint dazu eine zweite Mitteilung mit den Musikknöpfen. Die App zählt über dieselbe Schnittstelle wie die Kurzbefehle (siehe [kurzbefehle.md](kurzbefehle.md)).

## Einrichten auf dem Handy

1. App installieren (Play Store oder APK-Datei) und öffnen.
2. **ChaxterLog öffnen** → Konto → Handy-Widget & Kurzbefehle → Token erstellen → **In ChaxterLog-App übernehmen**. Alternativ den Token kopieren und in der App einfügen.
3. Im Chaxter: **Ich bin gerade im Chaxter** antippen, Mitteilungen erlauben und den Standort „Genau“ und „Immer zulassen“. Danach erscheint der Zähler bei Ankunft von selbst und verschwindet beim Gehen.

## Gut zu wissen

- **Gruppen:** Einfach schnell hintereinander tippen, jeder Tipp zählt. Etwa 1 Sekunde nach dem letzten Tipp wird der Knopf 4 Sekunden lang zu **Rückgängig** und läuft sichtbar ab, wie in der Kasse. Ein Tipp darauf nimmt die ganze Gruppe zurück, bei drei Gästen steht dort **Rückgängig (3)**. Beide Knöpfe laufen getrennt. Spätere Korrekturen gehen in der App über **Rückgängig**.
- **Musik:** Spielt das Abspielgerät im Chaxter, stehen die Knöpfe Zurück, Pause, Vor, Leiser und Lauter (je 5 %) auf dem Sperrbildschirm. Aufgeklappt (Pfeil rechts) zeigt die Mitteilung das laufende und die nächsten 5 Lieder. Ein Tipp auf die Liste öffnet **Nächste Lieder** (ab Android 8.1 ohne Entsperren): Lied antippen = kommt als Nächstes, am Griff ziehen = Reihenfolge ändern, ✕ = aus der Liste nehmen (4 Sekunden lang rückgängig). Ein Lied mit „Kommt gleich“ hat das Abspielgerät schon geladen, es lässt sich nicht mehr ändern. Die Knöpfe steuern die Party-Musik aus Music Assistant, das Handy selbst spielt nichts. Die Lautstärketasten am Handy ändern nur das Handy. Ist das Abspielgerät aus, verschwinden die Musikknöpfe nach höchstens 10 Sekunden. Lieder suchen geht auf der Website. Wer sie nicht will: Android-Einstellungen → Apps → ChaxterLog → Benachrichtigungen → **Musik** ausschalten.
- Fehlt der Zähler im Chaxter oder steht er zu Hause noch da: App öffnen. Sie prüft dann den Ort neu.
- Android meldet Ankunft und Gehen gebündelt, um Akku zu sparen. Das dauert meist wenige Minuten.
- Der gespeicherte Ort (Umkreis 150 m) bleibt auf dem Handy. An den Server gehen nur Zählklicks, Rückgängig, Musiktasten, Änderungen an der Liederliste und die Abfrage von Tageszahlen, laufendem und nächsten Liedern.
- Neue Zahlen von Kollegen erscheinen nach höchstens 10 Sekunden. Bei ausgeschaltetem Bildschirm fragt die App nichts ab.
- Ohne Internet versucht die App einen Klick dreimal. Klappt es nicht, steht in der Mitteilung „nicht gezählt“.
- Startet die Automatik auf Samsung-Handys nicht zuverlässig: Einstellungen → Apps → ChaxterLog → Akku → **Nicht eingeschränkt**.
- Wird das Gehen nie erkannt, endet die Mitteilung nach 14 Stunden von selbst.

## Bauen

Benötigt JDK 21, Android SDK (Plattform 37.2) und Gradle 9.9.

```sh
cd android
gradle assembleDebug testDebugUnitTest   # Testversion, zählt in der Dev-Datenbank
gradle assembleRelease bundleRelease     # APK zum Verteilen und AAB für den Play Store
```

Der Signierschlüssel liegt außerhalb des Repositorys in `~/.config/chaxterlog-android/` (`release.jks`, `signing.properties`). **Unbedingt sichern:** Ohne ihn lassen sich installierte APKs nicht mehr aktualisieren. Vor jedem Update `versionCode` in `android/app/build.gradle.kts` erhöhen.
