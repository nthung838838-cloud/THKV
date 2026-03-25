import crypto from "node:crypto";
import { Server } from "socket.io";
import { resolveUserByToken } from "./auth.js";
import {
  applyMove,
  createInitialGameState,
  generateAllLegalMoves,
  toClientGameState,
  validateMove
} from "./xiangqiEngine.js";

const botTimeouts = new Map();
const disconnectTimeouts = new Map();
const FORFEIT_MS = 15000;
const BOT_SEARCH_DEPTH = 2;
const BOT_MOVE_WINDOW = 10;
const realtimeRateState = new Map();

export function createRealtimeServer(httpServer, config, storage) {
  const io = new Server(httpServer, {
    cors: {
      origin: config.clientOrigin,
      credentials: true
    }
  });

  storage.onRealtimeEvent((event) => {
    handleDistributedRealtimeEvent(io, event);
  });

  io.use(async (socket, next) => {
    const token =
      socket.handshake.auth?.token ||
      socket.handshake.headers?.authorization?.replace("Bearer ", "");
    const user = await resolveUserByToken(storage, config, token);
    if (!user) {
      next(new Error("UNAUTHORIZED"));
      return;
    }
    socket.user = user;
    next();
  });

  io.on("connection", async (socket) => {
    socket.join(getUserRoom(socket.user.userId));

    socket.emit("CONNECTED", {
      user: {
        userId: socket.user.userId,
        username: socket.user.username
      }
    });

    const existingRoom = await getPlayableRoom(storage, socket.user.userId);
    if (existingRoom) {
      socket.join(existingRoom.roomId);
      clearDisconnectTimeout(existingRoom.roomId);
      emitReconnectState(socket, existingRoom);
      const opponent = existingRoom.players.find((player) => player.userId !== socket.user.userId && !player.isBot);
      if (opponent) {
        await emitUserEvent(storage, io, opponent.userId, "OPPONENT_RECONNECTED", {
          userId: socket.user.userId,
          username: socket.user.username
        });
      }
    }

    socket.on("FIND_MATCH", async (payload = {}) => {
      if (!allowSocketAction(socket.user.userId, "find-match", 2000, 3)) return;
      await handleFindMatch(io, socket, storage, config, payload);
    });

    socket.on("PLAY_WITH_BOT", async (payload = {}) => {
      if (!allowSocketAction(socket.user.userId, "play-bot", 2000, 3)) return;
      const room = await getPlayableRoom(storage, socket.user.userId);
      if (room) {
        socket.join(room.roomId);
        emitReconnectState(socket, room);
        return;
      }
      const request = normalizeMatchmakingRequest(socket.user, config, payload);
      await createBotMatch(io, socket, storage, request.mode, "manual_bot");
    });

    socket.on("WATCH_MATCH", async ({ roomId } = {}) => {
      const room = roomId ? await storage.getRoom(roomId) : null;
      if (!room || room.state.status !== "playing") {
        socket.emit("INVALID_WATCH", {
          code: "ROOM_NOT_FOUND",
          message: "Khong tim thay tran dang dien ra"
        });
        return;
      }
      socket.join(room.roomId);
      socket.emit("WATCHING_MATCH", {
        roomId: room.roomId,
        mode: room.mode || "casual",
        players: room.players.map((player) => ({
          userId: player.userId,
          username: player.username,
          color: player.color,
          isBot: Boolean(player.isBot)
        }))
      });
      socket.emit("GAME_STATE", toClientGameState(room.state));
    });

    socket.on("LEAVE_WATCH", ({ roomId } = {}) => {
      if (roomId) {
        socket.leave(roomId);
      }
    });

    socket.on("CANCEL_MATCH", async () => {
      clearBotTimeout(socket.user.userId);
      await storage.clearWaitingPlayerId(socket.user.userId);
      await emitUserEvent(storage, io, socket.user.userId, "MATCH_CANCELLED", {});
    });

    socket.on("MOVE", async ({ from, to }) => {
      if (!allowSocketAction(socket.user.userId, "move", 1500, 12)) {
        socket.emit("INVALID_MOVE", { code: "RATE_LIMITED", message: "Ban thao tac qua nhanh" });
        return;
      }
      const room = await storage.getRoomByUserId(socket.user.userId);
      if (!room) {
        socket.emit("INVALID_MOVE", {
          code: "ROOM_NOT_FOUND",
          message: "Ban chua o trong phong nao"
        });
        return;
      }

      if (room.state.status !== "playing") {
        await storage.deleteRoom(room.roomId);
        socket.emit("INVALID_MOVE", {
          code: "ROOM_FINISHED",
          message: "Tran dau nay da ket thuc"
        });
        return;
      }

      const player = room.players.find((entry) => entry.userId === socket.user.userId);
      const result = validateMove(room.state, player.color, from, to);
      if (!result.isValid) {
        socket.emit("INVALID_MOVE", {
          code: result.code,
          message: result.message
        });
        return;
      }

      room.drawOfferFrom = null;
      room.state = applyMove(room.state, from, to);
      await storage.saveRoom(room);
      await emitRoomEvent(storage, io, room.roomId, "MOVE_ACCEPTED", { from, to, by: socket.user.userId });
      await emitRoomEvent(storage, io, room.roomId, "GAME_STATE", toClientGameState(room.state));

      if (room.state.status === "finished") {
        await finishRoom(io, storage, room);
        return;
      }

      const botPlayer = room.players.find((entry) => entry.isBot);
      if (botPlayer && room.state.currentTurn === botPlayer.color) {
        setTimeout(async () => {
          await runBotTurn(io, storage, room.roomId, botPlayer);
        }, 450);
      }
    });

    socket.on("RESIGN", async () => {
      const room = await storage.getRoomByUserId(socket.user.userId);
      if (!room || room.state.status !== "playing") return;
      const player = room.players.find((entry) => entry.userId === socket.user.userId);
      room.state.status = "finished";
      room.state.winner = oppositeColor(player.color);
      room.state.finishReason = "resign";
      room.state.winnerText = `${player.color} resigned`;
      await storage.saveRoom(room);
      await finishRoom(io, storage, room);
    });

    socket.on("REQUEST_DRAW", async () => {
      if (!allowSocketAction(socket.user.userId, "draw", 4000, 2)) return;
      const room = await storage.getRoomByUserId(socket.user.userId);
      if (!room || room.state.status !== "playing") return;
      const requester = room.players.find((entry) => entry.userId === socket.user.userId);
      if (room.drawOfferFrom && room.drawOfferFrom !== requester.userId) {
        room.state.status = "finished";
        room.state.winner = null;
        room.state.finishReason = "draw_agreement";
        room.state.winnerText = "Hai ben dong y hoa";
        room.drawOfferFrom = null;
        await storage.saveRoom(room);
        await emitRoomEvent(storage, io, room.roomId, "DRAW_RESOLVED", {
          result: "accepted",
          by: requester.username
        });
        await finishRoom(io, storage, room);
        return;
      }

      room.drawOfferFrom = requester.userId;
      await storage.saveRoom(room);
      await emitRoomEvent(storage, io, room.roomId, "DRAW_OFFERED", {
        fromUserId: requester.userId,
        fromUsername: requester.username
      });
    });

    socket.on("REJECT_DRAW", async () => {
      const room = await storage.getRoomByUserId(socket.user.userId);
      if (!room || !room.drawOfferFrom) return;
      room.drawOfferFrom = null;
      await storage.saveRoom(room);
      await emitRoomEvent(storage, io, room.roomId, "DRAW_RESOLVED", {
        result: "rejected",
        by: socket.user.username
      });
    });

    socket.on("SEND_CHAT", async ({ text } = {}) => {
      if (!allowSocketAction(socket.user.userId, "chat", 10000, 6)) {
        socket.emit("CHAT_ERROR", {
          message: "Ban gui tin nhan qua nhanh"
        });
        return;
      }
      const room = await storage.getRoomByUserId(socket.user.userId);
      if (!room || room.state.status !== "playing") {
        socket.emit("CHAT_ERROR", {
          message: "Khong co tran dau de chat"
        });
        return;
      }
      const content = String(text || "").trim().slice(0, 180);
      if (!content) {
        socket.emit("CHAT_ERROR", {
          message: "Tin nhan khong duoc de trong"
        });
        return;
      }

      const moderation = moderateChatContent(content);
      if (moderation.blocked) {
        socket.emit("CHAT_ERROR", {
          message: moderation.message
        });
        return;
      }

      const message = createChatMessage(socket.user, moderation.text);
      appendRoomChat(room, message);
      await storage.saveRoom(room);
      await emitChatMessage(io, storage, room, socket.user.userId, message);

      const botPlayer = room.players.find((entry) => entry.isBot);
      if (botPlayer) {
        setTimeout(async () => {
          const latestRoom = await storage.getRoom(room.roomId);
          if (!latestRoom || latestRoom.state.status !== "playing") return;
          const botMessage = createChatMessage(
            { userId: botPlayer.userId, username: botPlayer.username },
            pickBotChatReply(content)
          );
          appendRoomChat(latestRoom, botMessage);
          await storage.saveRoom(latestRoom);
          await emitChatMessage(io, storage, latestRoom, botPlayer.userId, botMessage);
        }, 650);
      }
    });

    socket.on("GET_GAME_STATE", async () => {
      const room = await getPlayableRoom(storage, socket.user.userId);
      if (!room) return;
      socket.join(room.roomId);
      emitReconnectState(socket, room);
    });

    socket.on("disconnect", async () => {
      clearBotTimeout(socket.user.userId);
      await storage.clearWaitingPlayerId(socket.user.userId);
      await scheduleDisconnectForfeit(io, storage, socket.user.userId);
    });
  });

  return io;
}

