# mietkartei für Android

Der Android-Client bietet einen Startbildschirm für die gehostete Mietkartei, die öffentliche Demo und eine selbst gehostete Instanz mit gültigem HTTPS-Zertifikat. Die App öffnet die gewählte Seite als Custom Tab, sofern der Browser ihn unterstützt. Anmeldung, Sitzungen, Dateiimporte und Downloads verarbeitet der Browser. Die Mietverwaltung, ihre Daten und Berechnungen laufen auf der gewählten Instanz. Zur Nutzung ist eine Netzwerkverbindung zur Instanz erforderlich.

- **Mietkartei öffnen** startet standardmäßig die gehostete Anwendung unter `https://app.mietkartei.de`.
- **Demo öffnen** öffnet den öffentlichen Beispielbestand.
- **Instanz wechseln** speichert eine eigene HTTPS-Adresse lokal. **Standard verwenden** stellt die gehostete Adresse wieder her.

## Android-Build

Voraussetzungen sind JDK 17 oder 21, Android SDK Platform 35 und Build Tools 35.0.0. Die App unterstützt Android 9 oder neuer und verwendet keine ABI-spezifischen Bibliotheken.

```sh
cd android
./gradlew :app:lintRelease :app:assembleRelease
```

Der Gradle-Build erzeugt `app/build/outputs/apk/release/app-release-unsigned.apk`. Für die Installation muss die APK mit `zipalign` ausgerichtet und mit `apksigner` signiert werden. Für Updates derselben App muss der gleiche, getrennt vom Repository aufbewahrte Signaturschlüssel verwendet werden. Die Android-Ergänzung steht wie das Ausgangsprojekt unter AGPL-3.0.
