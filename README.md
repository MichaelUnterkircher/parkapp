# Parkapp – Nationalpark Stilfser Joch

Web-App zur Verwaltung der Entnahme: Gebiete, Entnahmekreise, Entnahmegemeinden, Ranger und Entnahmespezialisten.
Läuft komplett auf Cloudflare (Worker + D1-Datenbank + statische Oberfläche).

## Rollen

| Rolle | Anmeldung | Kann |
|---|---|---|
| **Admin** | Benutzername + Passwort | Gebiete → Entnahmekreise → Entnahmegemeinden → Zonen anlegen/umbenennen/löschen; Ranger anlegen, Zuständigkeitsbereich (Gebiete) zuweisen, deaktivieren, Passwort zurücksetzen; alle Entnahmespezialisten sehen und freischalten |
| **Ranger** | Benutzername + Startpasswort vom Admin → muss bei der ersten Anmeldung ein eigenes Passwort setzen | Eigenen Zuständigkeitsbereich sehen; Entnahmespezialisten **in seinem Bereich** freischalten, ablehnen, deaktivieren |
| **Entnahmespezialist** | Registriert sich selbst (Vorname, Nachname, E-Mail, Telefon, Geburtsdatum, Entnahmegemeinde, Passwort). Benutzername wird automatisch `vorname.nachname` (Umlaute → ae/oe/ue, Gleichnamige → `vorname.nachname2`); Anmeldung mit Benutzername oder E-Mail | Nach Freischaltung durch einen Ranger/Admin: eigene Daten und Gemeinde sehen, Telefonnummer und Passwort ändern |

Struktur-Beispiel: **Obervinschgau** (Gebiet) → **Stilfs** und **Prad/Glurns/Taufers** (Entnahmekreise) → **Stilfs, Prad, Glurns, Taufers** (Entnahmegemeinden) → **Zone Prad, Zone Lichtenberg** (Zonen der Gemeinde Prad). Zonen legt der Admin pro Entnahmegemeinde an.

## Entnahme (Start / Ende)

- **Entnahmespezialist:** Startseite „Entnahme“ → **Entnahme starten** → Zone wählen → **Entnahme beenden**. Gespeichert werden Zone, Beginn und Ende.
  Darunter steht „Meine Entnahmen“: Anzahl der Teilnahmen, Gesamtzeit und Aufschlüsselung nach Zonen.
- **Ranger / Admin:** Seite „Entnahmen“ mit **Jetzt unterwegs** (nach Zonen, aktualisiert sich jede Minute) und **Tagesübersicht** für jeden beliebigen Tag (wer, welche Zone, Beginn, Ende, Dauer). Ranger sehen nur ihr Gebiet.
- **Detailseite pro Entnahmespezialist** (Ranger / Admin, Klick auf den Namen): persönliche Daten, Anzahl, Gesamtzeit, Zeit pro Zone und alle Entnahmen mit Datum, Zone, Beginn, Ende, Dauer. Die Liste „Entnahmespezialisten“ hat eine Suche (Name, E-Mail, Telefon, Gemeinde) und Filter nach Status, **Gebiet → Entnahmekreis → Gemeinde** (stufenweise, mit Anzahl je Eintrag; Ranger sehen nur die Gebiete, Kreise und Gemeinden ihres Zuständigkeitsbereichs). Die Ranger-Liste des Admins lässt sich nach Gebiet filtern. Die Tagesübersicht hat einen Filter nach Person.
- **Zonenwechsel pro Entnahmekreis** (Ranger unter „Mein Gebiet“, Admin unter „Gebiete“, mit Bestätigungsfenster):
  - *Zone kann nicht gewechselt werden* – eine Zone pro Tag, Wechsel erst am nächsten Tag
  - *Zu Mittag wechseln* – Vormittag (bis 12:00) und Nachmittag je eine eigene Zone
  - *Beliebig wechseln* – Zonen beliebig oft am Tag (Standard)
  - Zeiten gelten in der Zeitzone Europe/Rome.

## Schusszeit

