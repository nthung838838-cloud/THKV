import { applyMove, createInitialGameState, toClientGameState } from "./xiangqiEngine.js";

export function buildReplayFrames(match) {
  const initialState = createInitialGameState(match.roomId, [
    { userId: match.redUserId || "red_player", username: "red_player", color: "red" },
    { userId: match.blackUserId || "black_player", username: "black_player", color: "black" }
  ]);

  const frames = [
    {
      ply: 0,
      move: null,
      state: toClientGameState(initialState)
    }
  ];

  let currentState = initialState;
  for (let index = 0; index < (match.moveHistory || []).length; index += 1) {
    const move = match.moveHistory[index];
    currentState = applyMove(currentState, move.from, move.to);
    frames.push({
      ply: index + 1,
      move,
      state: toClientGameState(currentState)
    });
  }

  return frames;
}