async function handleFindMatch(io, socket, storage, config, payload) {
  const activeRoom = await getPlayableRoom(storage, socket.user.userId);
  if (activeRoom) {
    socket.join(activeRoom.roomId);
    emitReconnectState(socket, activeRoom);
    return;
  }

  const request = normalizeMatchmakingRequest(socket.user, config, payload);
  const waitingPlayer = await storage.tryClaimWaitingPlayer(buildQueueCandidate(socket.user, request), request.searchQueueKeys);

  if (!waitingPlayer) {
    scheduleBotFallback(io, socket, storage, request.mode);
    await emitUserEvent(storage, io, socket.user.userId, "MATCHMAKING_WAITING", {
      message: buildQueueMessage(request)
    });
    return;
  }

  clearBotTimeout(waitingPlayer.userId);
  clearBotTimeout(socket.user.userId);

  const roomId = `room_${crypto.randomUUID()}`;
  const players = [
    { userId: waitingPlayer.userId, username: waitingPlayer.username || "player", color: "red" },
    { userId: socket.user.userId, username: socket.user.username, color: "black" }
  ];
  const room = {
    roomId,
    mode: request.mode,
    players,
    chatMessages: [],
    drawOfferFrom: null,
    createdAt: new Date().toISOString(),
    state: createInitialGameState(roomId, players)
  };
  await storage.saveRoom(room);
  await emitMatchCreated(storage, io, room);
}

