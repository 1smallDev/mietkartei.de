# mietkartei für Android

Die Android-App liefert Mietkartei als lokale Anwendung aus. Die SvelteKit-Oberfläche, die Serverfunktionen und die SQLite-Migrationen stammen aus dem Projekt im Ordner `app/`. Android startet den Server im App-Prozessverbund auf der Loopback-Schnittstelle und zeigt die Oberfläche im eigenen App-Fenster. Der lokale Server benötigt einen nur der App bekannten Zugriffsschlüssel. Datenbank, Dokumente, Sitzungen und Sicherungen bleiben im privaten App-Speicher.

## Verwendung

- Die App öffnet den lokalen Bestand direkt. E-Mail-Adresse, Registrierung und Passwort sind für Android nicht erforderlich. Ein Update übernimmt den Gerätebestand aus Version 2.0.
- Objekte, Einheiten, Mietverträge, Mieter, Mietkonten, Bank-CSV, Betriebskosten, Auswertungen und Dokumente verwenden die Funktionen der selbst gehosteten Mietkartei. Dateiauswahl und Speichern verwenden den Android-Dateidialog.
- Ein vorhandener Bestand kann über die Import- und Sicherungsfunktionen unter **Einstellungen** übernommen werden. Unter **Export** kannst du eine Sicherung außerhalb der App speichern.
- Automatische lokale Wartung und Sicherungen laufen, solange der App-Server aktiv ist. Die Android-Version sperrt externe Anfragen des eingebetteten Servers und externe Seiten in der App. E-Mail-Versand, Online-Bankabruf und öffentliche Mieterportale stehen in diesem Modus nicht zur Verfügung.

## Build

Voraussetzungen sind Node.js 24, npm, Python 3.11 oder neuer, `curl`, `dpkg-deb`, `patchelf`, JDK 17 oder 21 und Android SDK 35. Die APK enthält Laufzeiten für ARM64 und x86_64. Die Mindestversion ist Android 9. Ein aktueller Android System WebView wird benötigt.

```sh
npm --prefix app ci
python3 android/scripts/prepare.py
cd android
./gradlew :app:lintRelease :app:assembleRelease
```

Der Gradle-Build erzeugt `app/build/outputs/apk/release/app-release-unsigned.apk`. Für die Installation muss die Datei mit den SDK-Werkzeugen `zipalign` und `apksigner` ausgerichtet und signiert werden. Android akzeptiert ein Update über die vorherige APK nur bei gleicher Paketkennung und gleichem Signaturschlüssel.

Die gepackte Serveranwendung ist lokal mit `node android/scripts/smoke.mjs` testbar. Der Test verwendet Playwright und eine temporäre SQLite-Datenbank. Ein vorhandener Chromium kann über `CHROMIUM_EXECUTABLE` gewählt werden. Mit `MIETKARTEI_LEGACY_STAGE` als Pfad zu einem entpackten Serverpaket von Version 2.0 prüft derselbe Test zusätzlich das Update eines vorhandenen Bestands.

Die Android-Portierung steht wie das Ausgangsprojekt unter AGPL-3.0. Die Quellen der mitgelieferten Laufzeit sind in [RUNTIME-NOTICES.md](RUNTIME-NOTICES.md) vermerkt.

## APK im GitHub-Fork

Signierte APKs und ihre SHA-256-Dateien liegen im Stammverzeichnis des GitHub-Repositories. Lege jede neue Version unter ihrem versionierten Dateinamen im Stammverzeichnis des Standardbranches `main` und im zugehörigen Quellcode-Branch ab.
