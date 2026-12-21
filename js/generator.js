/*
 * Letter Sudoku – puzzle generator and difficulty levels.
 *
 * Internally a grid is an array of 81 numbers: 0 = empty, 1..9 = the 9 symbols.
 * The UI maps 1..9 to the letters in LETTERS.
 *
 * Works in the browser (window.SudokuGen) and in Node (module.exports) so it
 * can be tested from the command line.
 */
(function (global) {
  'use strict';

  const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];
  const LEVELS_PER_TIER = 10;
  const TIER_NAMES = ['Beginner', 'Easy', 'Medium', 'Hard', 'Expert'];
  const TIERS = TIER_NAMES.map((name, k) => ({
    name,
    from: k * LEVELS_PER_TIER + 1,
    to: (k + 1) * LEVELS_PER_TIER,
  }));
  const MAX_LEVEL = TIERS.length * LEVELS_PER_TIER;

  const ALL = 0x1ff;
  const ROW_OF = new Array(81);
  const COL_OF = new Array(81);
  const BOX_OF = new Array(81);
  for (let i = 0; i < 81; i++) {
    ROW_OF[i] = (i / 9) | 0;
    COL_OF[i] = i % 9;
    BOX_OF[i] = ((ROW_OF[i] / 3) | 0) * 3 + ((COL_OF[i] / 3) | 0);
  }

  // 27 units (9 rows, 9 columns, 9 boxes), each a list of 9 cell indexes.
  const UNITS = [];
  for (let u = 0; u < 9; u++) {
    const row = [], col = [], box = [];
    for (let k = 0; k < 9; k++) {
      row.push(u * 9 + k);
      col.push(k * 9 + u);
      box.push((((u / 3) | 0) * 3 + ((k / 3) | 0)) * 9 + (u % 3) * 3 + (k % 3));
    }
    UNITS.push(row, col, box);
  }

  // PEERS[i] = the 20 other cells that share a row, column or box with i.
  const PEERS = [];
  for (let i = 0; i < 81; i++) {
    const set = new Set();
    for (let j = 0; j < 81; j++) {
      if (j !== i && (ROW_OF[j] === ROW_OF[i] || COL_OF[j] === COL_OF[i] || BOX_OF[j] === BOX_OF[i])) {
        set.add(j);
      }
    }
    PEERS.push([...set]);
  }

  function popcount(m) {
    let c = 0;
    while (m) { m &= m - 1; c++; }
    return c;
  }

  function bitToDigit(bit) {
    return 32 - Math.clz32(bit); // 1 -> 1, 2 -> 2, 4 -> 3 ...
  }

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  /**
   * Backtracking solver using bitmasks and "fewest candidates first".
   * Returns { count, solution } where count stops at `limit`.
   */
  function solve(grid, limit = 2, randomize = false) {
    const g = grid.slice();
    const rows = new Array(9).fill(0);
    const cols = new Array(9).fill(0);
    const boxes = new Array(9).fill(0);
    for (let i = 0; i < 81; i++) {
      if (!g[i]) continue;
      const bit = 1 << (g[i] - 1);
      if ((rows[ROW_OF[i]] | cols[COL_OF[i]] | boxes[BOX_OF[i]]) & bit) return { count: 0, solution: null };
      rows[ROW_OF[i]] |= bit;
      cols[COL_OF[i]] |= bit;
      boxes[BOX_OF[i]] |= bit;
    }

    let count = 0;
    let solution = null;

    function search() {
      let best = -1, bestMask = 0, bestCount = 10;
      for (let i = 0; i < 81; i++) {
        if (g[i]) continue;
        const m = ALL & ~(rows[ROW_OF[i]] | cols[COL_OF[i]] | boxes[BOX_OF[i]]);
        const c = popcount(m);
        if (c < bestCount) {
          best = i; bestMask = m; bestCount = c;
          if (c <= 1) break;
        }
      }
      if (best === -1) {
        count++;
        if (!solution) solution = g.slice();
        return count >= limit;
      }
      if (bestCount === 0) return false;

      const bits = [];
      for (let m = bestMask; m; m &= m - 1) bits.push(m & -m);
      if (randomize) shuffle(bits);

      const r = ROW_OF[best], c = COL_OF[best], b = BOX_OF[best];
      for (const bit of bits) {
        g[best] = bitToDigit(bit);
        rows[r] |= bit; cols[c] |= bit; boxes[b] |= bit;
        if (search()) return true;
        rows[r] &= ~bit; cols[c] &= ~bit; boxes[b] &= ~bit;
      }
      g[best] = 0;
      return false;
    }

    search();
    return { count, solution };
  }

  function hasUniqueSolution(grid) {
    return solve(grid, 2).count === 1;
  }

  function generateSolution() {
    return solve(new Array(81).fill(0), 1, true).solution;
  }

  /**
   * Tries to solve using only the two simplest techniques a person uses:
   *  - naked single: a cell with only one possible letter
   *  - hidden single: a letter that fits in only one cell of a row/column/box
   * Returns true if the puzzle is fully solved that way.
   */
  function solvesWithSingles(grid) {
    const g = grid.slice();
    const cand = new Array(81).fill(0);
    for (let i = 0; i < 81; i++) {
      if (g[i]) continue;
      let used = 0;
      for (const p of PEERS[i]) if (g[p]) used |= 1 << (g[p] - 1);
      cand[i] = ALL & ~used;
    }

    function place(i, d) {
      g[i] = d;
      cand[i] = 0;
      const bit = 1 << (d - 1);
      for (const p of PEERS[i]) cand[p] &= ~bit;
    }

    let progress = true;
    while (progress) {
      progress = false;
      for (let i = 0; i < 81; i++) {
        if (g[i]) continue;
        if (cand[i] === 0) return false; // contradiction
        if (popcount(cand[i]) === 1) {
          place(i, bitToDigit(cand[i]));
          progress = true;
        }
      }
      for (const unit of UNITS) {
        for (let d = 1; d <= 9; d++) {
          const bit = 1 << (d - 1);
          let spot = -1, n = 0, present = false;
          for (const i of unit) {
            if (g[i] === d) { present = true; break; }
            if (!g[i] && (cand[i] & bit)) { spot = i; n++; }
          }
          if (!present && n === 1) {
            place(spot, d);
            progress = true;
          }
        }
      }
    }
    return g.every(Boolean);
  }

  function clampLevel(level) {
    level = Math.round(Number(level) || 1);
    return Math.min(MAX_LEVEL, Math.max(1, level));
  }

  function tierFor(level) {
    level = clampLevel(level);
    return TIERS.find(t => level >= t.from && level <= t.to);
  }

  /**
   * Difficulty settings for a level. Clues go down steadily from 45 (level 1)
   * to 24 (the last level). Beginner, Easy and Medium puzzles are guaranteed to
   * be solvable with simple singles; Expert puzzles are guaranteed to need more.
   */
  function levelConfig(level) {
    level = clampLevel(level);
    const t = (level - 1) / (MAX_LEVEL - 1);
    return {
      level,
      tier: tierFor(level).name,
      clues: Math.round(45 - t * (45 - 24)),
      singlesOnly: level <= TIERS[2].to,
      needsAdvanced: level >= TIERS[4].from,
    };
  }

  // Remove clues from a full solution until `target` clues remain, keeping
  // the puzzle valid according to `isOk`.
  function carve(solution, target, isOk) {
    const puzzle = solution.slice();
    let clues = 81;
    for (const i of shuffle([...Array(81).keys()])) {
      if (clues <= target) break;
      const keep = puzzle[i];
      puzzle[i] = 0;
      if (isOk(puzzle)) clues--;
      else puzzle[i] = keep;
    }
    return puzzle;
  }

  /**
   * Builds a puzzle for the given level.
   * Returns { level, tier, puzzle, solution, clues }.
   */
  function generatePuzzle(level, timeLimitMs = 3000) {
    const cfg = levelConfig(level);
    const deadline = Date.now() + timeLimitMs;
    const isOk = cfg.singlesOnly ? solvesWithSingles : hasUniqueSolution;

    let best = null, bestPenalty = Infinity;
    do {
      const solution = generateSolution();
      const puzzle = carve(solution, cfg.clues, isOk);
      const clues = puzzle.filter(Boolean).length;
      let penalty = clues - cfg.clues;
      if (cfg.needsAdvanced && solvesWithSingles(puzzle)) penalty += 100;
      if (penalty < bestPenalty) {
        bestPenalty = penalty;
        best = { level: cfg.level, tier: cfg.tier, puzzle, solution, clues };
      }
      if (penalty <= 0) break;
    } while (Date.now() < deadline);
    return best;
  }

  const api = {
    LETTERS, MAX_LEVEL, TIERS, LEVELS_PER_TIER, PEERS, ROW_OF, COL_OF, BOX_OF,
    solve, hasUniqueSolution, solvesWithSingles, generateSolution,
    levelConfig, tierFor, clampLevel, generatePuzzle,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.SudokuGen = api;
})(typeof window !== 'undefined' ? window : globalThis);