- Grundlage: Sonnenauf- und -untergang für **Bozen** aus dem Sonne-Mond-Kalender 2026 der Südtiroler Jägerzeitung (`src/sun-bozen.js`, 01.04.2026–31.01.2027). Für Tage außerhalb wird astronomisch berechnet (Abweichung zum Kalender max. 2 Min.).
- Je Gebiet eine **Korrektur zu Bozen** in Minuten (Kalender: Reschen +3, Stilfser Joch +4, Schlanders +2, Meran +1 …).
- Schusszeit = Sonnenaufgang − Beginn-Minuten bis Sonnenuntergang ± Ende-Minuten (Admin → Einstellungen; eingestellt: 1 Stunde vor Sonnenaufgang bis 1 Stunde nach Sonnenuntergang).
- Entnahmespezialisten sehen die Schusszeit des Tages; Ranger sehen sie je Gebiet unter „Entnahmen“.
- Nicht beendete Entnahmen werden am Ende der Schusszeit **automatisch beendet** (Cron alle 10 Min. + bei jedem Aufruf) und als „automatisch beendet“ markiert. Ein neuer Start ist danach erst ab 0:00 Uhr des nächsten Tages möglich.

## Schuss melden und Push-Benachrichtigungen

- **Entnahmespezialist:** während einer laufenden Entnahme Knopf **🎯 Schuss melden** → Hinweisfenster („Diese Meldung ersetzt nicht den Anruf beim Ranger …“) → **OK** → Name, Zone, Uhrzeit und GPS-Standort gehen als Push-Nachricht an alle aktiven Ranger des Gebiets. Danach werden die Telefonnummern der Ranger zum direkten Anrufen angezeigt. Höchstens eine Meldung pro Minute.
- **Ranger/Admin:** unter **Mein Konto** **Push auf diesem Gerät aktivieren** (je Handy/PC einmal; iPhone nur in der installierten App) und **Test senden**. Ein Tipp auf die Nachricht öffnet den Standort in Google Maps. Auf „Entnahmen“ die Liste **Schussmeldungen** des gewählten Tages mit Karte, Anruf-Knopf und **+ Abschuss eintragen**.
- **Schussmeldung entfernen:** Ranger (eigenes Gebiet) und Admin können eine Schussmeldung unter „Entnahmen“ mit **Entfernen** löschen (mit Rückfrage, endgültig). Ist sie bereits mit einem Abschuss verknüpft, muss zuerst im Abschuss die Verknüpfung gelöst werden. Wird ein Abschuss gelöscht, wird die damit verknüpfte Schussmeldung ebenfalls entfernt.
- **Verknüpfung mit Abschuss:** Im Abschuss-Formular erscheinen die Schussmeldungen des gewählten Tages; ein Tipp übernimmt Uhrzeit, Zone, Schütze und GPS-Standort. Jede Schussmeldung kann nur mit einem Abschuss verknüpft werden; in der Abschussliste steht beim Ort „vom Schützen“, wenn der Standort aus der Schussmeldung übernommen wurde.
- Technik: Web-Push (VAPID, aes128gcm) direkt im Worker (`src/push.js`), Schlüssel werden beim ersten Aufruf erzeugt und in `settings` gespeichert; Service Worker `public/sw.js`.

## Abschüsse (Rotwild)

- **Ranger / Admin:** Seite „Abschüsse“ → **+ Abschuss eintragen**. Erfasst werden:
  - Stück: T-Hirsch, Tier, Schmaltier, J-Hirsch, Kalb männlich, Kalb weiblich
  - Datum und Uhrzeit, Zone (nur im eigenen Gebiet), Ort (Text, optional GPS über „Standort übernehmen“)
  - **Schütze:** Vorschlag aus dem Entnahme-Protokoll (wer zu dieser Zeit ±30 min in der Zone unterwegs war). Ist dort niemand eingetragen, kann jeder Entnahmespezialist der Gemeinde zugewiesen werden; der Abschuss wird dann als „ohne Entnahme-Eintrag“ markiert.
  - Abgegebene Schüsse (Zähler ab 1), Distanz in m
  - Begleitung des Stücks: Raster mit Zähler je Klasse (T-Hirsch, Tier, Schmaltier, J-Hirsch, Kalb – Kälber ohne Unterscheidung)
  - **Fehlabschuss** (Häkchen): wird in der Liste rot markiert und mit dem erhöhten Preis berechnet
  - **Preis**: wird aus „Gewicht aufgebrochen“ × Preis je kg + MwSt berechnet und beim Speichern festgehalten
  - Körpermaße je nach Stück: alle – Gewicht aufgebrochen (kg), Hinterfußlänge (cm), Unterkieferlänge (mm); T-Hirsch zusätzlich Enden links/rechts, Stangenlänge links/rechts, Auslage; J-Hirsch Spießlänge links/rechts; Tier „laktierend“. Der Admin kann die Felder je Wildart unter **Einstellungen → Körpermaße je Wildart** ändern, hinzufügen, entfernen und sortieren (Zahl mit Einheit und Maximalwert oder Ja/Nein). „Gewicht“ bleibt Pflichtfeld für den Preis; „Standard wiederherstellen“ setzt die Vorgabe zurück.
