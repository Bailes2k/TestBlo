/* ==========================================================
   Wellerode Stunden – App-Logik
   ========================================================== */

const DATA_FILENAME = "wellerode-stunden.json";
const PDF_SUBFOLDER = "Abrechnungen";

const REHEARSAL_TYPES = {
  hauptprobe: { label: "Hauptprobe", weekday: 4, start: "19:30", end: "21:30" }, // 4 = Donnerstag
  blockfloete: { label: "Blockflöten", weekday: 3, start: "19:30", end: "21:30" }, // 3 = Mittwoch
  register: { label: "Registerübung", weekday: 3, start: "19:30", end: "21:30" }
};

const ROLES = {
  uebungsleiter: "Übungsleiter",
  registerfuehrer: "Registerführer",
  kassiererin: "Kassiererin",
  admin: "Admin"
};

/* ---------- Feiertage Hessen ---------- */

function easterSunday(year) {
  // Gauß'sche Osterformel
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function fmtISO(date) {
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
}

function hessenHolidays(year) {
  const ostern = easterSunday(year);
  const list = [
    { name: "Neujahr", date: new Date(year, 0, 1) },
    { name: "Karfreitag", date: addDays(ostern, -2) },
    { name: "Ostermontag", date: addDays(ostern, 1) },
    { name: "Tag der Arbeit", date: new Date(year, 4, 1) },
    { name: "Christi Himmelfahrt", date: addDays(ostern, 39) },
    { name: "Pfingstmontag", date: addDays(ostern, 50) },
    { name: "Fronleichnam", date: addDays(ostern, 60) },
    { name: "Tag der Deutschen Einheit", date: new Date(year, 9, 3) },
    { name: "1. Weihnachtsfeiertag", date: new Date(year, 11, 25) },
    { name: "2. Weihnachtsfeiertag", date: new Date(year, 11, 26) }
  ];
  const map = {};
  list.forEach(h => { map[fmtISO(h.date)] = h.name; });
  return map;
}

function isHessenHoliday(isoDateStr) {
  const year = parseInt(isoDateStr.slice(0, 4), 10);
  const map = hessenHolidays(year);
  return map[isoDateStr] || null;
}

/* ---------- Google Drive ---------- */

const GDrive = {
  accessToken: null,
  tokenClient: null,

  cfg() {
    const clientId = localStorage.getItem("gd_client_id");
    const folderId = localStorage.getItem("gd_folder_id");
    if (!clientId || !folderId) return null;
    return { clientId, folderId };
  },
  saveCfg(clientId, folderId) {
    localStorage.setItem("gd_client_id", clientId);
    localStorage.setItem("gd_folder_id", folderId);
  },
  clearToken() {
    this.accessToken = null;
  },
  extractFolderId(input) {
    // akzeptiert sowohl einen kompletten Freigabe-Link als auch die reine ID
    const m = input.match(/[-\w]{20,}/);
    return m ? m[0] : input.trim();
  },
  isConnected() {
    return !!this.accessToken;
  },
  connect(clientId) {
    return new Promise((resolve, reject) => {
      if (typeof google === "undefined" || !google.accounts) {
        reject(new Error("Google-Anmeldedienst konnte nicht geladen werden (Internetverbindung prüfen)."));
        return;
      }
      this.tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: "https://www.googleapis.com/auth/drive",
        callback: (resp) => {
          if (resp.error) { reject(new Error(resp.error)); return; }
          this.accessToken = resp.access_token;
          resolve(resp.access_token);
        },
        error_callback: (err) => reject(new Error(err.type || "Anmeldung abgebrochen"))
      });
      this.tokenClient.requestAccessToken({ prompt: this.accessToken ? "" : "consent" });
    });
  },
  authHeaders() {
    return { Authorization: "Bearer " + this.accessToken };
  },
  async findFile(name, parentId, mimeType) {
    let q = `'${parentId}' in parents and name='${name.replace(/'/g, "\\'")}' and trashed=false`;
    if (mimeType) q += ` and mimeType='${mimeType}'`;
    const res = await fetch(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&spaces=drive`, { headers: this.authHeaders() });
    if (!res.ok) throw new Error("Google Drive-Anfrage fehlgeschlagen (" + res.status + ")");
    const data = await res.json();
    return data.files && data.files[0] ? data.files[0] : null;
  },
  async ensureSubfolder(name, parentId) {
    const existing = await this.findFile(name, parentId, "application/vnd.google-apps.folder");
    if (existing) return existing.id;
    const res = await fetch("https://www.googleapis.com/drive/v3/files", {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder", parents: [parentId] })
    });
    if (!res.ok) throw new Error("Unterordner konnte nicht angelegt werden (" + res.status + ")");
    return (await res.json()).id;
  },
  async multipartUpload(name, parentId, mimeType, blob) {
    const metadata = { name, parents: [parentId], mimeType };
    const form = new FormData();
    form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
    form.append("file", blob);
    const res = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart", {
      method: "POST",
      headers: this.authHeaders(),
      body: form
    });
    if (!res.ok) throw new Error("Upload fehlgeschlagen (" + res.status + ")");
    return await res.json();
  },
  async getData(cfg) {
    const file = await this.findFile(DATA_FILENAME, cfg.folderId);
    if (!file) return null;
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${file.id}?alt=media`, { headers: this.authHeaders() });
    if (!res.ok) throw new Error("Lesen fehlgeschlagen (" + res.status + ")");
    return await res.json();
  },
  async putData(cfg, data) {
    const body = JSON.stringify(data, null, 2);
    const file = await this.findFile(DATA_FILENAME, cfg.folderId);
    if (file) {
      const res = await fetch(`https://www.googleapis.com/upload/drive/v3/files/${file.id}?uploadType=media`, {
        method: "PATCH",
        headers: { ...this.authHeaders(), "Content-Type": "application/json" },
        body
      });
      if (!res.ok) throw new Error("Speichern fehlgeschlagen (" + res.status + ")");
    } else {
      await this.multipartUpload(DATA_FILENAME, cfg.folderId, "application/json", new Blob([body], { type: "application/json" }));
    }
  },
  async putPdf(cfg, filename, blob) {
    const abrechnungFolderId = await this.ensureSubfolder(PDF_SUBFOLDER, cfg.folderId);
    const existing = await this.findFile(filename, abrechnungFolderId);
    if (existing) {
      const res = await fetch(`https://www.googleapis.com/upload/drive/v3/files/${existing.id}?uploadType=media`, {
        method: "PATCH",
        headers: { ...this.authHeaders(), "Content-Type": "application/pdf" },
        body: blob
      });
      if (!res.ok) throw new Error("PDF-Upload fehlgeschlagen (" + res.status + ")");
    } else {
      await this.multipartUpload(filename, abrechnungFolderId, "application/pdf", blob);
    }
  },
  async testConnection(cfg) {
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${cfg.folderId}?fields=id,name,mimeType`, { headers: this.authHeaders() });
    if (!res.ok) throw new Error("Ordner nicht erreichbar (" + res.status + "). Prüfe die Ordner-ID und ob der Ordner mit deinem Google-Konto geteilt ist.");
    const info = await res.json();
    if (info.mimeType !== "application/vnd.google-apps.folder") throw new Error("Die angegebene ID ist kein Ordner.");
    return true;
  }
};

/* ---------- Lokaler App-Status ---------- */

const State = {
  data: { users: [], entries: [] },
  currentUser: null,
  syncStatus: "off", // off | ok | busy | error
  view: "eintrag"
};

async function sha256(text) {
  const enc = new TextEncoder().encode(text);
  const buf = await crypto.subtle.digest("SHA-256", enc);
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

async function loadFromCloud() {
  const cfg = GDrive.cfg();
  if (!cfg || !GDrive.isConnected()) { State.syncStatus = cfg ? "needsAuth" : "off"; return; }
  State.syncStatus = "busy";
  renderSyncStatus();
  try {
    const remote = await GDrive.getData(cfg);
    if (remote) {
      State.data = remote;
    } else {
      // Erststart: leere Struktur anlegen
      await GDrive.putData(cfg, State.data);
    }
    State.syncStatus = "ok";
  } catch (e) {
    console.error(e);
    State.syncStatus = "error";
  }
  renderSyncStatus();
}

async function saveToCloud() {
  const cfg = GDrive.cfg();
  if (!cfg || !GDrive.isConnected()) return;
  State.syncStatus = "busy";
  renderSyncStatus();
  try {
    await GDrive.putData(cfg, State.data);
    State.syncStatus = "ok";
  } catch (e) {
    console.error(e);
    State.syncStatus = "error";
    showToast("Synchronisation fehlgeschlagen – Änderung nur lokal gespeichert.");
  }
  renderSyncStatus();
}

function renderSyncStatus() {
  const el = document.getElementById("syncStatus");
  if (!el) return;
  const map = {
    off: ["off", "Google Drive nicht verbunden"],
    needsAuth: ["off", "Anmeldung bei Google erforderlich"],
    ok: ["", "Verbunden mit Google Drive"],
    busy: ["busy", "Synchronisiere…"],
    error: ["off", "Sync-Fehler – siehe Einstellungen"]
  };
  const [cls, text] = map[State.syncStatus];
  el.innerHTML = `<span class="dot ${cls}"></span> ${text}`;
}

function showToast(msg) {
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3200);
}

/* ---------- Rendering ---------- */

function el(html) {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstChild;
}

function currentUserCanAdmin() {
  return State.currentUser && ["kassiererin", "admin"].includes(State.currentUser.role);
}

function renderApp() {
  const root = document.getElementById("root");
  root.innerHTML = "";

  if (!State.currentUser) {
    root.appendChild(renderLogin());
    return;
  }

  root.appendChild(renderTopbar());
  const main = el(`<main></main>`);
  if (State.view === "eintrag") main.appendChild(renderEntryView());
  if (State.view === "verlauf") main.appendChild(renderHistoryView());
  if (State.view === "abrechnung") main.appendChild(renderBillingView());
  if (State.view === "einstellungen") main.appendChild(renderSettingsView());
  root.appendChild(main);
  root.appendChild(renderTabbar());
}

function renderTopbar() {
  const nc = el(`
    <header class="topbar">
      <div class="brand">Wellerode Stunden<br><small>${State.currentUser.name} · ${ROLES[State.currentUser.role]}</small>
        <div id="syncStatus" class="status-line" style="color:#93A0AF;"></div>
      </div>
      <button class="icon-btn" id="logoutBtn">Abmelden</button>
    </header>
  `);
  nc.querySelector("#logoutBtn").onclick = () => { State.currentUser = null; renderApp(); };
  renderSyncStatus();
  return nc;
}

function renderTabbar() {
  const tabs = [
    { id: "eintrag", label: "Erfassen", ic: "✎" },
    { id: "verlauf", label: "Verlauf", ic: "☰" }
  ];
  if (currentUserCanAdmin()) tabs.push({ id: "abrechnung", label: "Abrechnung", ic: "€" });
  tabs.push({ id: "einstellungen", label: "Einstellungen", ic: "⚙" });

  const bar = el(`<nav class="tabbar"></nav>`);
  tabs.forEach(t => {
    const b = el(`<button class="${State.view === t.id ? "active" : ""}"><span class="ic">${t.ic}</span>${t.label}</button>`);
    b.onclick = () => { State.view = t.id; renderApp(); };
    bar.appendChild(b);
  });
  return bar;
}

/* ---- Login ---- */

function renderLogin() {
  const wrap = el(`
    <div style="max-width:420px;margin:60px auto;padding:0 24px;">
      <h1 class="brand" style="text-align:center;">Wellerode Stunden</h1>
      <p style="text-align:center;color:var(--text-mute);margin-top:-8px;">Blasorchester Wellerode e.V.</p>
      <div class="staff"></div>
      <div class="card" id="loginCard">
        <h2>Anmelden</h2>
        <label>Name</label>
        <select id="loginName"></select>
        <label>PIN</label>
        <input id="loginPin" type="password" inputmode="numeric" maxlength="6" class="pin-input" placeholder="••••">
        <button class="primary" id="loginBtn">Anmelden</button>
        <div id="loginError" style="color:var(--danger);font-size:0.85rem;margin-top:10px;"></div>
      </div>
      <div class="card" id="setupCard" style="display:none;">
        <h2>Ersteinrichtung</h2>
        <p class="sub">Es wurde noch keine Google-Drive-Verbindung eingerichtet. Bitte zuerst konfigurieren.</p>
        <button class="secondary" id="gotoSetup">Google Drive einrichten</button>
      </div>
      <div class="card" id="connectCard" style="display:none;">
        <h2>Mit Google Drive verbinden</h2>
        <p class="sub">Um die Stundenliste zu laden, bei Google anmelden und Zugriff auf den freigegebenen Ordner erlauben.</p>
        <button class="primary" id="connectBtn">Mit Google verbinden</button>
        <div id="connectError" style="color:var(--danger);font-size:0.85rem;margin-top:10px;"></div>
      </div>
    </div>
  `);

  const cfg = GDrive.cfg();
  const loginCard = wrap.querySelector("#loginCard");
  const setupCard = wrap.querySelector("#setupCard");
  const connectCard = wrap.querySelector("#connectCard");
  loginCard.style.display = "none";

  if (!cfg) {
    setupCard.style.display = "block";
    wrap.querySelector("#gotoSetup").onclick = () => renderStandaloneSettings(wrap);
    return wrap;
  }

  if (!GDrive.isConnected()) {
    connectCard.style.display = "block";
    wrap.querySelector("#connectBtn").onclick = async () => {
      const errEl = wrap.querySelector("#connectError");
      errEl.textContent = "";
      try {
        await GDrive.connect(cfg.clientId);
        await loadFromCloud();
        renderApp();
      } catch (e) {
        errEl.textContent = "Verbindung fehlgeschlagen: " + e.message;
      }
    };
    return wrap;
  }

  loginCard.style.display = "block";
  const select = wrap.querySelector("#loginName");
  if (State.data.users.length === 0) {
    select.innerHTML = `<option value="">— keine Personen angelegt —</option>`;
  } else {
    select.innerHTML = State.data.users
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(u => `<option value="${u.id}">${u.name}</option>`).join("");
  }
  wrap.querySelector("#loginBtn").onclick = async () => {
    const userId = select.value;
    const pin = wrap.querySelector("#loginPin").value.trim();
    const err = wrap.querySelector("#loginError");
    err.textContent = "";
    const user = State.data.users.find(u => u.id === userId);
    if (!user) { err.textContent = "Bitte Person auswählen."; return; }
    const hash = await sha256(pin);
    if (hash !== user.pinHash) { err.textContent = "PIN ist falsch."; return; }
    State.currentUser = user;
    State.view = "eintrag";
    renderApp();
  };
  return wrap;
}

function renderStandaloneSettings(loginWrap) {
  loginWrap.innerHTML = "";
  loginWrap.appendChild(renderSettingsView(true));
}

/* ---- Stunden erfassen ---- */

function nextWeekday(weekday) {
  const d = new Date();
  const diff = (weekday - d.getDay() + 7) % 7 || 7;
  return addDays(d, diff);
}

function renderEntryView() {
  const wrap = el(`<div></div>`);
  const isAdmin = currentUserCanAdmin();

  const defaultDate = fmtISO(nextWeekday(4)); // nächster Donnerstag

  wrap.appendChild(el(`
    <div class="card">
      <h2>Stunden erfassen</h2>
      <p class="sub">Trage deine geleisteten Übungsstunden ein.</p>

      <label>Art der Probe</label>
      <select id="fType">
        <option value="hauptprobe">Hauptprobe (Do 19:30–21:30)</option>
        <option value="blockfloete">Blockflöten (Mi)</option>
        <option value="register">Registerübung</option>
      </select>

      <label>Datum</label>
      <input type="date" id="fDate" value="${defaultDate}">
      <div id="holidayBox"></div>

      ${isAdmin ? `
      <label>Person</label>
      <select id="fPerson">
        ${State.data.users.map(u => `<option value="${u.id}" ${u.id === State.currentUser.id ? "selected" : ""}>${u.name}</option>`).join("")}
      </select>` : ""}

      <label>Stunden</label>
      <input type="number" id="fHours" min="0.25" max="6" step="0.25" value="2">

      <label>Bemerkung (optional)</label>
      <textarea id="fNote" rows="2" placeholder="z.B. nur 1. Stunde übernommen"></textarea>

      <button class="primary" id="saveEntryBtn">Eintragen</button>
    </div>

    <div class="card">
      <h3 style="margin-top:0;">Letzte Einträge</h3>
      <div id="recentEntries"></div>
    </div>
  `));

  const dateInput = wrap.querySelector("#fDate");
  const typeInput = wrap.querySelector("#fType");
  const holidayBox = wrap.querySelector("#holidayBox");

  function checkHoliday() {
    const h = isHessenHoliday(dateInput.value);
    holidayBox.innerHTML = h
      ? `<div class="holiday-warning">Achtung: ${dateInput.value.split("-").reverse().join(".")} ist in Hessen Feiertag (${h}). Fand die Probe wirklich statt?</div>`
      : "";
  }
  dateInput.oninput = checkHoliday;
  checkHoliday();

  typeInput.onchange = () => {
    const t = REHEARSAL_TYPES[typeInput.value];
    const wd = t.weekday;
    const d = new Date(dateInput.value || Date.now());
    // auf passenden Wochentag der aktuellen Woche vorschlagen, falls abweichend
  };

  wrap.querySelector("#saveEntryBtn").onclick = async () => {
    const personId = isAdmin ? wrap.querySelector("#fPerson").value : State.currentUser.id;
    const hours = parseFloat(wrap.querySelector("#fHours").value);
    if (!hours || hours <= 0) { showToast("Bitte gültige Stundenzahl eingeben."); return; }
    const entry = {
      id: uid(),
      date: dateInput.value,
      userId: personId,
      type: typeInput.value,
      hours: hours,
      note: wrap.querySelector("#fNote").value.trim(),
      createdAt: new Date().toISOString(),
      enteredBy: State.currentUser.id
    };
    State.data.entries.push(entry);
    await saveToCloud();
    showToast("Stunden gespeichert.");
    wrap.querySelector("#fNote").value = "";
    renderRecent();
  };

  function renderRecent() {
    const box = wrap.querySelector("#recentEntries");
    const mine = State.data.entries
      .filter(e => isAdmin || e.userId === State.currentUser.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 6);
    if (mine.length === 0) { box.innerHTML = `<div class="empty">Noch keine Einträge.</div>`; return; }
    box.innerHTML = mine.map(e => entryRowHtml(e)).join("");
  }
  renderRecent();

  return wrap;
}

function userName(id) {
  const u = State.data.users.find(u => u.id === id);
  return u ? u.name : "Unbekannt";
}

function entryRowHtml(e) {
  const t = REHEARSAL_TYPES[e.type];
  const cls = e.type === "hauptprobe" ? "hauptprobe" : e.type === "blockfloete" ? "blockfloete" : "register";
  return `
    <div class="entry">
      <div>
        <div><strong>${userName(e.userId)}</strong> · ${e.hours} h</div>
        <div class="meta">${e.date.split("-").reverse().join(".")} · <span class="badge ${cls}">${t.label}</span>${e.note ? " · " + e.note : ""}</div>
      </div>
    </div>
  `;
}

/* ---- Verlauf ---- */

function renderHistoryView() {
  const wrap = el(`<div></div>`);
  const isAdmin = currentUserCanAdmin();
  const visible = State.data.entries
    .filter(e => isAdmin || e.userId === State.currentUser.id)
    .sort((a, b) => b.date.localeCompare(a.date));

  wrap.appendChild(el(`
    <div class="card">
      <h2>Verlauf</h2>
      <p class="sub">${isAdmin ? "Alle erfassten Stunden." : "Deine erfassten Stunden."}</p>
      <div id="histList">${visible.length ? visible.map(e => entryRowHtmlWithDelete(e, isAdmin)).join("") : `<div class="empty">Keine Einträge vorhanden.</div>`}</div>
    </div>
  `));

  wrap.querySelectorAll("[data-del]").forEach(btn => {
    btn.onclick = async () => {
      if (!confirm("Diesen Eintrag wirklich löschen?")) return;
      State.data.entries = State.data.entries.filter(e => e.id !== btn.dataset.del);
      await saveToCloud();
      renderApp();
    };
  });

  return wrap;
}

function entryRowHtmlWithDelete(e, canDelete) {
  const t = REHEARSAL_TYPES[e.type];
  const cls = e.type === "hauptprobe" ? "hauptprobe" : e.type === "blockfloete" ? "blockfloete" : "register";
  return `
    <div class="entry">
      <div>
        <div><strong>${userName(e.userId)}</strong> · ${e.hours} h</div>
        <div class="meta">${e.date.split("-").reverse().join(".")} · <span class="badge ${cls}">${t.label}</span>${e.note ? " · " + e.note : ""}</div>
      </div>
      ${canDelete ? `<button class="link-btn" data-del="${e.id}">Löschen</button>` : ""}
    </div>
  `;
}

/* ---- Abrechnung / PDF ---- */

function monthOptions() {
  const opts = [];
  const now = new Date();
  for (let i = 0; i < 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const val = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
    const label = d.toLocaleDateString("de-DE", { month: "long", year: "numeric" });
    opts.push(`<option value="${val}">${label}</option>`);
  }
  return opts.join("");
}

function renderBillingView() {
  const wrap = el(`
    <div class="card">
      <h2>Abrechnung</h2>
      <p class="sub">PDF für die Kassiererin generieren.</p>
      <label>Zeitraum</label>
      <select id="billMonth">${monthOptions()}</select>
      <div id="billPreview"></div>
      <button class="brass" id="genPdfBtn">PDF erstellen &amp; auf Nextcloud ablegen</button>
      <div id="billStatus" class="status-line"></div>
    </div>
  `);

  function computeTotals(monthVal) {
    const entries = State.data.entries.filter(e => e.date.startsWith(monthVal));
    const totals = {};
    entries.forEach(e => {
      const u = State.data.users.find(u => u.id === e.userId);
      if (!u) return;
      if (!totals[u.id]) totals[u.id] = { name: u.name, role: u.role, rate: u.rate || 0, hours: 0 };
      totals[u.id].hours += e.hours;
    });
    return Object.values(totals);
  }

  function renderPreview() {
    const monthVal = wrap.querySelector("#billMonth").value;
    const totals = computeTotals(monthVal);
    const box = wrap.querySelector("#billPreview");
    if (totals.length === 0) {
      box.innerHTML = `<div class="empty">Keine Einträge in diesem Monat.</div>`;
      return;
    }
    let sum = 0;
    const rows = totals.map(t => {
      const amount = t.hours * t.rate;
      sum += amount;
      return `<tr><td>${t.name}</td><td>${t.hours} h</td><td>${t.rate.toFixed(2)} €/h</td><td>${amount.toFixed(2)} €</td></tr>`;
    }).join("");
    box.innerHTML = `
      <table class="pdf-preview">
        <thead><tr><th>Person</th><th>Stunden</th><th>Satz</th><th>Betrag</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <div class="total-row"><span>Gesamt</span><span>${sum.toFixed(2)} €</span></div>
    `;
  }

  wrap.querySelector("#billMonth").onchange = renderPreview;
  renderPreview();

  wrap.querySelector("#genPdfBtn").onclick = async () => {
    const statusEl = wrap.querySelector("#billStatus");
    const monthVal = wrap.querySelector("#billMonth").value;
    const totals = computeTotals(monthVal);
    if (totals.length === 0) { showToast("Keine Daten für diesen Zeitraum."); return; }
    statusEl.textContent = "PDF wird erstellt…";
    try {
      const blob = await buildPdf(monthVal, totals);
      const filename = `Uebungsstunden_${monthVal}.pdf`;
      const cfg = GDrive.cfg();
      if (cfg && GDrive.isConnected()) {
        await GDrive.putPdf(cfg, filename, blob);
        statusEl.textContent = `Abgelegt in "${PDF_SUBFOLDER}/${filename}" auf Google Drive.`;
      }
      // zusätzlich lokal zum Download anbieten
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = filename; a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error(e);
      statusEl.textContent = "Fehler: " + e.message;
    }
  };

  return wrap;
}

async function buildPdf(monthVal, totals) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF();
  const [y, m] = monthVal.split("-");
  const label = new Date(parseInt(y), parseInt(m) - 1, 1).toLocaleDateString("de-DE", { month: "long", year: "numeric" });

  doc.setFontSize(16);
  doc.text("Blasorchester Wellerode e.V.", 14, 18);
  doc.setFontSize(11);
  doc.text(`Übungsstunden-Abrechnung – ${label}`, 14, 26);
  doc.setFontSize(9);
  doc.text(`Erstellt am ${new Date().toLocaleDateString("de-DE")}`, 14, 32);

  let yPos = 44;
  doc.setFontSize(10);
  doc.setFont(undefined, "bold");
  doc.text("Person", 14, yPos);
  doc.text("Rolle", 80, yPos);
  doc.text("Stunden", 125, yPos);
  doc.text("Satz", 150, yPos);
  doc.text("Betrag", 175, yPos);
  doc.setFont(undefined, "normal");
  yPos += 4;
  doc.line(14, yPos, 196, yPos);
  yPos += 6;

  let sum = 0;
  totals.forEach(t => {
    const amount = t.hours * t.rate;
    sum += amount;
    doc.text(t.name, 14, yPos);
    doc.text(ROLES[t.role] || t.role, 80, yPos);
    doc.text(String(t.hours), 125, yPos);
    doc.text(t.rate.toFixed(2) + " €", 150, yPos);
    doc.text(amount.toFixed(2) + " €", 175, yPos);
    yPos += 7;
  });

  yPos += 3;
  doc.line(14, yPos, 196, yPos);
  yPos += 8;
  doc.setFont(undefined, "bold");
  doc.text("Gesamtbetrag", 14, yPos);
  doc.text(sum.toFixed(2) + " €", 175, yPos);

  return doc.output("blob");
}

/* ---- Einstellungen ---- */

function renderSettingsView(isStandalone) {
  const isAdmin = State.currentUser && currentUserCanAdmin();
  const cfg = GDrive.cfg() || { clientId: "", folderId: "" };

  const wrap = el(`
    <div>
      <div class="card">
        <h2>Google-Drive-Verbindung</h2>
        <p class="sub">Die Daten werden als Datei im angegebenen, freigegebenen Google-Drive-Ordner gespeichert. Nötig sind eine <strong>OAuth-Client-ID</strong> aus der Google Cloud Console und die <strong>Ordner-ID</strong> (aus dem Freigabe-Link).</p>
        <label>Google OAuth Client-ID</label>
        <input id="gdClientId" placeholder="xxxxxxxx.apps.googleusercontent.com" value="${cfg.clientId}">
        <label>Ordner-ID oder Freigabe-Link</label>
        <input id="gdFolder" placeholder="https://drive.google.com/drive/folders/…" value="${cfg.folderId}">
        <button class="primary" id="gdSaveBtn">Verbindung speichern &amp; verbinden</button>
        <div id="gdStatus" class="status-line"></div>
      </div>
      ${isAdmin || isStandalone ? renderUserAdminHtml() : ""}
    </div>
  `);

  wrap.querySelector("#gdSaveBtn").onclick = async () => {
    const clientId = wrap.querySelector("#gdClientId").value.trim();
    const folderId = GDrive.extractFolderId(wrap.querySelector("#gdFolder").value.trim());
    const statusEl = wrap.querySelector("#gdStatus");
    if (!clientId || !folderId) { statusEl.textContent = "Bitte Client-ID und Ordner angeben."; return; }
    statusEl.textContent = "Verbinde mit Google…";
    try {
      await GDrive.connect(clientId);
      await GDrive.testConnection({ folderId });
      GDrive.saveCfg(clientId, folderId);
      statusEl.textContent = "Verbindung erfolgreich gespeichert.";
      await loadFromCloud();
      showToast("Google Drive verbunden.");
      if (isStandalone) { renderApp(); }
      else { attachUserAdminHandlers(wrap); }
    } catch (e) {
      statusEl.textContent = "Fehler: " + e.message;
    }
  };

  attachUserAdminHandlers(wrap);
  return wrap;
}

function renderUserAdminHtml() {
  return `
    <div class="card">
      <h2>Personen verwalten</h2>
      <p class="sub">Übungsleiter, Registerführer und Kassiererin(nen) anlegen. Jede Person erhält einen 4- bis 6-stelligen PIN zur Anmeldung.</p>
      <div id="userList"></div>
      <h3 style="margin-top:18px;">Neue Person</h3>
      <label>Name</label>
      <input id="nuName">
      <label>Rolle</label>
      <select id="nuRole">
        ${Object.entries(ROLES).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}
      </select>
      <label>Stundensatz (€)</label>
      <input id="nuRate" type="number" step="0.5" min="0" value="0">
      <label>PIN (4–6 Ziffern)</label>
      <input id="nuPin" type="password" inputmode="numeric" maxlength="6">
      <button class="secondary" id="nuAddBtn">Person hinzufügen</button>
    </div>
  `;
}

function attachUserAdminHandlers(wrap) {
  const listEl = wrap.querySelector("#userList");
  if (!listEl) return;

  function renderList() {
    if (State.data.users.length === 0) { listEl.innerHTML = `<div class="empty">Noch keine Personen angelegt.</div>`; return; }
    listEl.innerHTML = State.data.users.map(u => `
      <div class="entry">
        <div>
          <div><strong>${u.name}</strong></div>
          <div class="meta">${ROLES[u.role]} · ${(u.rate || 0).toFixed(2)} €/h</div>
        </div>
        <button class="link-btn" data-rm="${u.id}">Entfernen</button>
      </div>
    `).join("");
    listEl.querySelectorAll("[data-rm]").forEach(btn => {
      btn.onclick = async () => {
        if (!confirm("Person wirklich entfernen? Bereits erfasste Stunden bleiben erhalten.")) return;
        State.data.users = State.data.users.filter(u => u.id !== btn.dataset.rm);
        await saveToCloud();
        renderList();
      };
    });
  }
  renderList();

  const addBtn = wrap.querySelector("#nuAddBtn");
  if (addBtn) {
    addBtn.onclick = async () => {
      const name = wrap.querySelector("#nuName").value.trim();
      const role = wrap.querySelector("#nuRole").value;
      const rate = parseFloat(wrap.querySelector("#nuRate").value) || 0;
      const pin = wrap.querySelector("#nuPin").value.trim();
      if (!name || !/^\d{4,6}$/.test(pin)) { showToast("Bitte Name und 4–6-stellige PIN angeben."); return; }
      const pinHash = await sha256(pin);
      State.data.users.push({ id: uid(), name, role, rate, pinHash });
      await saveToCloud();
      wrap.querySelector("#nuName").value = "";
      wrap.querySelector("#nuPin").value = "";
      wrap.querySelector("#nuRate").value = "0";
      renderList();
      showToast("Person angelegt.");
    };
  }
}

/* ---------- Start ---------- */

async function init() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("service-worker.js").catch(() => {});
  }
  await loadFromCloud();
  renderApp();
}

document.addEventListener("DOMContentLoaded", init);
