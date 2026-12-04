import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import * as core from "../game-core.js";

const source = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8")
  .replace(/^import[\s\S]*?from "[^"]+";\s*/gm, "");

function gameFixture(id = "partie", status = "active") {
  const game = core.createGame(["Anna", "Ben", "Cem"], { gameId: id, maxCards: 2, now: "2026-01-01T00:00:00Z" });
  game.status = status;
  game.rounds[0].phase = "complete";
  game.rounds[0].bids = { p1: 0, p2: 0, p3: 0 };
  game.rounds[0].tricks = { p1: 0, p2: 1, p3: 0 };
  game.rounds[1].phase = "playing";
  game.rounds[1].bids = { p1: 0, p2: 0, p3: 1 };
  game.rounds[1].tricks = { p1: 1 };
  return game;
}

function harness(initial = {}) {
  const storage = new Map(Object.entries(initial));
  const elements = new Map();
  const events = new Map();
  const confirms = [];
  const timers = [];
  let confirmResult = true;
  let renders = 0;
  function element(id) {
    if (!elements.has(id)) {
      let html = "";
      elements.set(id, {
        open: false, hidden: true, dataset: {}, scrollTop: 0, value: "",
        classList: { add() {}, remove() {} },
        get innerHTML() { return html; },
        set innerHTML(value) { html = value; if (id === "#app") renders += 1; },
        addEventListener() {}, setAttribute() {}, contains() { return false; },
        querySelector() { return null; }, querySelectorAll() { return []; },
        close() { this.open = false; }, showModal() { this.open = true; }, focus() {},
      });
    }
    return elements.get(id);
  }
  const document = {
    activeElement: null,
    querySelector: element,
    addEventListener(name, callback) { events.set(name, callback); },
  };
  const window = {
    confirm(question) { confirms.push(question); return confirmResult; },
    setTimeout(callback, delay) { timers.push({ callback, delay }); return timers.length; },
    clearTimeout() {}, setInterval() {}, clearInterval() {},
    addEventListener() {}, scrollTo() {}, requestAnimationFrame() {},
  };
  const context = vm.createContext({
    ...core, document, window, Intl, Date, Math, Map, Set, Number, String, Array, Object,
    JSON, structuredClone, TextEncoder, URL, Blob,
    navigator: {}, crypto: { randomUUID: () => "test-device" },
    localStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)), removeItem: (key) => storage.delete(key) },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    renderStatistics: () => "statistics",
    fetch: () => { throw new Error("Unexpected network request"); },
    setTimeout: window.setTimeout, clearTimeout: window.clearTimeout,
    requestAnimationFrame() {},
  });
  vm.runInContext(source, context);
  const run = (code) => vm.runInContext(code, context);
  const read = (code) => JSON.parse(JSON.stringify(run(code)));
  const set = (name, value) => { context.__value = value; run(`${name} = structuredClone(__value)`); delete context.__value; };
  return { run, read, set, context, storage, confirms, timers, elements, events,
    cancel() { confirmResult = false; }, renders: () => renders };
}

test("Eine beendete laufende Partie bleibt mit allen Eingaben als unvollständig erhalten", () => {
  const h = harness();
  const game = gameFixture();
  h.set("game", game);
  h.run("requestNewGame()");
  const archive = h.read("archivedGames");
  assert.equal(h.read("game"), null);
  assert.equal(archive[0].status, "abandoned");
  assert.ok(archive[0].abandonedAt);
  assert.deepEqual(archive[0].rounds, game.rounds);
  assert.match(h.confirms[0], /Archiv/);
  const reloaded = harness(Object.fromEntries(h.storage));
  assert.equal(reloaded.read("archivedGames[0].status"), "abandoned");
  assert.equal(reloaded.read("game"), null);
});

