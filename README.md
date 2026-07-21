# Wellerode Stunden – Übungsleiter-App

Web-App (PWA) für das Blasorchester Wellerode zur Erfassung der Übungsstunden von
Übungsleitern, Blockflöten-Übungsleitern und Registerführern, mit automatischer
Feiertagsprüfung (Hessen) und PDF-Abrechnung für die Kassiererin.

## Was diese App macht

- Jede Person meldet sich mit **Name + PIN** an und trägt ihre geleisteten Stunden ein.
- Alle Daten (Personen, Stunden) werden als eine JSON-Datei in einem **freigegebenen
  Google-Drive-Ordner** gespeichert – es gibt keinen eigenen Server.
- **Kassiererin/Admin** sehen alle Einträge und können mit einem Klick ein **PDF** je Monat
  erzeugen (Person, Stunden, Satz, Betrag), das automatisch zusätzlich im Unterordner
  `Abrechnungen/` im Google-Drive-Ordner abgelegt wird.
- Feiertage in **Hessen** werden automatisch berechnet (inkl. beweglicher Feiertage wie
  Ostern, Christi Himmelfahrt, Fronleichnam) und beim Erfassen als Warnhinweis angezeigt.
- Auf dem Handy lässt sich die App über den Browser **„Zum Startbildschirm hinzufügen“**
  installieren – danach startet sie wie eine normale App mit eigenem Icon.

## 1. Hosting einrichten (z. B. GitHub Pages)

Die App besteht nur aus statischen Dateien (HTML/CSS/JS) und muss auf einer **HTTPS**-Adresse
liegen. Am einfachsten: **GitHub Pages** – Repository anlegen, Dateien hochladen, unter
„Settings → Pages“ aktivieren. Ihr bekommt eine Adresse wie
`https://<name>.github.io/<repo>/`. Diese Adresse braucht ihr gleich für den nächsten Schritt.

## 2. Google Cloud: OAuth-Zugang einrichten

Damit die App im Namen eines Nutzers auf Google Drive zugreifen darf, braucht sie eine
**OAuth-Client-ID**. Das ist einmalig einzurichten (nicht pro Nutzer):