function scheduleBotFallback(io, socket, storage, mode) {
  clearBotTimeout(socket.user.userId);
  const timeoutId = setTimeout(async () => {
    const waitingPlayer = await storage.getWaitingPlayer(socket.user.userId);
    if (waitingPlayer?.userId === socket.user.userId) {
      await storage.clearWaitingPlayerId(socket.user.userId);
      await createBotMatch(io, socket, storage, mode, "timeout_bot");
    }
  }, 10000);
  botTimeouts.set(socket.user.userId, timeoutId);
}

async function createBotMatch(io, socket, storage, mode, botName) {
  clearBotTimeout(socket.user.userId);
  const roomId = `room_${crypto.randomUUID()}`;
  const players = [
    { userId: socket.user.userId, username: socket.user.username, color: "red" },
    { userId: `bot_${roomId}`, username: botName, color: "black", isBot: true }
  ];
  const room = {
    roomId,
    mode: mode || "casual",
    players,
    chatMessages: [],
    drawOfferFrom: null,
    createdAt: new Date().toISOString(),
    state: createInitialGameState(roomId, players)
  };
  await storage.saveRoom(room);
  await emitMatchCreated(storage, io, room);
}

async function runBotTurn(io, storage, roomId, botPlayer) {
  const room = await storage.getRoom(roomId);
  if (!room || room.state.status !== "playing" || room.state.currentTurn !== botPlayer.color) return;

  const legalMoves = generateAllLegalMoves(room.state.board, botPlayer.color);
  if (!legalMoves.length) return;

  const orderedMoves = orderMoves(room.state, legalMoves, botPlayer.color);
  const move = pickBestBotMove(room.state, orderedMoves, botPlayer.color, BOT_SEARCH_DEPTH);
  if (!move) return;

  room.drawOfferFrom = null;
  room.state = applyMove(room.state, move.from, move.to);
  await storage.saveRoom(room);

  await emitRoomEvent(storage, io, room.roomId, "MOVE_ACCEPTED", {
    from: move.from,
    to: move.to,
    by: botPlayer.userId
  });
  await emitRoomEvent(storage, io, room.roomId, "GAME_STATE", toClientGameState(room.state));
  if (room.state.status === "finished") {
    await finishRoom(io, storage, room);
  }
}

