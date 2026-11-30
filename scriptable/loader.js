// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-purple; icon-glyph: tasks;

/*
 * ClickUp Aufgaben – Lade-Skript
 * Holt den Widget-Code aus GitHub (Branch "stable"), speichert ihn lokal
 * und führt ihn aus. Ist GitHub nicht erreichbar oder der Code ungültig,
 * läuft die zuletzt geladene Version weiter.
 * Dieses Skript muss nie wieder geändert werden.
 */

const REPO = "tbuschbeck/clickup-widget";
const BRANCH = "stable";
const FILE = "clickup-widget.js";

const fm = FileManager.local();
const dir = fm.joinPath(fm.libraryDirectory(), "clickup-widget");
if (!fm.fileExists(dir)) fm.createDirectory(dir, true);
const codePath = fm.joinPath(dir, "main.js");

async function update() {
  const r = new Request("https://raw.githubusercontent.com/" + REPO + "/" + BRANCH + "/" + FILE);
  r.timeoutInterval = 10;
  const code = await r.loadString();
  const status = r.response ? r.response.statusCode : 0;
  if (status !== 200) throw new Error("HTTP " + status);
  if (!code.includes("module.exports")) throw new Error("Ungültiger Code");
  fm.writeString(codePath, code);
}

try {
  await update();
} catch (e) {
  console.warn("Update fehlgeschlagen, nutze lokale Version: " + e.message);
}

if (fm.fileExists(codePath)) {
  const widget = importModule(codePath);
  await widget.run();
} else {
  const w = new ListWidget();
  w.addText("Widget-Code konnte nicht geladen werden. Internetverbindung prüfen.");
  if (config.runsInWidget) Script.setWidget(w);
  else await w.presentMedium();
}

Script.complete();