- Liste je Jahr mit Zählern je Klasse; Bearbeiten und Löschen möglich. **Filtern** per Klick auf die Kästchen oben (mehrere Klassen kombinierbar, „Fehlabschüsse“, „Gesamt“ = alle), zusätzlich stufenweise nach Gebiet (Admin bzw. Ranger mit mehreren Gebieten) → Entnahmekreis → Gemeinde → Zone, nach Schütze und Suchtext; **Sortieren** per Klick auf die Spaltenüberschrift. Die Summe richtet sich nach dem Filter.
- **Schütze** sieht seine Abschüsse auf der Startseite unter „Meine Abschüsse“; Ranger sehen sie auch auf der Detailseite des Entnahmespezialisten.

## Excel-Export

Ranger und Admin: auf „Abschüsse“ **Excel-Export** bzw. auf „Entnahmen“ **Excel-Export Ausgänge** → Zeitraum wählen, Spalten per Häkchen an-/abwählen (die Auswahl wird im Browser gemerkt) → **Excel herunterladen** (.xlsx mit Filter und fixierter Kopfzeile). Ranger exportieren nur Daten aus ihrem Gebiet.

## Preise (Admin → Einstellungen)

Preis je kg für **Tier**, je kg für **Kalb, Schmaltier, Spießer (J-Hirsch), T-Hirsch**, erhöhter Preis je kg bei **Fehlabschuss** und **Mehrwertsteuersatz**. Gespeicherte Abschüsse behalten ihren Preis, bis sie bearbeitet werden.

## Sperre für Entnahmespezialisten

Ranger (eigenes Gebiet) oder Admin in der Liste bzw. Detailseite: **Gesperrt** (unbefristet), **Gesperrt für … Tage** oder **Sperre aufheben**. Gesperrt wird in ganzen Kalendertagen: der heutige Tag zählt als erster Sperrtag, z.B. am 02.12. für 10 Tage gesperrt → wieder ab 12.12. (0:00 Uhr). Der Entnahmespezialist sieht einen roten Hinweis („Gesperrt“ bzw. „Gesperrt noch für X Tage – wieder ab TT.MM.“, täglich heruntergezählt) und kann bis dahin keine Entnahme starten. Anmelden und seine Daten ansehen kann er weiterhin.

## Pflichtfelder beim Abschuss
Ein Abschuss lässt sich erst speichern, wenn alles ausgefüllt ist: Stück, Datum/Uhrzeit, Zone, Schütze, Ort, Schüsse, **Distanz**, **alle Körpermaße** des Stücks und die **Begleitung** (zählen oder „Ohne Begleitung“ ankreuzen). Geprüft wird in der Oberfläche und auf dem Server.

**Standort:** Ist der Abschuss mit einer Schussmeldung verknüpft, die einen GPS-Standort hat, wird der **Standort des Schützen** vorgeschlagen. Der Ranger kann ihn
- **übernehmen** – die Koordinaten des Schützen werden gespeichert (vom Server direkt aus der Schussmeldung), dazu eine **freiwillige Notiz**, oder
- **ablehnen** – dann muss er den Ort selbst eintragen (optional mit seinem eigenen GPS-Standort).

Ohne Schussmeldung (oder ohne GPS darin) ist der Ort ein Pflichtfeld.