function emitReconnectState(socket, room) {
  const me = room.players.find((player) => player.userId === socket.user.userId);
  const opponent = room.players.find((player) => player.userId !== socket.user.userId);
  socket.emit("RECONNECT_OK", {
    roomId: room.roomId,
    playerColor: me?.color || null,
    opponent: opponent ? { userId: opponent.userId, username: opponent.username } : null,
    chatMessages: room.chatMessages || [],
    drawOfferedByOpponent: Boolean(room.drawOfferFrom && room.drawOfferFrom !== socket.user.userId),
    mode: room.mode || "casual"
  });
  socket.emit("GAME_STATE", toClientGameState(room.state));
}

async function scheduleDisconnectForfeit(io, storage, userId) {
  const room = await storage.getRoomByUserId(userId);
  if (!room || room.players.some((player) => player.isBot) || room.state.status !== "playing") return;
  clearDisconnectTimeout(room.roomId);
  const opponent = room.players.find((player) => player.userId !== userId && !player.isBot);
  if (opponent) {
    await emitUserEvent(storage, io, opponent.userId, "OPPONENT_DISCONNECTED", {
      userId,
      forfeitInMs: FORFEIT_MS
    });
  }
  const timeoutId = setTimeout(async () => {
    const latestRoom = await storage.getRoom(room.roomId);
    if (!latestRoom || latestRoom.state.status !== "playing") return;
    const disconnectedPlayer = latestRoom.players.find((player) => player.userId === userId);
    if (!disconnectedPlayer) return;
    latestRoom.state.status = "finished";
    latestRoom.state.winner = oppositeColor(disconnectedPlayer.color);
    latestRoom.state.finishReason = "disconnect_forfeit";
    latestRoom.state.winnerText = `${disconnectedPlayer.color} forfeited by disconnect`;
    await storage.saveRoom(latestRoom);
    await finishRoom(io, storage, latestRoom);
  }, FORFEIT_MS);
  disconnectTimeouts.set(room.roomId, timeoutId);
}

