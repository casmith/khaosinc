// Server copies of saved games, for signed-in players. The browser keeps playing from its own
// slots; this keeps the account's copy current and brings in games played on other browsers.
//   api(method, path, body) -> Promise of JSON, throwing errors with .status and .data (net.js api)
// Only saves tagged with the signed-in account's id are synced. Saves made while signed out (or
// before server saves existed) are moved only when the player says so (moveLocal).

const PENDING = 'khaos-saves-pending';   // { [id]: accountId } deletes the server hasn't heard about

export function createSync(saves, api, storage) {
  const readPending = () => { try { return JSON.parse(storage.getItem(PENDING)) || {}; } catch { return {}; } };
  const writePending = (p) => (Object.keys(p).length ? storage.setItem(PENDING, JSON.stringify(p)) : storage.removeItem(PENDING));

  // Upload one save. Returns 'ok' | 'conflict' | 'deleted' | 'limit' | 'failed' | 'missing'.
  // 'deleted' (removed on another browser) leaves the local copy for the caller to decide about.
  async function push(id, acct) {
    let game;
    try { game = saves.load(id); } catch { return 'missing'; }
    if (!game) return 'missing';
    const entry = saves.entry(id) || {};
    try {
      await api('PUT', `saves/${encodeURIComponent(id)}`, { summary: { ...entry, id }, state: game, turn: game.turn });
      saves.setFlags(id, { acct, synced: true, remote: false, localOnly: false });
      return 'ok';
    } catch (e) {
      if (e.status === 409 && e.data?.deleted) return 'deleted';
      // Played further on another browser: the server copy wins, fetched when the game is opened.
      if (e.status === 409 && e.data?.summary) { saves.setRemote({ ...e.data.summary, turn: e.data.turn }, acct); return 'conflict'; }
      if (e.status === 403 && e.data?.limit) return 'limit';
      saves.setFlags(id, { synced: false });
      return 'failed';
    }
  }

  async function flushPending(acct) {
    const p = readPending();
    for (const [id, owner] of Object.entries(p)) {
      if (owner !== acct) continue;
      try { await api('DELETE', `saves/${encodeURIComponent(id)}`); delete p[id]; } catch (e) { if (e.status === 400) delete p[id]; }
    }
    writePending(p);
  }

  // In a background sync, a save deleted elsewhere goes here too.
  const pushOrDrop = async (id, acct) => { const r = await push(id, acct); if (r === 'deleted') saves.remove(id); return r; };

  return {
    push,

    // Bring this browser and the account's copies in line. Returns counts for a status line.
    async pull(acct) {
      await flushPending(acct);
      const { saves: remote, deleted } = await api('GET', 'saves');
      const local = Object.fromEntries(saves.list().map((e) => [e.id, e]));
      const out = { added: 0, updated: 0, removed: 0, uploaded: 0, failed: 0 };
      for (const d of deleted) {
        if (local[d.id]?.acct === acct) { saves.remove(d.id); delete local[d.id]; out.removed++; }
      }
      const onServer = new Set();
      for (const r of remote) {
        onServer.add(r.id);
        const l = local[r.id];
        if (!l) { saves.setRemote(r, acct); out.added++; continue; }
        if (l.localOnly || (l.acct && l.acct !== acct)) continue;
        if (r.turn > l.week) { saves.setRemote(r, acct); out.updated++; }
        else if (!l.remote && (r.turn < l.week || !l.synced)) { (await pushOrDrop(r.id, acct)) === 'ok' ? out.uploaded++ : out.failed++; }
        else if (!l.acct) saves.setFlags(r.id, { acct });
      }
      // The account's saves the server doesn't have (an upload failed, or the copy was lost).
      for (const l of Object.values(local)) {
        if (l.acct === acct && !l.remote && !l.localOnly && !onServer.has(l.id)) {
          const r = await pushOrDrop(l.id, acct);
          if (r === 'ok') out.uploaded++; else if (r === 'deleted') out.removed++; else out.failed++;
        }
      }
      return out;
    },

    // Fetch the server's newest state for a save marked remote.
    async download(id, acct) {
      const r = await api('GET', `saves/${encodeURIComponent(id)}`);
      return saves.storeDownloaded({ ...r.state, saveId: id }, acct);
    },

    // Saves on this browser that aren't in any account and that the player hasn't kept local.
    pendingMoves() { return saves.list().filter((e) => !e.acct && !e.localOnly && !e.remote); },

    // Move saves into the account, newest first, one request each. Stops at the account limit.
    async moveLocal(ids, acct, onProgress = () => {}) {
      const want = new Set(ids);
      const list = saves.list().filter((e) => want.has(e.id)).sort((a, b) => b.updatedAt - a.updatedAt);
      const out = { moved: 0, conflicts: 0, deleted: 0, failed: 0, overLimit: 0 };
      for (let i = 0; i < list.length; i++) {
        onProgress(i + 1, list.length);
        const r = await pushOrDrop(list[i].id, acct);
        if (r === 'ok') out.moved++;
        else if (r === 'conflict') out.conflicts++;
        else if (r === 'deleted') out.deleted++;
        else if (r === 'limit') { out.overLimit = list.length - i; break; }
        else out.failed++;
      }
      return out;
    },

    keepLocal(ids) { for (const id of ids) saves.setFlags(id, { localOnly: true }); },

    // "Move to account" on one card.
    async moveOne(id, acct) {
      saves.setFlags(id, { localOnly: false });
      return push(id, acct);
    },

    // "Keep on this browser only": the account's copy goes (other browsers lose it), this one stays.
    async unlink(id) {
      await api('DELETE', `saves/${encodeURIComponent(id)}`);
      saves.setFlags(id, { acct: null, synced: false, localOnly: true });
    },

    // Delete everywhere. If this browser isn't signed in to the save's account, or the server
    // can't be reached, the delete waits in a queue until that account signs in here again.
    async remove(id, acct) {
      const e = saves.entry(id);
      saves.remove(id);
      if (!e?.acct) return;
      const queue = () => { const p = readPending(); p[id] = e.acct; writePending(p); };
      if (e.acct !== acct) return queue();
      try { await api('DELETE', `saves/${encodeURIComponent(id)}`); } catch { queue(); }
    },
  };
}
