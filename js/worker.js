/* Builds puzzles in the background so the game never freezes while a hard
 * puzzle is being created. */
importScripts('generator.js');

self.onmessage = event => {
  const { id, level } = event.data;
  self.postMessage({ id, puzzle: self.SudokuGen.generatePuzzle(level) });
};