function clearDisconnectTimeout(roomId) {
  const timeoutId = disconnectTimeouts.get(roomId);
  if (!timeoutId) return;
  clearTimeout(timeoutId);
  disconnectTimeouts.delete(roomId);
}

async function finishRoom(io, storage, room) {
  clearDisconnectTimeout(room.roomId);
  const summary = await storage.recordMatchResult(room);
  await emitRoomEvent(storage, io, room.roomId, "GAME_END", {
    winner: room.state.winner,
    winnerText: room.state.winnerText,
    resultType: room.state.finishReason,
    eloSummary: summary.eloSummary,
    profiles: summary.profiles,
    record: summary.record
  });
  await storage.deleteRoom(room.roomId);
}

async function getPlayableRoom(storage, userId) {
  const room = await storage.getRoomByUserId(userId);
  if (!room) return null;
  if (room.state.status === "finished") {
    await storage.deleteRoom(room.roomId);
    return null;
  }
  return room;
}

async function emitUserEvent(storage, io, userId, eventName, payload) {
  const event = { kind: "USER_EVENT", userId, eventName, payload };
  const published = await storage.publishRealtimeEvent(event);
  if (!published) handleDistributedRealtimeEvent(io, event);
}

async function emitRoomEvent(storage, io, roomId, eventName, payload) {
  const event = { kind: "ROOM_EVENT", roomId, eventName, payload };
  const published = await storage.publishRealtimeEvent(event);
  if (!published) handleDistributedRealtimeEvent(io, event);
}

async function emitMatchCreated(storage, io, room) {
  const redPlayer = room.players.find((player) => player.color === "red");
  const blackPlayer = room.players.find((player) => player.color === "black");
  const event = {
    kind: "MATCH_CREATED",
    roomId: room.roomId,
    mode: room.mode || "casual",
    assignments: [
      {
        userId: redPlayer.userId,
        playerColor: "red",
        chatMessages: room.chatMessages || [],
        opponent: blackPlayer ? { userId: blackPlayer.userId, username: blackPlayer.username } : null
      },
      {
        userId: blackPlayer.userId,
        playerColor: "black",
        chatMessages: room.chatMessages || [],
        opponent: redPlayer ? { userId: redPlayer.userId, username: redPlayer.username } : null
      }
    ],
    gameState: toClientGameState(room.state)
  };
  const published = await storage.publishRealtimeEvent(event);
  if (!published) handleDistributedRealtimeEvent(io, event);
}

function handleDistributedRealtimeEvent(io, event) {
  if (!event?.kind) return;
  if (event.kind === "USER_EVENT") {
    io.to(getUserRoom(event.userId)).emit(event.eventName, event.payload);
    return;
  }
  if (event.kind === "ROOM_EVENT") {
    io.to(event.roomId).emit(event.eventName, event.payload);
    return;
  }
  if (event.kind === "MATCH_CREATED") {
    for (const assignment of event.assignments) {
      joinUserSocketsToRoom(io, assignment.userId, event.roomId);
      io.to(getUserRoom(assignment.userId)).emit("MATCH_FOUND", {
        roomId: event.roomId,
        playerColor: assignment.playerColor,
        opponent: assignment.opponent,
        mode: event.mode
      });
      io.to(getUserRoom(assignment.userId)).emit("GAME_STATE", event.gameState);
    }
  }
}

function joinUserSocketsToRoom(io, userId, roomId) {
  for (const socket of io.sockets.sockets.values()) {
    if (socket.user?.userId === userId) socket.join(roomId);
  }
}

function getUserRoom(userId) {
  return `user:${userId}`;
}

