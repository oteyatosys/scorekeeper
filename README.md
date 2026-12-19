# Scorekeeper

A phone-friendly score keeper for games scored turn by turn: Triomino, card games, anything. It's a small web app with no build step. You can install it on your home screen, and it works offline.

## Features

- **Players:** add them in playing order. Names from past games are suggested.
- **Choose a game:** tap *Standard* (highest wins, no target) or a preset to see its settings, then *Start game*. The settings are whether the highest or lowest score wins, an optional target score, and quick buttons for common bonuses and penalties. Changes there apply to that game only. The game you played most recently is listed first.
- **Presets:** after changing a preset's settings, *Save changes* keeps them for next time, and *Delete preset* removes it. *+ New preset* creates one, and on Standard, *Save as new preset* starts from your changes. The built-in Triomino preset plays to 400, with Bridge +40, Hexagon +50, Start +10, Finish +25 and Draw −5.
- **Scoring:** a big number pad. Use `+` and `−` to add up a score (`3 + 4 + 5`). A quick button types its value as a term, e.g. Draw, Draw, `12` gives `−5 − 5 + 12`. After you confirm, it's the next player's turn.
- **Two views:** a simple scoreboard, or a score sheet with players as columns and rounds as rows, showing running totals. In the score sheet, tap a cell to correct a score or fill in a missed turn. Switch views from the menu.
- **Rounds:** a round is one pass around the table. Tap a player and choose *Start next round with …* when a new round starts with someone else, as in Triomino after a player goes out.
- **Who comes first:** under *First* in the menu, *Fixed* always lists players in seating order from the first player. *Round starter* rotates the scoreboard and score sheet so the player who starts the current round comes first. The whole column moves, past rounds included.
- **Game settings:** during a game, open *Game settings* from the menu to rename players or change the winner, target score and quick buttons. Players can't be added, removed or reordered once the game has started.
- **Several games at once:** *Pause game* in the menu parks a game, for example to play another game with more players. Paused games are listed on the start screen under *Games in progress*, where you can resume or discard them.
- **Finishing:** *Finish game* in the menu lets you add final bonus or penalty points, then saves the game to History and shows the results. From there, *Play again* starts a new game with the same players. *Back to game* takes it out of History so you can keep playing if you finished by mistake, and *Discard* removes it from History.
- **Target score:** when someone reaches it, a banner offers to finish the game. You decide when.
- **History:** saved games with per-player stats, and the score sheet for each game.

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
