# Scorekeeper

A phone-friendly score keeper for board games, scored turn by turn (Triomino, card games, anything).

- Type the player names, then score each turn on a big number pad. After you confirm, it moves straight to the next player.
- Use the `+` key to add up a tile (`3 + 4 + 5`), and quick buttons for bonuses and penalties.
- Settings for each game: whether the highest or lowest score wins, an optional target score, and your own quick buttons. When someone reaches the target, the app shows it, and you finish the game when you're ready.
- Presets fill in those settings in one tap. You can save your own settings as a preset. The built-in Triomino preset plays to 400, with Bridge (+40), Hexagon (+50), Start (+10), Finish (+25) and Draw (−5).
- Undo, edit past turns, game history and per-player stats. Names from past games are suggested when you add players.
- Works offline and can be installed on your home screen. All data stays on the phone (localStorage).

## Run locally

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Publish

Turn on GitHub Pages: **Settings → Pages → Deploy from a branch → `main` / root**.

When you change files, bump `VERSION` in `sw.js` so installed copies pick up the update.