async function emitChatMessage(io, storage, room, senderUserId, message) {
  const recipients = room.players.filter((player) => !player.isBot);
  for (const recipient of recipients) {
    const recipientUser = await storage.getUserById(recipient.userId);
    const blocked = recipientUser?.blockedUserIds || [];
    const muted = recipientUser?.mutedUserIds || [];
    if (recipient.userId !== senderUserId && (blocked.includes(senderUserId) || muted.includes(senderUserId))) {
      continue;
    }
    await emitUserEvent(storage, io, recipient.userId, "CHAT_MESSAGE", message);
  }
}

function normalizeMatchmakingRequest(user, config, payload = {}) {
  const mode = payload?.mode === "ranked" ? "ranked" : "casual";
  if (mode === "casual") {
    return {
      mode,
      eloBucket: null,
      queueKey: "casual:all",
      searchQueueKeys: ["casual:all"]
    };
  }

  const eloBucket = Math.max(0, Math.floor((Number(user.elo) || 1000) / config.rankedBucketSize));
  const searchQueueKeys = [];
  for (let delta = 0; delta <= config.rankedSearchRadius; delta += 1) {
    const left = eloBucket - delta;
    const right = eloBucket + delta;
    if (left >= 0) searchQueueKeys.push(`ranked:${left}`);
    if (delta !== 0) searchQueueKeys.push(`ranked:${right}`);
  }

  return {
    mode,
    eloBucket,
    queueKey: `ranked:${eloBucket}`,
    searchQueueKeys
  };
}

function buildQueueCandidate(user, request) {
  return {
    userId: user.userId,
    username: user.username,
    elo: user.elo,
    rank: user.rank,
    mode: request.mode,
    queueKey: request.queueKey,
    queuedAt: Date.now()
  };
}

function buildQueueMessage(request) {
  return request.mode === "ranked"
    ? `Dang tim doi thu rank gan muc Elo cua ban (${request.queueKey}).`
    : "Dang tim doi thu casual.";
}

function pickBestBotMove(state, orderedMoves, botColor, depth) {
  let bestMove = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  const candidates = orderedMoves.slice(0, BOT_MOVE_WINDOW);
  for (const move of candidates) {
    const nextState = applyMove(state, move.from, move.to);
    const score = -negamax(nextState, depth - 1, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY, oppositeColor(botColor), botColor);
    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }
  }
  return bestMove || orderedMoves[0] || null;
}

function negamax(state, depth, alpha, beta, currentColor, rootColor) {
  if (depth <= 0 || state.status === "finished") {
    return terminalOrStaticScore(state, rootColor);
  }

  const moves = orderMoves(state, generateAllLegalMoves(state.board, currentColor), currentColor).slice(0, BOT_MOVE_WINDOW);
  if (!moves.length) {
    return terminalOrStaticScore(state, rootColor);
  }

  let value = Number.NEGATIVE_INFINITY;
  for (const move of moves) {
    const nextState = applyMove(state, move.from, move.to);
    const score = -negamax(nextState, depth - 1, -beta, -alpha, oppositeColor(currentColor), rootColor);
    value = Math.max(value, score);
    alpha = Math.max(alpha, score);
    if (alpha >= beta) break;
  }
  return value;
}

function terminalOrStaticScore(state, perspectiveColor) {
  if (state.status === "finished") {
    if (state.winner === perspectiveColor) return 1000000 - state.moveHistory.length;
    if (state.winner === null) return 0;
    return -1000000 + state.moveHistory.length;
  }
  return evaluateBoard(state.board, perspectiveColor);
}

function orderMoves(state, moves, perspectiveColor) {
  return [...moves].sort((a, b) => moveHeuristic(state, b, perspectiveColor) - moveHeuristic(state, a, perspectiveColor));
}

function moveHeuristic(state, move, perspectiveColor) {
  const nextState = applyMove(state, move.from, move.to);
  if (nextState.status === "finished") {
    return nextState.winner === perspectiveColor ? Number.MAX_SAFE_INTEGER : nextState.winner === null ? 0 : Number.MIN_SAFE_INTEGER;
  }
  return captureBonus(state.board, move) + centerDistanceBonus(move.to) + evaluateBoard(nextState.board, perspectiveColor) * 0.05;
}

