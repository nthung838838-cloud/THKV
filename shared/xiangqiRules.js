export const FILES = ["a", "b", "c", "d", "e", "f", "g", "h", "i"];
export const RED = "red";
export const BLACK = "black";

export function getBoardSignature(board, currentTurn) {
  const pieces = Object.keys(board)
    .sort()
    .map((sq) => `${sq}:${board[sq].color}:${board[sq].type}`)
    .join("|");
  return `${pieces}#${currentTurn}`;
}

export function createInitialBoard() {
  const board = {};
  place(board, "a0", RED, "chariot");
  place(board, "b0", RED, "horse");
  place(board, "c0", RED, "elephant");
  place(board, "d0", RED, "advisor");
  place(board, "e0", RED, "general");
  place(board, "f0", RED, "advisor");
  place(board, "g0", RED, "elephant");
  place(board, "h0", RED, "horse");
  place(board, "i0", RED, "chariot");
  place(board, "b2", RED, "cannon");
  place(board, "h2", RED, "cannon");
  ["a3", "c3", "e3", "g3", "i3"].forEach((sq) => place(board, sq, RED, "soldier"));

  place(board, "a9", BLACK, "chariot");
  place(board, "b9", BLACK, "horse");
  place(board, "c9", BLACK, "elephant");
  place(board, "d9", BLACK, "advisor");
  place(board, "e9", BLACK, "general");
  place(board, "f9", BLACK, "advisor");
  place(board, "g9", BLACK, "elephant");
  place(board, "h9", BLACK, "horse");
  place(board, "i9", BLACK, "chariot");
  place(board, "b7", BLACK, "cannon");
  place(board, "h7", BLACK, "cannon");
  ["a6", "c6", "e6", "g6", "i6"].forEach((sq) => place(board, sq, BLACK, "soldier"));
  return board;
}

export function generateAllLegalMoves(board, color) {
  return Object.keys(board)
    .filter((square) => board[square].color === color)
    .flatMap((square) => generateLegalMoves(board, color, square));
}

export function generateLegalMoves(board, color, fromSquare) {
  const piece = board[fromSquare];
  if (!piece || piece.color !== color) return [];
  const pseudoMoves = generatePseudoMoves(board, fromSquare, piece);
  return pseudoMoves.filter((move) => {
    const nextBoard = simulateMove(board, move.from, move.to);
    return !isInCheck(nextBoard, color) && !areGeneralsFacing(nextBoard);
  });
}

export function isInCheck(board, color) {
  const generalSquare = findGeneral(board, color);
  if (!generalSquare) return true;
  const enemyColor = oppositeColor(color);
  const enemyMoves = Object.keys(board)
    .filter((square) => board[square].color === enemyColor)
    .flatMap((square) => generatePseudoMoves(board, square, board[square]));
  return enemyMoves.some((move) => move.to === generalSquare) || areGeneralsFacing(board);
}

export function areGeneralsFacing(board) {
  const redGeneral = findGeneral(board, RED);
  const blackGeneral = findGeneral(board, BLACK);
  if (!redGeneral || !blackGeneral) return false;
  const red = parseSquare(redGeneral);
  const black = parseSquare(blackGeneral);
  if (red.file !== black.file) return false;
  for (let rank = Math.min(red.rank, black.rank) + 1; rank < Math.max(red.rank, black.rank); rank += 1) {
    const square = toSquare(red.file, rank);
    if (board[square]) return false;
  }
  return true;
}

export function cloneBoard(board) {
  const nextBoard = {};
  Object.keys(board).forEach((square) => {
    nextBoard[square] = { ...board[square] };
  });
  return nextBoard;
}

export function simulateMove(board, from, to) {
  const nextBoard = cloneBoard(board);
  nextBoard[to] = nextBoard[from];
  delete nextBoard[from];
  return nextBoard;
}

function generatePseudoMoves(board, fromSquare, piece) {
  switch (piece.type) {
    case "general":
      return generalMoves(board, fromSquare, piece.color);
    case "advisor":
      return advisorMoves(board, fromSquare, piece.color);
    case "elephant":
      return elephantMoves(board, fromSquare, piece.color);
    case "horse":
      return horseMoves(board, fromSquare, piece.color);
    case "chariot":
      return lineMoves(board, fromSquare, piece.color, [[1, 0], [-1, 0], [0, 1], [0, -1]]);
    case "cannon":
      return cannonMoves(board, fromSquare, piece.color);
    case "soldier":
      return soldierMoves(board, fromSquare, piece.color);
    default:
      return [];
  }
}

function generalMoves(board, fromSquare, color) {
  const { file, rank } = parseSquare(fromSquare);
  return [[1, 0], [-1, 0], [0, 1], [0, -1]]
    .map(([dx, dy]) => toSquare(file + dx, rank + dy))
    .filter(Boolean)
    .filter((target) => inPalace(target, color))
    .filter((target) => canOccupy(board, target, color))
    .map((to) => ({ from: fromSquare, to }));
}