test("Abbruch einer Löschbestätigung ändert weder Archiv noch aktuelle Partie", () => {
  const h = harness();
  const game = gameFixture();
  h.set("game", game);
  h.cancel();
  h.run("deleteSelectedGame(game)");
  assert.deepEqual(h.read("game"), game);
  assert.deepEqual(h.read("deletedGames"), []);
});

test("Gezieltes Löschen entfernt dieselbe aktuelle Endpartie und verhindert Wiederherstellung", () => {
  const target = gameFixture("exact.game/id", "finished");
  const other = gameFixture("keep", "finished");
  const h = harness();
  h.set("game", target);
  h.set("archivedGames", [target, other]);
  h.run("deleteSelectedGame(archivedGames[0])");
  assert.deepEqual(h.read("archivedGames.map(g => g.gameId)"), ["keep"]);
  assert.equal(h.read("game"), null);
  assert.equal(h.read("deletedGames[0].gameId"), "exact.game/id");
  assert.match(h.confirms[0], /Anna, Ben, Cem/);
  assert.match(h.confirms[0], /aktuelle Partie wird ebenfalls geschlossen/);
  h.context.old = target;
  h.run("mergeArchivedGames([old])");
  assert.deepEqual(h.read("archivedGames.map(g => g.gameId)"), ["keep"]);
  h.storage.set("bruno.game.v1", JSON.stringify(target));
  h.storage.set("bruno.archive.v1", JSON.stringify([target, other]));
  const reloaded = harness(Object.fromEntries(h.storage));
  assert.equal(reloaded.read("game"), null);
  assert.deepEqual(reloaded.read("archivedGames.map(g => g.gameId)"), ["keep"]);
});

test("Ein alter Löschbutton darf eine inzwischen andere aktuelle Partie nicht löschen", () => {
  const h = harness();
  h.set("game", gameFixture("new-game"));
  const button = { dataset: { action: "delete-current-game", gameId: "old-game" } };
  h.events.get("click")({ target: { closest: () => button } });
  assert.equal(h.read("game.gameId"), "new-game");
  assert.equal(h.confirms.length, 0);
  assert.deepEqual(h.read("deletedGames"), []);
});

test("Import erhält ersetzte laufende Partien, importiert unvollständige Archive und respektiert Löschungen", async () => {
  const h = harness();
  h.set("game", gameFixture("previous"));
  const incoming = gameFixture("incoming");
  const abandoned = gameFixture("abandoned", "abandoned");
  const deleted = gameFixture("deleted", "finished");
  const backup = { type: "bruno-full-backup", activeGame: incoming, archivedGames: [abandoned, deleted], deletedGames: [{ gameId: "deleted", deletedAt: 12345 }] };
  h.context.file = { text: async () => JSON.stringify(backup) };
  await h.run("importGameFromFile(file)");
  assert.equal(h.read("game.gameId"), "incoming");
  assert.deepEqual(h.read("archivedGames.map(g => g.gameId).sort()"), ["abandoned", "previous"]);
  assert.equal(h.read("archivedGames.find(g => g.gameId === 'previous').status"), "abandoned");
  h.context.file = { text: async () => JSON.stringify({ ...backup, activeGame: deleted }) };
  await h.run("importGameFromFile(file)");
  assert.equal(h.read("game.gameId"), "incoming");
});

test("Remote-Löschung wird auch bei alter Revisionsnummer sofort angezeigt", async () => {
  const h = harness();
  h.set("game", gameFixture("deleted"));
  h.run("appUnlocked = true; onlineRevision = 999; bidWizard = {gameId: 'deleted'}");
  h.context.fetch = async () => ({ ok: true, json: async () => ({ version: 1, updatedAt: 99, deletedGames: [{ gameId: "deleted", deletedAt: Date.now() }] }) });
  const before = h.renders();
  await h.run("refreshOnlineSession()");
  assert.equal(h.read("game"), null);
  assert.equal(h.read("bidWizard"), null);
  assert.ok(h.renders() > before);
});