function centerDistanceBonus(square) {
  const fileIndex = square.charCodeAt(0) - 97;
  const rank = Number(square.slice(1));
  return 10 - Math.abs(4 - fileIndex) - Math.abs(4.5 - rank);
}

function captureBonus(board, move) {
  const target = board[move.to];
  return target ? getPieceValue(target.type) * 12 : 0;
}

function evaluateBoard(board, perspectiveColor) {
  let score = 0;
  for (const [square, piece] of Object.entries(board)) {
    const base = getPieceValue(piece.type);
    const advancement = piece.type === "soldier"
      ? (piece.color === "red" ? Number(square.slice(1)) : 9 - Number(square.slice(1))) * 6
      : 0;
    const mobility = piece.type === "horse" || piece.type === "chariot" || piece.type === "cannon" ? centerDistanceBonus(square) : 0;
    const signed = piece.color === perspectiveColor ? 1 : -1;
    score += signed * (base + advancement + mobility);
  }
  return score;
}

function getPieceValue(type) {
  switch (type) {
    case "general":
      return 10000;
    case "advisor":
    case "elephant":
      return 120;
    case "horse":
      return 320;
    case "chariot":
      return 650;
    case "cannon":
      return 360;
    case "soldier":
      return 90;
    default:
      return 0;
  }
}

function clearBotTimeout(userId) {
  const timeoutId = botTimeouts.get(userId);
  if (!timeoutId) return;
  clearTimeout(timeoutId);
  botTimeouts.delete(userId);
}

function oppositeColor(color) {
  return color === "red" ? "black" : "red";
}


function createChatMessage(user, text) {
  return {
    userId: user.userId,
    username: user.username,
    text,
    createdAt: new Date().toISOString()
  };
}

function appendRoomChat(room, message) {
  room.chatMessages = [...(room.chatMessages || []), message].slice(-30);
}

function pickBotChatReply(text) {
  const normalized = String(text || "").toLowerCase();
  if (normalized.includes("chao")) return "Chao ban, chung ta bat dau van moi nhe.";
  if (normalized.includes("hoa")) return "Van nay con nhieu nuoc hay, thu them chut nua di.";
  if (normalized.includes("hay")) return "Da ta, toi dang co gang phong thu that chac.";
  return "Nuoc nay rat thu vi, de xem ban xu ly tiep ra sao.";
}

const TOXIC_BLOCKLIST = [
  "dm", "dmm", "dit me", "ditme", "vl", "vcl", "cc", "cmm", "cho chet", "thang ngu", "con ngu"
];
const TOXIC_MASKLIST = [
  "ngu", "ga", "noob", "oc cho", "occho", "an hanh"
];

function moderateChatContent(text) {
  const normalized = String(text || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (TOXIC_BLOCKLIST.some((term) => normalized.includes(term))) {
    return {
      blocked: true,
      message: "Tin nhan bi chan vi noi dung khong phu hop.",
      text: ""
    };
  }

  let sanitized = String(text || "");
  for (const term of TOXIC_MASKLIST) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    sanitized = sanitized.replace(new RegExp(escaped, "gi"), (match) => "*".repeat(Math.max(match.length, 2)));
  }

  return {
    blocked: false,
    message: "",
    text: sanitized
  };
}
function allowSocketAction(userId, action, windowMs, max) {
  const now = Date.now();
  const key = `${userId}:${action}`;
  const entry = realtimeRateState.get(key) || { count: 0, resetAt: now + windowMs };
  if (entry.resetAt <= now) {
    entry.count = 0;
    entry.resetAt = now + windowMs;
  }
  entry.count += 1;
  realtimeRateState.set(key, entry);
  return entry.count <= max;
}



