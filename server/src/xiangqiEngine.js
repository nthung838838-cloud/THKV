import {
  RED,
  createInitialBoard,
  getBoardSignature,
  generateAllLegalMoves,
  generateLegalMoves,
  isInCheck,
  cloneBoard
} from "../../shared/xiangqiRules.js";

export { generateAllLegalMoves };

export function createInitialGameState(roomId, players) {
  const board = createInitialBoard();
  const initialSig = getBoardSignature(board, RED);
  return {
    roomId,
    board,
    players,
    currentTurn: RED,
    selectedSquare: null,
    moveHistory: [],
    positionHistory: { [initialSig]: 1 },
    status: "playing",
    winner: null,
    winnerText: null,
    finishReason: null
  };
}

export function validateMove(state, playerColor, from, to) {
  if (state.status !== "playing") {
    return invalid("MATCH_ALREADY_FINISHED", "Tran da ket thuc");
  }
  if (state.currentTurn !== playerColor) {
    return invalid("NOT_YOUR_TURN", "Chua den luot cua ban");
  }

  const piece = state.board[from];
  if (!piece) return invalid("PIECE_NOT_FOUND", "Khong co quan o o bat dau");
  if (piece.color !== playerColor) return invalid("NOT_YOUR_PIECE", "Ban khong duoc di quan nay");

  const legalMoves = generateLegalMoves(state.board, playerColor, from);
  const match = legalMoves.find((move) => move.to === to);
  if (!match) return invalid("ILLEGAL_MOVE", "Nuoc di khong hop le");

  return {
    isValid: true
  };
}

export function applyMove(state, from, to) {
  const board = cloneBoard(state.board);
  const movingPiece = board[from];
  const capturedPiece = board[to];
  delete board[from];
  board[to] = movingPiece;

  const nextTurn = oppositeColor(state.currentTurn);
  const nextState = {
    ...state,
    board,
    currentTurn: nextTurn,
    moveHistory: [
      ...state.moveHistory,
      {
        from,
        to,
        color: state.currentTurn,
        capture: capturedPiece ? `${capturedPiece.color}:${capturedPiece.type}` : null
      }
    ]
  };

  const nextMoves = generateAllLegalMoves(board, nextTurn);
  const nextInCheck = isInCheck(board, nextTurn);

  if (nextMoves.length === 0) {
    nextState.status = "finished";
    nextState.winner = state.currentTurn;
    nextState.finishReason = nextInCheck ? "checkmate" : "stalemate";
    nextState.winnerText = nextInCheck ? `${state.currentTurn} wins by checkmate` : `${state.currentTurn} wins by stalemate`;
  } else {
    const sig = getBoardSignature(board, nextTurn);
    const history = { ...state.positionHistory };
    history[sig] = (history[sig] || 0) + 1;
    nextState.positionHistory = history;

    if (history[sig] >= 3) {
      nextState.status = "finished";
      nextState.winner = null;
      nextState.finishReason = "repetition";
      nextState.winnerText = "Hoa do lap lai 3 lan (3rd fold repetition)";
    }
  }

  return nextState;
}

export function toClientGameState(state) {
  return {
    roomId: state.roomId,
    board: state.board,
    currentTurn: state.currentTurn,
    moveHistory: state.moveHistory,
    status: state.status,
    winner: state.winner,
    winnerText: state.winnerText,
    finishReason: state.finishReason,
    inCheck: state.status === "playing" ? isInCheck(state.board, state.currentTurn) : false
  };
}

function oppositeColor(color) {
  return color === "red" ? "black" : "red";
}

function invalid(code, message) {
  return {
    isValid: false,
    code,
    message
  };
}
