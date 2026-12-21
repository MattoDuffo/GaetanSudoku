# GaetanSudoku – Letter Sudoku

A Sudoku web game like the ones on the App Store, but it uses the **9 letters A–I** instead of the numbers 1–9.

## Play

Open `index.html` in any modern browser. Nothing to install or build.

## Features

- **50 levels: 10 for each of 5 difficulties**: Beginner (1–10), Easy (11–20), Medium (21–30), Hard (31–40), Expert (41–50).
- **Puzzles get harder as you go.** Each puzzle is graded by the hardest solving technique a person needs, and has exactly one solution:

  | Levels | Difficulty | Technique needed | Clues |
  | --- | --- | --- | --- |
  | 1–10 | Beginner | Singles | 38 → 32 |
  | 11–20 | Easy | Singles | 32 → 28 |
  | 21–30 | Medium | Locked candidates | 30 → 27 |
  | 31–40 | Hard | Pairs and triples | 28 → 25 |
  | 41–45 | Expert | X-wing / Swordfish | 27 → 25 |
  | 46–50 | Expert | Chains or trial and error | 25 → 23 |

  A new puzzle is generated each time. Hard puzzles are built in a background worker, and the next level's puzzle is prepared while you play.
- **You start at level 1** and finishing a level moves you to the next one.
- **Pick your own level**: on first launch you can start at any difficulty, and the **Levels** screen lets you jump to any level at any time.
- App-Store-style play: notes (pencil marks), undo, erase, hints, 3-mistake limit, timer with pause, and highlighting of the row, column, box and matching letters.
- Progress (current game, completed levels, best times) is saved in the browser.

### Keyboard

| Key | Action |
| --- | --- |
| `A`–`I` (or `1`–`9`) | Enter letter |
| Arrow keys | Move selection |
| Backspace / Delete | Erase |
| `N` | Toggle notes |
| Space | Pause / resume |
| Ctrl+Z | Undo |

## Code

- `js/generator.js` – puzzle generator, solvers (including a human-style grader) and level settings (also runs in Node for testing).
- `js/worker.js` – builds puzzles in the background.
- `js/game.js` – game screen, controls and saved progress.
- `css/style.css` – styles (light and dark mode).

## Hosting on GitHub Pages

The game is a plain static site, so GitHub Pages can serve it directly:

1. Open the repository's **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
3. Pick the branch that holds the game (e.g. `main`) and the **/ (root)** folder, then **Save**.

After a minute or two the game is live at `https://<owner>.github.io/<repo>/`.
Note: Pages for a private repository needs a paid GitHub plan, and the published site itself is public.

## Install on an Android phone

The game can be installed as an app (a "web app" or PWA) from the GitHub Pages address, in **Google Chrome**:

1. Open **https://mattoduffo.github.io/GaetanSudoku/** in Chrome (the full address, including `/GaetanSudoku/`).
2. Wait for the game to load, then tap the **⋮** menu at the top right.
3. Tap **Install app** (in French: **Installer l'application**). If you only see **Add to Home screen** (**Ajouter à l'écran d'accueil**), tap it and then choose **Install** (**Installer**).
4. Confirm. The Letter Sudoku icon appears on the home screen and in the app drawer, and it opens full screen like a regular app, even offline.

Install it from the GitHub Pages address, not from a claude.ai link: claude.ai shows the game inside its own page, so Android cannot install it from there.
