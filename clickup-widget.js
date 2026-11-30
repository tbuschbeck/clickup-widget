/*
 * ClickUp – Meine Aufgaben (Scriptable-Widget, Modul)
 * Wird vom Lade-Skript scriptable/loader.js aus GitHub geladen und ausgeführt.
 * Zeigt alle dir zugewiesenen, offenen ClickUp-Aufgaben sortiert nach Fälligkeit.
 * Überfällig = rot, heute = orange, ohne Datum = am Ende (abschaltbar).
 *
 * Einrichtung:
 *  1. Skript in Scriptable anlegen und EINMAL in der App starten → API-Token eingeben
 *     (ClickUp → Avatar → Einstellungen → Apps → API Token, beginnt mit "pk_").
 *     Das Token wird in der iOS-Keychain gespeichert, nicht im Skript.
 *  2. Homescreen → Widget hinzufügen → Scriptable (klein/mittel/groß)
 *     → Widget bearbeiten → Script: "ClickUp Aufgaben".
 *  3. Erneut in der App starten → Menü mit Vorschau und "Token ändern".
 */

const VERSION = "1.1.0";

// ---------- Einstellungen ----------
const CONFIG = {
  includeSubtasks: true,   // zugewiesene Unteraufgaben anzeigen
  showUndated: true,       // Aufgaben ohne Fälligkeitsdatum am Ende anzeigen
  showListName: true,      // Listenname in mittel/groß anzeigen
  refreshMinutes: 15,      // Wunsch-Intervall (iOS entscheidet letztlich selbst)
  maxPagesPerWorkspace: 5, // je 100 Aufgaben
  openUrl: "https://app.clickup.com", // Tipp auf Widget-Hintergrund
};

// ---------- Konstanten ----------
const KEY = "clickup_api_token";
const API = "https://api.clickup.com/api/v2";
const fm = FileManager.local();
const CACHE = fm.joinPath(fm.documentsDirectory(), "clickup-widget-cache.json");

const C = {
  bg: Color.dynamic(new Color("#ffffff"), new Color("#1c1c1e")),
  text: Color.dynamic(new Color("#1c1c1e"), new Color("#f2f2f7")),
  sub: Color.dynamic(new Color("#8e8e93"), new Color("#8e8e93")),
  overdue: new Color("#e5484d"),
  today: new Color("#f0a020"),
  accent: new Color("#7b68ee"),
};

// ---------- Token ----------
async function askToken() {
  const a = new Alert();
  a.title = "ClickUp API-Token";
  a.message = "ClickUp → Einstellungen → Apps → API Token (beginnt mit pk_)";
  a.addSecureTextField("pk_…");
  a.addAction("Speichern");
  a.addCancelAction("Abbrechen");
  if ((await a.present()) === -1) return null;
  const t = a.textFieldValue(0).trim();
  if (!t) return null;
  Keychain.set(KEY, t);
  if (fm.fileExists(CACHE)) fm.remove(CACHE);
  return t;
}

async function getToken() {
  if (Keychain.contains(KEY)) return Keychain.get(KEY);
  if (config.runsInWidget) return null;
  return await askToken();
}

// ---------- API ----------
async function api(path, token) {
  const r = new Request(API + path);
  r.headers = { Authorization: token };
  r.timeoutInterval = 20;
  const json = await r.loadJSON();
  const code = r.response ? r.response.statusCode : 0;
  if (code >= 400) throw new Error(code === 401 ? "Token ungültig (401)" : (json.err || "HTTP " + code));
  return json;
}

async function fetchTasks(token) {
  const me = (await api("/user", token)).user;
  const teams = (await api("/team", token)).teams || [];
  const tasks = [];
  const seen = new Set();

  for (const team of teams) {
    for (let page = 0; page < CONFIG.maxPagesPerWorkspace; page++) {
      const q = [
        "page=" + page,
        "assignees[]=" + me.id,
        "include_closed=false",
        "subtasks=" + CONFIG.includeSubtasks,
        "order_by=due_date",
      ].join("&");
      const res = await api("/team/" + team.id + "/task?" + q, token);
      const list = res.tasks || [];
      for (const t of list) {
        const type = t.status && t.status.type;
        if (type === "closed" || type === "done") continue;
        if (seen.has(t.id)) continue;
        seen.add(t.id);
        tasks.push({
          id: t.id,
          name: t.name,
          url: t.url,
          due: t.due_date ? Number(t.due_date) : null,
          list: t.list ? t.list.name : "",
          status: t.status ? t.status.status : "",
          statusColor: t.status ? t.status.color : null,
        });
      }
      if (res.last_page === true || list.length < 100) break;
    }
  }

  tasks.sort((a, b) => {
    if (a.due === null && b.due === null) return a.name.localeCompare(b.name, "de");
    if (a.due === null) return 1;
    if (b.due === null) return -1;
    return a.due - b.due;
  });
  return CONFIG.showUndated ? tasks : tasks.filter(t => t.due !== null);
}

// ---------- Cache ----------
function saveCache(data) {
  try { fm.writeString(CACHE, JSON.stringify(data)); } catch (e) {}
}
function loadCache() {
  try { return fm.fileExists(CACHE) ? JSON.parse(fm.readString(CACHE)) : null; } catch (e) { return null; }
}

// ---------- Datum ----------
function dayDiff(ms) {
  const a = new Date(); a.setHours(0, 0, 0, 0);
  const b = new Date(ms); b.setHours(0, 0, 0, 0);
  return Math.round((b - a) / 86400000);
}

