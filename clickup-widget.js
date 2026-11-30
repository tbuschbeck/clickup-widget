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

const VERSION = "1.3.0";

// ---------- Einstellungen ----------
const CONFIG = {
  includeSubtasks: true,   // zugewiesene Unteraufgaben anzeigen
  showUndated: true,       // Aufgaben ohne Fälligkeitsdatum am Ende anzeigen
  showListName: true,      // Listenname in mittel/groß anzeigen (nur bei mehreren Listen)
  showStatusDot: true,     // farbiger Punkt in ClickUp-Statusfarbe
  showPriorityFlag: true,  // Flagge bei Priorität "dringend" und "hoch"
  showTime: true,          // Uhrzeit bei Fälligkeit mit Uhrzeit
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
          // ClickUp: 1 = dringend, 2 = hoch, 3 = normal, 4 = niedrig, null = keine
          priority: t.priority ? Number(t.priority.orderindex || t.priority.id) || null : null,
          hasTime: t.due_date_time === true,
        });
      }
      if (res.last_page === true || list.length < 100) break;
    }
  }

  // Nach Tag, innerhalb des Tages nach Priorität, dann Uhrzeit, dann Name
  const prio = t => t.priority || 5;
  const dayKey = t => { const d = new Date(t.due); d.setHours(0, 0, 0, 0); return d.getTime(); };
  tasks.sort((a, b) => {
    if (a.due === null && b.due !== null) return 1;
    if (b.due === null && a.due !== null) return -1;
    if (a.due !== null && b.due !== null && dayKey(a) !== dayKey(b)) return dayKey(a) - dayKey(b);
    if (prio(a) !== prio(b)) return prio(a) - prio(b);
    if (a.due !== null && b.due !== null && a.due !== b.due) return a.due - b.due;
    return a.name.localeCompare(b.name, "de");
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

function timeOf(ms) {
  return new Date(ms).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
}

function dueLabel(ms, hasTime) {
  if (ms === null) return { text: "—", color: C.sub };
  const d = new Date(ms);
  const diff = dayDiff(ms);
  const ddmm = d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" });
  const withTime = hasTime && CONFIG.showTime;
  if (diff < 0) return { text: diff === -1 ? "gestern" : ddmm, color: C.overdue };
  if (diff === 0) return { text: withTime ? timeOf(ms) : "heute", color: C.today };
  if (diff === 1) return { text: "morgen", color: C.text };
  if (diff < 7) return { text: d.toLocaleDateString("de-DE", { weekday: "short" }), color: C.text };
  return { text: ddmm, color: C.sub };
}

// ---------- Widget ----------
// budget = verfügbare Höhe in "Textzeilen" (ohne Kopfzeile), cpl = Zeichen pro Zeile mit Datumsspalte
function layout(family) {
  switch (family) {
    case "small":  return { budget: 6,   font: 13, dateW: 36, header: 14, sections: false, list: false, cpl: 12, cplNoDate: 5 };
    case "medium": return { budget: 5.5, font: 14, dateW: 44, header: 15, sections: false, list: true,  cpl: 34, cplNoDate: 6 };
    default:       return { budget: 15,  font: 15, dateW: 46, header: 16, sections: true,  list: true,  cpl: 32, cplNoDate: 6 };
  }
}

const SECTIONS = ["Überfällig", "Heute", "Morgen", "Nächste Tage", "Später", "Ohne Datum"];

function bucketOf(ms) {
  if (ms === null) return 5;
  const d = dayDiff(ms);
  if (d < 0) return 0;
  if (d === 0) return 1;
  if (d === 1) return 2;
  if (d < 7) return 3;
  return 4;
}

function sectionColor(b) {
  if (b === 0) return C.overdue;
  if (b === 1) return C.today;
  return C.sub;
}

// In Abschnitten "Heute", "Morgen", "Ohne Datum" ist das Datum redundant
function showDateFor(task, L) {
  if (!L.sections) return true;
  const b = bucketOf(task.due);
  if ((b === 1 || b === 2) && task.hasTime && CONFIG.showTime) return true;
  return !(b === 1 || b === 2 || b === 5);
}

// Label für die Datumsspalte; unter "Morgen" mit Uhrzeit nur die Uhrzeit
function labelFor(task, L) {
  if (L.sections && bucketOf(task.due) === 2 && task.hasTime && CONFIG.showTime) {
    return { text: timeOf(task.due), color: C.text };
  }
  return dueLabel(task.due, task.hasTime);
}

function isFlagged(task) {
  return CONFIG.showPriorityFlag && (task.priority === 1 || task.priority === 2);
}

function rowCost(task, L, showDate, showList) {
  let cpl = showDate ? L.cpl : L.cpl + L.cplNoDate;
  if (CONFIG.showStatusDot && task.statusColor) cpl -= 2;
  if (isFlagged(task)) cpl -= 2;
  const lines = task.name.length > cpl ? 2 : 1;
  return lines + 0.35 + (showList ? 0.75 : 0);
}

function addTaskRow(w, task, L, showDate, showList) {
  const row = w.addStack();
  row.topAlignContent();
  if (task.url) row.url = task.url;

  if (showDate) {
    const lbl = labelFor(task, L);
    const d = row.addStack();
    d.size = new Size(L.dateW, 0);
    const t = d.addText(lbl.text);
    t.font = Font.mediumSystemFont(L.font - 1);
    t.textColor = lbl.color;
    t.lineLimit = 1;
    t.minimumScaleFactor = 0.7;
    d.addSpacer();
  }

  if (CONFIG.showStatusDot && task.statusColor) {
    const dot = row.addText("●");
    dot.font = Font.systemFont(L.font - 4);
    dot.textColor = new Color(task.statusColor);
    row.addSpacer(4);
  }

  if (isFlagged(task)) {
    const sym = SFSymbol.named("flag.fill");
    sym.applyFont(Font.systemFont(L.font - 3));
    const img = row.addImage(sym.image);
    img.imageSize = new Size(L.font - 3, L.font - 3);
    img.tintColor = task.priority === 1 ? C.overdue : C.today;
    row.addSpacer(4);
  }

  const col = row.addStack();
  col.layoutVertically();
  const n = col.addText(task.name);
  n.font = Font.systemFont(L.font);
  n.textColor = C.text;
  n.lineLimit = 2;
  if (showList) {
    const li = col.addText(task.list);
    li.font = Font.systemFont(L.font - 3);
    li.textColor = C.sub;
    li.lineLimit = 1;
  }
  row.addSpacer();
}

function buildWidget(data, family, note) {
  const L = layout(family);
  const w = new ListWidget();
  w.backgroundColor = C.bg;
  w.setPadding(12, 14, 10, 14);
  w.url = CONFIG.openUrl;

  const tasks = data ? data.tasks : [];
  const overdue = tasks.filter(t => t.due !== null && dayDiff(t.due) < 0).length;
  // Listenname nur, wenn die Aufgaben aus mehr als einer Liste kommen
  const showList = L.list && CONFIG.showListName && new Set(tasks.map(t => t.list)).size > 1;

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

  // So viele Aufgaben wie in die Höhe passen (Platz für Fußzeile reservieren)
  let used = 0;
  let shown = 0;
  let currentBucket = -1;
  const footerReserve = 0.9;
  for (const task of tasks) {
    const showDate = showDateFor(task, L);
    const b = bucketOf(task.due);
    const needsHeader = L.sections && b !== currentBucket;
    const cost = rowCost(task, L, showDate, showList) + (needsHeader ? 1.2 : 0);
    const isLast = shown === tasks.length - 1;
    if (used + cost > L.budget - (isLast ? 0 : footerReserve)) break;

    if (needsHeader) {
      if (currentBucket !== -1) w.addSpacer(4);
      const h = w.addText(SECTIONS[b]);
      h.font = Font.semiboldSystemFont(L.font - 3);
      h.textColor = sectionColor(b);
      w.addSpacer(2);
      currentBucket = b;
    }
    addTaskRow(w, task, L, showDate, showList);
    w.addSpacer(5);
    used += cost;
    shown++;
  }

  w.addSpacer();

  // Fußzeile
  const foot = w.addStack();
  if (tasks.length > shown) {
    const more = foot.addText("+ " + (tasks.length - shown) + " weitere");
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
