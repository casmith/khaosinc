# Redmond Barrens

A browser turf-war strategy game in the spirit of 1996's *Chaos Overlords*, rebuilt from scratch.

- `game/`: the playable game (pure ES modules plus a dependency-free Node server for multiplayer). See `game/README.md`.
- `research/` and `extracted/` (local only, not in git): reference material from the original game, kept for private study and never distributed.
- `music/`: background music. The MP3s are not tracked in git; drop tracks here and run `node game/tools/make-playlist.mjs`.

Quick start: `cd game && node server/index.mjs`, then open http://localhost:8731.
