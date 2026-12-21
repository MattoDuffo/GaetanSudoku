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

  /*
   * ---------- Human-style solver (difficulty grading) ----------
   * Solves the way a person does, always using the easiest technique that
   * makes progress. The hardest technique a puzzle needs is its difficulty.
   */
  const TECH = {
    SINGLES: 1,  // naked single, hidden single
    LOCKED: 2,   // pointing / claiming (locked candidates)
    PAIRS: 3,    // naked and hidden pairs
    TRIPLES: 4,  // naked and hidden triples
    FISH: 5,     // X-wing and swordfish
    BEYOND: 6,   // needs chains or trial and error
  };
  const TECH_NAMES = ['', 'Singles', 'Locked candidates', 'Pairs', 'Triples', 'X-wing / Swordfish', 'Beyond (chains or guessing)'];

  const ROWS = UNITS.filter((_, k) => k % 3 === 0);
  const COLS = UNITS.filter((_, k) => k % 3 === 1);
  const BOXES = UNITS.filter((_, k) => k % 3 === 2);

  // All k-element combinations of arr.
  function combos(arr, k, start = 0, pick = [], out = []) {
    if (pick.length === k) { out.push(pick.slice()); return out; }
    for (let i = start; i <= arr.length - (k - pick.length); i++) {
      pick.push(arr[i]);
      combos(arr, k, i + 1, pick, out);
      pick.pop();
    }
    return out;
  }

  /**
   * Solves using techniques up to `maxTech`.
   * Returns { solved, hardest } where hardest is the hardest technique used
   * (or TECH.BEYOND when the allowed techniques were not enough).
   */
  function logicSolve(grid, maxTech = TECH.FISH) {
    const g = grid.slice();
    const cand = new Array(81).fill(0);
    for (let i = 0; i < 81; i++) {
      if (g[i]) continue;
      let used = 0;
      for (const p of PEERS[i]) if (g[p]) used |= 1 << (g[p] - 1);
      cand[i] = ALL & ~used;
    }
    let left = g.filter(v => !v).length;
    let hardest = 0;
    let broken = false;

    function place(i, d) {
      g[i] = d;
      cand[i] = 0;
      left--;
      const bit = 1 << (d - 1);
      for (const p of PEERS[i]) cand[p] &= ~bit;
    }
    function eliminate(i, mask) {
      if (g[i] || !(cand[i] & mask)) return false;
      cand[i] &= ~mask;
      if (!cand[i]) broken = true;
      return true;
    }

    function singles() {
      let progress = false;
      for (const unit of UNITS) {
        for (let d = 1; d <= 9; d++) {
          const bit = 1 << (d - 1);
          let spot = -1, n = 0, present = false;
          for (const i of unit) {
            if (g[i] === d) { present = true; break; }
            if (!g[i] && (cand[i] & bit)) { spot = i; n++; }
          }
          if (!present && n === 1) { place(spot, d); progress = true; }
        }
      }
      for (let i = 0; i < 81; i++) {
        if (!g[i] && popcount(cand[i]) === 1) { place(i, bitToDigit(cand[i])); progress = true; }
      }
      return progress;
    }

    function lockedCandidates() {
      let progress = false;
      for (let d = 1; d <= 9; d++) {
        const bit = 1 << (d - 1);
        // Pointing: within a box, the letter fits only in one row/column.
        for (const box of BOXES) {
          const spots = box.filter(i => !g[i] && (cand[i] & bit));
          if (spots.length < 2) continue;
          for (const [OF, LINES] of [[ROW_OF, ROWS], [COL_OF, COLS]]) {
            if (spots.every(i => OF[i] === OF[spots[0]])) {
              for (const i of LINES[OF[spots[0]]]) {
                if (BOX_OF[i] !== BOX_OF[spots[0]] && eliminate(i, bit)) progress = true;
              }
            }
          }
        }
        // Claiming: within a row/column, the letter fits only in one box.
        for (const line of ROWS.concat(COLS)) {
          const spots = line.filter(i => !g[i] && (cand[i] & bit));
          if (spots.length < 2 || !spots.every(i => BOX_OF[i] === BOX_OF[spots[0]])) continue;
          for (const i of BOXES[BOX_OF[spots[0]]]) {
            if (!line.includes(i) && eliminate(i, bit)) progress = true;
          }
        }
      }
      return progress;
    }

    // Naked and hidden subsets of size k (pairs, triples).
    function subsets(k) {
      let progress = false;
      for (const unit of UNITS) {
        const open = unit.filter(i => !g[i]);
        if (open.length <= k) continue;
        // Naked: k cells holding only k letters between them.
        for (const set of combos(open.filter(i => popcount(cand[i]) <= k), k)) {
          let mask = 0;
          for (const i of set) mask |= cand[i];
          if (popcount(mask) !== k) continue;
          for (const i of open) if (!set.includes(i) && eliminate(i, mask)) progress = true;
        }
        // Hidden: k letters that only fit in the same k cells.
        const digits = [];
        for (let d = 1; d <= 9; d++) {
          const n = open.filter(i => cand[i] & (1 << (d - 1))).length;
          if (n >= 2 && n <= k) digits.push(d);
        }
        for (const ds of combos(digits, k)) {
          let mask = 0;
          for (const d of ds) mask |= 1 << (d - 1);
          const cells = open.filter(i => cand[i] & mask);
          if (cells.length !== k) continue;
          for (const i of cells) if (eliminate(i, ALL & ~mask)) progress = true;
        }
      }
      return progress;
    }

    // X-wing (size 2) and swordfish (size 3).
    function fish() {
      let progress = false;
      for (let d = 1; d <= 9; d++) {
        const bit = 1 << (d - 1);
        for (const [BASE, COVER_OF, COVERS] of [[ROWS, COL_OF, COLS], [COLS, ROW_OF, ROWS]]) {
          for (const size of [2, 3]) {
            const lines = [];
            for (const line of BASE) {
              const spots = line.filter(i => !g[i] && (cand[i] & bit));
              if (spots.length >= 2 && spots.length <= size) lines.push(spots);
            }
            for (const set of combos(lines, size)) {
              const covers = new Set();
              for (const spots of set) for (const i of spots) covers.add(COVER_OF[i]);
              if (covers.size !== size) continue;
              const inBase = new Set(set.flat());
              for (const c of covers) {
                for (const i of COVERS[c]) if (!inBase.has(i) && eliminate(i, bit)) progress = true;
              }
            }
          }
        }
      }
      return progress;
    }

    const steps = [
      [TECH.SINGLES, singles],
      [TECH.LOCKED, lockedCandidates],
      [TECH.PAIRS, () => subsets(2)],
      [TECH.TRIPLES, () => subsets(3)],
      [TECH.FISH, fish],
    ].filter(([t]) => t <= maxTech);

    while (left > 0 && !broken) {
      let progress = false;
      for (const [t, step] of steps) {
        if (step()) {
          if (t > hardest) hardest = t;
          progress = true;
          break; // always go back to the easiest technique
        }
      }
      if (!progress) break;
    }
    if (left > 0 || broken) return { solved: false, hardest: TECH.BEYOND, grid: g };
    return { solved: true, hardest: Math.max(hardest, TECH.SINGLES), grid: g };
  }

  function solvesWithSingles(grid) {
    return logicSolve(grid, TECH.SINGLES).solved;
  }

  function clampLevel(level) {
    level = Math.round(Number(level) || 1);
    return Math.min(MAX_LEVEL, Math.max(1, level));
  }

  function tierFor(level) {
    level = clampLevel(level);
    return TIERS.find(t => level >= t.from && level <= t.to);
  }

  /*
   * Difficulty rules by level range: the solving techniques a puzzle must
   * need (minTech..maxTech) and its clue count, which falls steadily from the
   * first to the last level of the range.
   */
  const LEVEL_RULES = [
    { from: 1, to: 10, minTech: TECH.SINGLES, maxTech: TECH.SINGLES, clues: [38, 32] }, // Beginner
    { from: 11, to: 20, minTech: TECH.SINGLES, maxTech: TECH.SINGLES, clues: [32, 28] }, // Easy
    { from: 21, to: 30, minTech: TECH.LOCKED, maxTech: TECH.LOCKED, clues: [30, 27] }, // Medium
    { from: 31, to: 40, minTech: TECH.PAIRS, maxTech: TECH.TRIPLES, clues: [28, 25] }, // Hard
    { from: 41, to: 45, minTech: TECH.FISH, maxTech: TECH.FISH, clues: [27, 25] }, // Expert
    { from: 46, to: 50, minTech: TECH.BEYOND, maxTech: TECH.BEYOND, clues: [25, 23] }, // Expert
  ];

  function levelConfig(level) {
    level = clampLevel(level);
    const rule = LEVEL_RULES.find(r => level >= r.from && level <= r.to);
    const t = rule.to > rule.from ? (level - rule.from) / (rule.to - rule.from) : 0;
    return {
      level,
      tier: tierFor(level).name,
      clues: Math.round(rule.clues[0] - t * (rule.clues[0] - rule.clues[1])),
      minTech: rule.minTech,
      maxTech: rule.maxTech,
      technique: TECH_NAMES[rule.minTech],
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
   * Builds a puzzle for the given level: exactly one solution, solvable with
   * the level's techniques, needing at least its hardest technique, and with
   * as close to the level's clue count as found in the time allowed.
   * Returns { level, tier, puzzle, solution, clues, technique }.
   */
  function generatePuzzle(level, timeLimitMs = 6000) {
    const cfg = levelConfig(level);
    const deadline = Date.now() + timeLimitMs;
    // Solvable with techniques up to maxTech implies a unique solution.
    const isOk = cfg.maxTech < TECH.BEYOND
      ? p => logicSolve(p, cfg.maxTech).solved
      : hasUniqueSolution;

    let best = null, bestPenalty = Infinity;
    do {
      const solution = generateSolution();
      const puzzle = carve(solution, cfg.clues, isOk);
      const clues = puzzle.filter(Boolean).length;
      const hardest = logicSolve(puzzle).hardest;
      let penalty = clues - cfg.clues;
      if (hardest < cfg.minTech) penalty += 100 * (cfg.minTech - hardest);
      if (penalty < bestPenalty) {
        bestPenalty = penalty;
        best = { level: cfg.level, tier: cfg.tier, puzzle, solution, clues, technique: TECH_NAMES[hardest] };
      }
      if (penalty <= 0) break;
    } while (Date.now() < deadline);
    return best;
  }

  // Bump when puzzle rules change, so puzzles made in advance are remade.
  const VERSION = 3;

  const api = {
    VERSION,
    LETTERS, MAX_LEVEL, TIERS, LEVELS_PER_TIER, PEERS, ROW_OF, COL_OF, BOX_OF,
    solve, hasUniqueSolution, solvesWithSingles, logicSolve, TECH, TECH_NAMES, generateSolution,
    levelConfig, tierFor, clampLevel, generatePuzzle, LEVEL_RULES,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.SudokuGen = api;
})(typeof window !== 'undefined' ? window : globalThis);
