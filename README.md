# Scorekeeper

A phone-friendly score keeper for games scored turn by turn: Triomino, card games, anything. It's a small web app with no build step. You can install it on your home screen, and it works offline.

## Features

- **Players:** add them in playing order. Names from past games are suggested.
- **Settings:** set whether the highest or lowest score wins, add an optional target score, and make quick buttons for common bonuses and penalties.
- **Presets:** fill the settings in one tap. You can save your own settings as a preset. The built-in Triomino preset plays to 400, with Bridge +40, Hexagon +50, Start +10, Finish +25 and Draw −5.
- **Scoring:** a big number pad. Use `+` and `−` to add up a score (`3 + 4 + 5`). A quick button types its value as a term, e.g. Draw, Draw, `12` gives `−5 − 5 + 12`. After you confirm, it's the next player's turn.
- **Two views:** a simple scoreboard, or a score sheet with players as columns and rounds as rows, showing running totals. In the score sheet, tap a cell to correct a score or fill in a missed turn.
- **Rounds:** a round is one pass around the table. Tap a player and choose *Start next round with …* when a new round starts with someone else, as in Triomino after a player goes out.
- **Target score:** when someone reaches it, a banner offers to finish the game. You decide when.
- **History:** finished games with per-player stats, and the score sheet for each game.

All data stays on the phone, in the browser's localStorage.

## Run locally

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Publish

The app is served by GitHub Pages: **Settings → Pages → Deploy from a branch → `main` / root**.

When you change files, bump `VERSION` in `sw.js`. Installed copies then download the new version in the background and reload into it.

## Files

| File | What it does |
|---|---|
| `index.html` | All screens: start, game, results, history, score table |
| `app.js` | App logic and rendering, in plain JavaScript |
| `style.css` | Styles, with light and dark theme colours as CSS variables at the top |
| `sw.js` | Service worker for offline use and updates |
| `manifest.webmanifest`, `icons/` | Home-screen app name and icons |
