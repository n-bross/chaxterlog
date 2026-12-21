# ChaxterLog für Android

Kleine App im Ordner `android/`: Der Zähler steht als dauerhafte Mitteilung auf dem Sperrbildschirm und in der Mitteilungsleiste, mit **↶**, **+ U15** und **+ Ü15**. Sie zählt über dieselbe Schnittstelle wie die Kurzbefehle (siehe [kurzbefehle.md](kurzbefehle.md)).

## Einrichten auf dem Handy

1. App installieren (Play Store oder APK-Datei) und öffnen.
2. **ChaxterLog öffnen** → Konto → Handy-Widget & Kurzbefehle → Token erstellen → **In ChaxterLog-App übernehmen**. Alternativ den Token kopieren und in der App einfügen.
3. **Zähler als Mitteilung** einschalten und Mitteilungen erlauben.
4. Optional, während man im Chaxter ist: **Ich bin gerade im Chaxter** antippen und den Standort „Genau“ und „Immer zulassen“. Danach erscheint der Zähler bei Ankunft von selbst und verschwindet beim Gehen.

## Gut zu wissen

- Android meldet Ankunft und Gehen gebündelt, um Akku zu sparen. Das dauert meist wenige Minuten.
- Der gespeicherte Ort (Umkreis 150 m) bleibt auf dem Handy. An den Server gehen nur Zählklicks, Rückgängig und die Abfrage der Tageszahlen.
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