1. [console.cloud.google.com](https://console.cloud.google.com) öffnen, mit einem
   Google-Konto anmelden (idealerweise ein Vereins-Konto).
2. Oben ein **neues Projekt** anlegen, z. B. „Wellerode Stunden“.
3. Im Menü zu **APIs & Dienste → Bibliothek** gehen, nach **„Google Drive API“** suchen und
   **aktivieren**.
4. Zu **APIs & Dienste → OAuth-Zustimmungsbildschirm**:
   - Nutzertyp **„Extern“** wählen (für ein normales Google-Konto ausreichend)
   - App-Namen, Support-E-Mail usw. ausfüllen
   - Unter **„Testnutzer“** die Google-Konten (E-Mail-Adressen) aller Personen eintragen, die
     die App später nutzen sollen (Übungsleiter, Kassiererin, …) – solange die App im
     Testmodus ist, funktioniert der Login **nur** für diese eingetragenen Adressen.
5. Zu **APIs & Dienste → Anmeldedaten → + Anmeldedaten erstellen → OAuth-Client-ID**:
   - Anwendungstyp: **Webanwendung**
   - Unter **„Autorisierte JavaScript-Quellen“** genau die Adresse eintragen, unter der die
     App später läuft, z. B. `https://<name>.github.io` (ohne Pfad, ohne abschließenden
     Schrägstrich)
   - Erstellen – ihr erhaltet eine **Client-ID**, die wie
     `123456789-abc...apps.googleusercontent.com` aussieht. Diese braucht ihr in der App.

**Hinweis:** Solange sich die App im „Testmodus“ befindet, ist die Nutzung auf max. 100
eingetragene Testnutzer beschränkt – für einen Verein völlig ausreichend. Eine offizielle
Google-Prüfung („Verifizierung“) ist für den internen Gebrauch nicht nötig.

## 3. Google-Drive-Ordner vorbereiten

1. In Google Drive einen neuen Ordner anlegen, z. B. `WellerodeStunden`.
2. Ordner **freigeben** für alle, die die App nutzen sollen (Rechtsklick → Freigeben, oder
   „Für alle mit dem Link“ auf „Bearbeiter“ stellen, falls euch das lieber ist – dann muss
   sich niemand einzeln eintragen; empfohlen ist aber die gezielte Freigabe an die
   entsprechenden Konten).
3. Aus der Adresszeile bzw. über „Link kopieren“ die **Ordner-ID** notieren – das ist der
   lange Teil der URL, z. B. bei
   `https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz` ist
   `1AbCdEfGhIjKlMnOpQrStUvWxYz` die ID. Der komplette Link funktioniert in der App auch
   direkt (er wird automatisch erkannt).

## 4. App verbinden

1. App öffnen → **Einstellungen**.
2. **Client-ID** (aus Schritt 2) und **Ordner-ID bzw. Freigabe-Link** (aus Schritt 3)
   eintragen → „Verbindung speichern & verbinden“.
3. Es öffnet sich ein Google-Anmeldefenster – mit dem Konto anmelden, das als Testnutzer
   eingetragen wurde, und den Zugriff auf Google Drive erlauben.
4. Die App legt beim ersten Start automatisch die Datendatei im Ordner an.

**Wichtig:** Jede Person, die die App nutzt, muss sich beim ersten Öffnen einmal mit ihrem
eigenen Google-Konto verbinden (Button „Mit Google verbinden“) – dieses Konto muss entweder
Zugriff auf den freigegebenen Ordner haben oder als Testnutzer eingetragen sein. Die
Verbindung gilt für die aktuelle Browser-Sitzung; läuft sie ab, einfach erneut auf „Mit
Google verbinden“ tippen.

## 5. Personen anlegen

Unter **Einstellungen → Personen verwalten** (nur sichtbar für Kassiererin/Admin, bzw. bei der
Ersteinrichtung):

- Name, Rolle (Übungsleiter / Registerführer / Kassiererin / Admin), Stundensatz, PIN (4–6
  Ziffern) festlegen.
- Lisa und Sven werden als zwei separate Übungsleiter angelegt – jede:r trägt nur die eigenen
  Stunden der Hauptprobe ein (z. B. 1 Stunde statt 2), die App verlangt keine feste Aufteilung.
- Für Blockflöten-Übungsleiter und Registerführer einfach die passende Rolle wählen; das
  Datum/den Wochentag der Probe könnt ihr bei jedem Eintrag frei wählen (Mittwoch ist
  voreingestellt, aber änderbar – auch für Registerstunden an anderen Tagen).

Die erste Person sollte die Rolle **Admin** oder **Kassiererin** bekommen, damit überhaupt
jemand weitere Personen anlegen und PDFs erzeugen kann.

## 6. Rechte im Überblick

| Rolle | Eigene Stunden erfassen | Fremde Stunden sehen/erfassen | PDF erzeugen | Personen verwalten |
|---|---|---|---|---|
| Übungsleiter / Registerführer | ✔ | – | – | – |
| Kassiererin | ✔ | ✔ | ✔ | ✔ |
| Admin | ✔ | ✔ | ✔ | ✔ |

Diese Rechte gelten innerhalb der App (nach PIN-Anmeldung). Wer allerdings mit seinem
Google-Konto Zugriff auf den Drive-Ordner hat, könnte die Datendatei theoretisch auch direkt
in Google Drive öffnen – die eigentliche Zugriffskontrolle für die Rohdaten läuft also über
die Google-Drive-Freigabe, die PIN regelt nur die Bedienung innerhalb der App.

## 7. Sicherheitshinweis

Die PIN dient der einfachen Zuordnung „wer trägt gerade ein“, nicht als hochsicheres Login –
sie wird nur als Hash (SHA-256) gespeichert. Die eigentliche Absicherung der Daten passiert
über die Google-Drive-Freigabe (nur wer Zugriff auf den Ordner hat, kann überhaupt syncen).

## 8. Dateien in diesem Projekt

```
index.html          – Hauptseite
style.css            – Design
app.js               – gesamte Logik (Feiertage, Google-Drive-Sync, PDF, Auth)
manifest.json        – PWA-Manifest (Installierbarkeit)
service-worker.js    – Offline-Caching
icons/               – App-Icons
```

Alles ist reines HTML/CSS/JavaScript ohne Build-Prozess – Änderungen könnt ihr direkt in den
Dateien vornehmen (z. B. Vereinsfarben, Standardzeiten der Proben in `app.js` unter
`REHEARSAL_TYPES`).