## Zurück-Taste
Der Verlauf ist flach wie in einer App: Menü-Reiter ersetzen sich gegenseitig, Unterseiten (Abschuss eintragen/bearbeiten, Detailseite eines Spezialisten) liegen eine Stufe darüber. „Zurück“ führt von einer Unterseite zur Liste und von einem Reiter direkt aus der App.

## Handyansicht
Auf schmalen Bildschirmen (bis 760 px) werden Tabellen durch aufklappbare Einträge ersetzt:
- **Abschüsse** (alle Rollen): oben Stück, Datum, Zone, Schütze und Preis; aufgeklappt alle Daten zur Wildart (Körpermaße, Begleitung, Schüsse, Distanz, Ort mit Karte). Fehlabschüsse haben einen roten Rand.
- **Filter & Sortierung** der Abschuss-Liste liegen in einer eigenen Klappe.
- **Ranger- und Spezialistenlisten**: Name und Status oben, Kontaktdaten und Knöpfe aufgeklappt.
- **Gebiete / Mein Gebiet**: jeder Entnahmekreis ist eine Klappe (mit Anzahl Gemeinden und Zonen).
- **Entnahmen, Detailseite, Meine Abschüsse / Meine Entnahmen**: kompakte Listen bzw. eingeklappte Abschnitte.
Am Computer bleibt die Tabellenansicht unverändert.

## Betrieb auf Cloudflare

- **Adresse:** https://parkapp.michael-unterkircher.workers.dev
- **Konto:** michael.unterkircher@schule.suedtirol.it (Worker `parkapp`, D1-Datenbank `parkapp-db`, Binding `DB`)
- **Veröffentlichen:** automatisch. Jeder Push auf `main` in diesem Repository wird von Cloudflare gebaut und mit `npx wrangler deploy` veröffentlicht.

### Ersten Admin anlegen
Adresse öffnen → „Jetzt einrichten“ → Einrichtungs-Code eingeben und das Admin-Konto anlegen.
Der Code funktioniert nur ein einziges Mal und nur, solange es noch keinen Admin gibt.

### Änderungen an der Datenbank
Neue Dateien in `migrations/` werden mit `npm run db:migrate` übernommen (bereits angewendete werden übersprungen).

### Eigene Domain (optional)
Im Cloudflare-Dashboard unter *Workers & Pages → parkapp → Settings → Domains & Routes* z.B. `parkapp.nationalpark-stilfserjoch.it` hinzufügen.

## Lokal testen

```bash
npm install
echo "SETUP_TOKEN=lokaler-test-code" > .dev.vars
npm run db:migrate:local
npm run dev                             # http://localhost:8787
```

## Aufbau

```
src/index.js               API (Anmeldung, Rollen, Struktur, Ranger, Entnahmespezialisten)
public/                    Oberfläche (index.html, app.js, style.css, Logo)
migrations/                Datenbankschema (D1 / SQLite), 0002 = Zonen
wrangler.jsonc             Cloudflare-Konfiguration
```

## Sicherheit

- Passwörter werden mit PBKDF2-SHA256 (100.000 Runden, zufälliger Salt) gespeichert, nie im Klartext.
- Sitzungen über HttpOnly-/Secure-Cookie, 14 Tage gültig; beim Passwortwechsel, Zurücksetzen oder Deaktivieren werden andere Sitzungen beendet.
- Ranger sehen und bearbeiten nur Entnahmespezialisten in ihren Gebieten (wird auf dem Server geprüft).
- Gebiete/Kreise/Gemeinden/Zonen lassen sich nur löschen, wenn nichts mehr daran hängt.

## Mögliche nächste Schritte

- Erfassung der Entnahmen (Abschüsse/Meldungen) durch Entnahmespezialisten, Kontrolle durch Ranger
- Abschusskontingente pro Entnahmegemeinde
- E-Mail-Benachrichtigung an Ranger bei neuer Registrierung und an Spezialisten bei Freischaltung
- „Passwort vergessen“ per E-Mail
- Export (Excel/CSV) der Entnahmespezialisten
- Oberfläche zweisprachig Deutsch/Italienisch