function advisorMoves(board, fromSquare, color) {
  const { file, rank } = parseSquare(fromSquare);
  return [[1, 1], [1, -1], [-1, 1], [-1, -1]]
    .map(([dx, dy]) => toSquare(file + dx, rank + dy))
    .filter(Boolean)
    .filter((target) => inPalace(target, color))
    .filter((target) => canOccupy(board, target, color))
    .map((to) => ({ from: fromSquare, to }));
}

function elephantMoves(board, fromSquare, color) {
  const { file, rank } = parseSquare(fromSquare);
  return [[2, 2], [2, -2], [-2, 2], [-2, -2]]
    .map(([dx, dy]) => ({
      to: toSquare(file + dx, rank + dy),
      eye: toSquare(file + dx / 2, rank + dy / 2)
    }))
    .filter(({ to, eye }) => Boolean(to && eye))
    .filter(({ to, eye }) => !board[eye] && staysOnOwnSide(to, color))
    .filter(({ to }) => canOccupy(board, to, color))
    .map(({ to }) => ({ from: fromSquare, to }));
}

function horseMoves(board, fromSquare, color) {
  const { file, rank } = parseSquare(fromSquare);
  const patterns = [
    { leg: [1, 0], to: [2, 1] },
    { leg: [1, 0], to: [2, -1] },
    { leg: [-1, 0], to: [-2, 1] },
    { leg: [-1, 0], to: [-2, -1] },
    { leg: [0, 1], to: [1, 2] },
    { leg: [0, 1], to: [-1, 2] },
    { leg: [0, -1], to: [1, -2] },
    { leg: [0, -1], to: [-1, -2] }
  ];
  return patterns
    .map(({ leg, to }) => ({
      leg: toSquare(file + leg[0], rank + leg[1]),
      to: toSquare(file + to[0], rank + to[1])
    }))
    .filter(({ leg, to }) => Boolean(leg && to))
    .filter(({ leg }) => !board[leg])
    .filter(({ to }) => canOccupy(board, to, color))
    .map(({ to }) => ({ from: fromSquare, to }));
}

function lineMoves(board, fromSquare, color, directions) {
  const results = [];
  const origin = parseSquare(fromSquare);
  directions.forEach(([dx, dy]) => {
    let step = 1;
    while (true) {
      const to = toSquare(origin.file + dx * step, origin.rank + dy * step);
      if (!to) break;
      if (!board[to]) {
        results.push({ from: fromSquare, to });
        step += 1;
        continue;
      }
      if (board[to].color !== color) results.push({ from: fromSquare, to });
      break;
    }
  });
  return results;
}

function cannonMoves(board, fromSquare, color) {
  const results = [];
  const origin = parseSquare(fromSquare);
  [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
    let step = 1;
    let jumped = false;
    while (true) {
      const to = toSquare(origin.file + dx * step, origin.rank + dy * step);
      if (!to) break;
      const target = board[to];
      if (!jumped) {
        if (!target) {
          results.push({ from: fromSquare, to });
        } else {
          jumped = true;
        }
      } else if (target) {
        if (target.color !== color) results.push({ from: fromSquare, to });
        break;
      }
      step += 1;
    }
  });
  return results;
}

function soldierMoves(board, fromSquare, color) {
  const { file, rank } = parseSquare(fromSquare);
  const deltas = [[0, color === RED ? 1 : -1]];
  if (hasCrossedRiver(rank, color)) deltas.push([1, 0], [-1, 0]);
  return deltas
    .map(([dx, dy]) => toSquare(file + dx, rank + dy))
    .filter(Boolean)
    .filter((to) => canOccupy(board, to, color))
    .map((to) => ({ from: fromSquare, to }));
}

function findGeneral(board, color) {
  return Object.keys(board).find(
    (square) => board[square].color === color && board[square].type === "general"
  );
}

function canOccupy(board, square, color) {
  return !board[square] || board[square].color !== color;
}

function inPalace(square, color) {
  const { file, rank } = parseSquare(square);
  return file >= 3 && file <= 5 && (color === RED ? rank >= 0 && rank <= 2 : rank >= 7 && rank <= 9);
}

function staysOnOwnSide(square, color) {
  const { rank } = parseSquare(square);
  return color === RED ? rank <= 4 : rank >= 5;
}

function hasCrossedRiver(rank, color) {
  return color === RED ? rank >= 5 : rank <= 4;
}

function parseSquare(square) {
  return {
    file: FILES.indexOf(square[0]),
    rank: Number(square.slice(1))
  };
}

function toSquare(file, rank) {
  if (file < 0 || file > 8 || rank < 0 || rank > 9) return null;
  return `${FILES[file]}${rank}`;
}

function oppositeColor(color) {
  return color === RED ? BLACK : RED;
}

function place(board, square, color, type) {
  board[square] = { color, type };
}
