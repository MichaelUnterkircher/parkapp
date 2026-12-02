# Parkapp – Nationalpark Stilfser Joch

Web-App zur Verwaltung der Entnahme: Gebiete, Entnahmekreise, Entnahmegemeinden, Ranger und Entnahmespezialisten.
Läuft komplett auf Cloudflare (Worker + D1-Datenbank + statische Oberfläche).

## Rollen

| Rolle | Anmeldung | Kann |
|---|---|---|
| **Admin** | Benutzername + Passwort | Gebiete → Entnahmekreise → Entnahmegemeinden → Zonen anlegen/umbenennen/löschen; Ranger anlegen, Zuständigkeitsbereich (Gebiete) zuweisen, deaktivieren, Passwort zurücksetzen; alle Entnahmespezialisten sehen und freischalten |
| **Ranger** | Benutzername + Startpasswort vom Admin → muss bei der ersten Anmeldung ein eigenes Passwort setzen | Eigenen Zuständigkeitsbereich sehen; Entnahmespezialisten **in seinem Bereich** freischalten, ablehnen, deaktivieren |
| **Entnahmespezialist** | Registriert sich selbst (Vorname, Nachname, E-Mail, Telefon, Geburtsdatum, Entnahmegemeinde, Passwort); Anmeldung mit E-Mail | Nach Freischaltung durch einen Ranger/Admin: eigene Daten und Gemeinde sehen, Telefonnummer und Passwort ändern |

Struktur-Beispiel: **Obervinschgau** (Gebiet) → **Stilfs** und **Prad/Glurns/Taufers** (Entnahmekreise) → **Stilfs, Prad, Glurns, Taufers** (Entnahmegemeinden) → **Zone Prad, Zone Lichtenberg** (Zonen der Gemeinde Prad). Zonen legt der Admin pro Entnahmegemeinde an.

## Auf Cloudflare veröffentlichen

**Bereits erledigt (über die Cloudflare-Verbindung):** Die D1-Datenbank `parkapp-db` ist angelegt
(ID `4a1f5068-1d94-45b0-a9d5-b212f9ad4a89`, Region Westeuropa) und in `wrangler.jsonc` eingetragen.
Alle Tabellen sind erstellt, das Beispiel Obervinschgau mit den Zonen Prad und Lichtenberg ist angelegt,
und ein einmaliger Einrichtungs-Code für den ersten Admin ist hinterlegt.

**Noch zu tun (einmalig, Node.js 20+ nötig):**

```bash
cd parkapp
npm install
npx wrangler login      # öffnet den Browser → bei Cloudflare anmelden und erlauben
npm run deploy          # lädt die App hoch und zeigt die Adresse an
```

Die Adresse sieht so aus: `https://parkapp.<dein-konto>.workers.dev`.

### Ersten Admin anlegen
Adresse öffnen → „Jetzt einrichten“ → den Einrichtungs-Code eingeben und das Admin-Konto anlegen.
Der Code funktioniert nur ein einziges Mal und nur, solange es noch keinen Admin gibt.

### Spätere Änderungen an der Datenbank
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