test("ETag-Konflikt liest erneut und übernimmt konkurrierende Löschung vor erneutem Schreiben", async () => {
  const h = harness();
  const deleted = gameFixture("deleted", "finished");
  h.set("archivedGames", [deleted]);
  h.run("appUnlocked = true; onlineReady = true");
  const puts = [];
  let reads = 0;
  h.context.fetch = async (_url, options) => {
    if (options.method === "GET") {
      reads += 1;
      assert.equal(options.headers["X-Firebase-ETag"], "true");
      const snapshot = { version: 1, updatedAt: reads, clearedAt: 0, archivedGames: reads === 1 ? [deleted] : [], deletedGames: reads === 1 ? [] : [{ gameId: "deleted", deletedAt: 12345 }] };
      return { ok: true, headers: { get: () => `etag-${reads}` }, json: async () => snapshot };
    }
    puts.push({ body: JSON.parse(options.body), etag: options.headers["if-match"] });
    return puts.length === 1 ? { status: 412, ok: false } : { status: 200, ok: true };
  };
  await h.run("writeOnlineSession()");
  assert.equal(reads, 2);
  assert.deepEqual(puts.map((put) => put.etag), ["etag-1", "etag-2"]);
  assert.deepEqual(puts[1].body.archivedGames, []);
  assert.equal(puts[1].body.deletedGames[0].gameId, "deleted");
  assert.equal(h.read("onlineStatus"), "saved");
});

test("Dauernde Schreibkonflikte bleiben begrenzt und werden später erneut versucht", async () => {
  const h = harness();
  h.run("appUnlocked = true; onlineReady = true");
  let puts = 0;
  h.context.fetch = async (_url, options) => options.method === "GET"
    ? { ok: true, headers: { get: () => "etag" }, json: async () => null }
    : (puts += 1, { ok: false, status: 412 });
  await h.run("writeOnlineSession()");
  assert.equal(puts, 3);
  assert.equal(h.read("onlineStatus"), "offline");
  assert.equal(h.read("onlineWriteInFlight"), false);
  assert.ok(h.timers.some((timer) => timer.delay === 10000));
});

test("Neue Remote-Partie entfernt alte Eingabesteuerung vor einem noch ausstehenden PUT", async () => {
  const h = harness();
  h.set("game", gameFixture("old"));
  const newer = gameFixture("new");
  newer.updatedAt = "2026-02-01T00:00:00Z";
  h.run("appUnlocked = true; onlineReady = true; bidWizard = {gameId: 'old'}; trickWizard = {gameId: 'old'}; editDraft = {roundIndex: 0}");
  h.elements.get("#edit-dialog").open = true;
  let finishPut;
  let reachedPut;
  const atPut = new Promise((resolve) => { reachedPut = resolve; });
  h.context.fetch = async (_url, options) => {
    if (options.method === "GET") return { ok: true, headers: { get: () => "fresh-etag" }, json: async () => ({ version: 1, updatedAt: 1, game: newer }) };
    reachedPut();
    return new Promise((resolve) => { finishPut = resolve; });
  };
  const before = h.renders();
  const writing = h.run("writeOnlineSession()");
  await atPut;
  assert.equal(h.read("game.gameId"), "new");
  assert.equal(h.read("bidWizard"), null);
  assert.equal(h.read("trickWizard"), null);
  assert.equal(h.read("editDraft"), null);
  assert.equal(h.elements.get("#edit-dialog").open, false);
  assert.ok(h.renders() > before);
  finishPut({ ok: true, status: 200 });
  await writing;
});

test("Fehlender ETag verhindert unbedingtes Schreiben und Initialisierung bleibt offline", async () => {
  const h = harness();
  h.run("appUnlocked = true");
  let puts = 0;
  h.context.fetch = async (_url, options) => {
    if (options.method === "PUT") puts += 1;
    return { ok: true, headers: { get: () => null }, json: async () => null };
  };
  await h.run("initializeOnlineSession()");
  assert.equal(puts, 0);
  assert.equal(h.read("onlineStatus"), "offline");
});
