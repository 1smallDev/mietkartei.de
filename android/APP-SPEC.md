# Android-Portierung von mietkartei

Die AGPL-3.0-Referenz ist der SvelteKit-Quellcode im Repository. Die Portierung verwendet dieselben Formulare, Migrationen und fachlichen Module. Sie ersetzt die Abhängigkeit von einem gehosteten Dienst durch eine eingebettete Node-/SQLite-Instanz. Die Android-Oberfläche trägt die Weboberfläche im eigenen Fenster und bindet den Android-Dateidialog an.

| Ablauf | Akzeptanzkriterium |
|---|---|
| Erster Start und Update | Die APK öffnet bei deaktivierter Datenverbindung direkt den lokalen Bestand und übernimmt vorhandene Android-Daten. Anfragen ohne den Gerätezugriffsschlüssel werden abgewiesen. |
| Bestand und Mietkonto | Ein Objekt, eine Einheit, ein Mieter und ein Mietvertrag lassen sich anlegen. Berechnete Beträge entsprechen der Webapp und bleiben nach einem Neustart abrufbar. |
| Betriebskosten, Bank und Dokumente | Die SvelteKit-Seiten verarbeiten bestehende Formulare und lokale Daten. Unterstützte Dateiimporte und -downloads öffnen den Android-Dateidialog. |
| Sicherung und Updates | Export ist lokal möglich. Das App-Update behält das Datenverzeichnis und wendet die vorhandenen SQLite-Migrationen an. |
| Onlinedienste | Die Portierung benötigt für die lokale Verwaltung kein Konto bei mietkartei.de. Externe Anbieter und öffentliche Links sind auf dem Gerät ohne entsprechende Infrastruktur nicht verfügbar. |

Der Chrome-Test mit extrahiertem APK-Webpaket prüft lokale Zugriffskontrolle, Anmeldung, Bestand, Mietvertrag, Mietberechnung und Neustart. Ein erfolgreicher Chrome-Test ersetzt den APK-Installationstest oder die Prüfung aller externen Integrationen nicht.
