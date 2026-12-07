// Local save slots: any number of single-player/hotseat games, each in its own localStorage key,
// plus a small index of summaries so the Saved games list never parses full states.
//   khaos-saves      { [id]: summary }
//   khaos-save:<id>  full engine state (with saveId / createdAt on it)
// Takes the storage object as a parameter so tests can pass a stub.

export const INDEX_KEY = 'khaos-saves';
export const LEGACY_KEY = 'khaos-save';
export const slotKey = (id) => `khaos-save:${id}`;

export const newSaveId = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(12))))
  .replace(/\+/g, '-').replace(/\//g, '_');

export function summarize(game) {
  const winner = game.winner !== null && game.winner !== undefined ? game.players[game.winner] : null;
  return {
    id: game.saveId,
    scenario: game.scenario,
    timeLimit: game.timeLimit,
    difficulty: game.difficulty,
    week: game.turn,
    humans: game.players.filter((p) => p.human).map((p) => ({ name: p.name, face: p.face || null, alive: p.alive })),
    over: !!game.over,
    winner: winner ? { name: winner.name, human: !!winner.human } : null,
    createdAt: game.createdAt,
    updatedAt: Date.now(),
  };
}

// The same shape the server's Export save produces, so a local game can also be imported as a
// multiplayer game (and vice versa).
export function exportFile(game) {
  return {
    format: 'khaos-save', version: game.version ?? 1,
    name: `${game.players.find((p) => p.human)?.name || 'Local'}'s game`,
    settings: { scenario: game.scenario, timeLimit: game.timeLimit, difficulty: game.difficulty, turnTimer: 0 },
    seats: game.players.map((p) => ({ seat: p.id, type: p.human ? 'human' : 'ai', name: p.name })),
    game,
  };
}

export function createSaves(storage) {
  const readIndex = () => {
    try { const v = JSON.parse(storage.getItem(INDEX_KEY)); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
  };
  const writeIndex = (idx) => storage.setItem(INDEX_KEY, JSON.stringify(idx));

  const api = {
    // Newest first. Index entries whose slot has gone missing are dropped.
    list() {
      const idx = readIndex();
      let dirty = false;
      for (const id of Object.keys(idx)) if (storage.getItem(slotKey(id)) === null) { delete idx[id]; dirty = true; }
      if (dirty) writeIndex(idx);
      return Object.values(idx).sort((a, b) => b.updatedAt - a.updatedAt);
    },

    load(id) {
      const raw = storage.getItem(slotKey(id));
      if (raw === null) return null;
      const game = JSON.parse(raw);
      game.saveId = id;
      return game;
    },

    // Gives the game an id on its first save. Throws on a full storage (QuotaExceededError);
    // the slot is written before the index so a failure never leaves an entry without its state.
    save(game) {
      if (!game.saveId) game.saveId = newSaveId();
      if (!game.createdAt) game.createdAt = Date.now();
      storage.setItem(slotKey(game.saveId), JSON.stringify(game));
      const idx = readIndex();
      idx[game.saveId] = summarize(game);
      writeIndex(idx);
      return idx[game.saveId];
    },

    remove(id) {
      storage.removeItem(slotKey(id));
      const idx = readIndex();
      delete idx[id];
      writeIndex(idx);
    },

    // Reads an exported file into a new slot. Returns its summary.
    importFile(file) {
      if (!['khaos-save', 'blacktide-save'].includes(file?.format) || !file.game?.players?.length) throw new Error('Not a Khaos, Inc. save file');
      const game = file.game;
      delete game.saveId;
      game.createdAt = Date.now();
      return api.save(game);
    },

    // The single save from before slots existed becomes a slot of its own. A corrupt one is left
    // where it is rather than destroyed.
    migrateLegacy() {
      const raw = storage.getItem(LEGACY_KEY);
      if (raw === null) return null;
      let game;
      try { game = JSON.parse(raw); } catch { return null; }
      if (!game?.players?.length) return null;
      delete game.saveId;
      const summary = api.save(game);
      storage.removeItem(LEGACY_KEY);
      return summary;
    },
  };
  return api;
}