function dueLabel(ms) {
  if (ms === null) return { text: "—", color: C.sub };
  const d = new Date(ms);
  const diff = dayDiff(ms);
  const ddmm = d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" });
  if (diff < 0) return { text: diff === -1 ? "gestern" : ddmm, color: C.overdue };
  if (diff === 0) return { text: "heute", color: C.today };
  if (diff === 1) return { text: "morgen", color: C.text };
  if (diff < 7) return { text: d.toLocaleDateString("de-DE", { weekday: "short" }), color: C.text };
  return { text: ddmm, color: C.sub };
}

// ---------- Widget ----------
function layout(family) {
  switch (family) {
    case "small":  return { rows: 5,  font: 13, dateW: 46, list: false, header: 14 };
    case "medium": return { rows: 5,  font: 14, dateW: 56, list: true,  header: 15 };
    case "extraLarge": return { rows: 12, font: 15, dateW: 62, list: true, header: 16 };
    default:       return { rows: 12, font: 15, dateW: 62, list: true,  header: 16 };
  }
}

function buildWidget(data, family, note) {
  const L = layout(family);
  const w = new ListWidget();
  w.backgroundColor = C.bg;
  w.setPadding(12, 14, 10, 14);
  w.url = CONFIG.openUrl;

  const tasks = data ? data.tasks : [];
  const overdue = tasks.filter(t => t.due !== null && dayDiff(t.due) < 0).length;

  // Kopfzeile
  const head = w.addStack();
  head.centerAlignContent();
  const title = head.addText(family === "small" ? "Aufgaben" : "Meine Aufgaben");
  title.font = Font.boldSystemFont(L.header);
  title.textColor = C.accent;
  head.addSpacer();
  const cnt = head.addText(overdue > 0 ? overdue + " überf. · " + tasks.length : String(tasks.length));
  cnt.font = Font.mediumSystemFont(L.header - 2);
  cnt.textColor = overdue > 0 ? C.overdue : C.sub;
  w.addSpacer(6);

  if (!data) {
    const t = w.addText(note || "Keine Daten");
    t.font = Font.systemFont(L.font);
    t.textColor = C.sub;
    w.addSpacer();
    return w;
  }

  if (tasks.length === 0) {
    const t = w.addText("Alles erledigt 🎉");
    t.font = Font.systemFont(L.font);
    t.textColor = C.sub;
  }

  const shown = tasks.slice(0, L.rows - (tasks.length > L.rows ? 1 : 0));
  for (const task of shown) {
    const row = w.addStack();
    row.centerAlignContent();
    if (task.url) row.url = task.url;

    const lbl = dueLabel(task.due);
    const dStack = row.addStack();
    dStack.size = new Size(L.dateW, 0);
    const dt = dStack.addText(lbl.text);
    dt.font = Font.mediumMonospacedSystemFont(L.font - 1);
    dt.textColor = lbl.color;
    dt.lineLimit = 1;
    dStack.addSpacer();

    const name = row.addText(task.name);
    name.font = Font.systemFont(L.font);
    name.textColor = C.text;
    name.lineLimit = 1;

    row.addSpacer();
    if (L.list && CONFIG.showListName && task.list) {
      row.addSpacer(6);
      const li = row.addText(task.list);
      li.font = Font.systemFont(L.font - 2);
      li.textColor = C.sub;
      li.lineLimit = 1;
    }
    w.addSpacer(3);
  }

  w.addSpacer();

  // Fußzeile
  const foot = w.addStack();
  if (tasks.length > shown.length) {
    const more = foot.addText("+ " + (tasks.length - shown.length) + " weitere");
    more.font = Font.systemFont(L.font - 3);
    more.textColor = C.sub;
  }
  foot.addSpacer();
  if (note) {
    const n = foot.addText(note);
    n.font = Font.systemFont(L.font - 3);
    n.textColor = C.overdue;
    n.lineLimit = 1;
  }

  w.refreshAfterDate = new Date(Date.now() + CONFIG.refreshMinutes * 60000);
  return w;
}

// ---------- Ablauf ----------
async function loadData(token) {
  if (!token) return { data: loadCache(), note: "Kein Token – Skript in Scriptable öffnen" };
  try {
    const data = { ts: Date.now(), tasks: await fetchTasks(token) };
    saveCache(data);
    return { data, note: null };
  } catch (e) {
    const cached = loadCache();
    if (cached) {
      const t = new Date(cached.ts).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
      return { data: cached, note: "offline · Stand " + t };
    }
    return { data: null, note: "Fehler: " + e.message };
  }
}

async function main() {
  let token = await getToken();

  if (config.runsInWidget) {
    const { data, note } = await loadData(token);
    Script.setWidget(buildWidget(data, config.widgetFamily, note));
    return;
  }

  // In der App: kleines Menü
  const m = new Alert();
  m.title = "ClickUp Aufgaben";
  m.message = "Version " + VERSION;
  m.addAction("Vorschau groß");
  m.addAction("Vorschau mittel");
  m.addAction("Vorschau klein");
  m.addAction("Token ändern");
  m.addCancelAction("Fertig");
  const choice = await m.present();
  if (choice === -1) return;
  if (choice === 3) {
    token = await askToken();
    if (!token) return;
  }
  const family = ["large", "medium", "small", "large"][choice];
  const { data, note } = await loadData(token);
  const w = buildWidget(data, family, note);
  if (family === "small") await w.presentSmall();
  else if (family === "medium") await w.presentMedium();
  else await w.presentLarge();
}

module.exports = { run: main, VERSION };
