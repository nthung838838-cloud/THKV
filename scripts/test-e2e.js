import { spawn } from "node:child_process";
import { once as onceEvent } from "node:events";
import { io } from "socket.io-client";

const backendUrl = process.env.BACKEND_URL || "http://localhost:3000";
const multiRedisUrl = process.env.MULTI_REDIS_URL || process.env.REDIS_URL || "";
const multiDatabaseUrl = process.env.MULTI_DATABASE_URL || process.env.DATABASE_URL || "";

await run();

async function run() {
  const stamp = Date.now();
  const player1 = await ensurePlayer(`guest_player`, "demo");
  const player2 = await ensurePlayer(`test_player_${stamp}_2`, "demo2");
  const player3 = await ensurePlayer(`test_player_${stamp}_3`, "demo3");

  await testLogoutRevocation(player3);
  await testPlayWithBot(player1);
  await testRankedQueueIsolation(player1, player2, player3);
  await testDrawFlow(player1, player2);
  await testResignFlow(player1, player2);
  await testReconnectFlow(player1, player2);
  await testDisconnectForfeit(player1, player2);
  await testReplayAndLiveApis(player1, player2);
  await maybeTestMultiInstancePubSub(player1, player2);

  console.log("E2E checks passed");
}

async function testLogoutRevocation(player) {
  const profileBefore = await authorizedRequest(backendUrl, "/api/profile", player.token);
  assert(profileBefore.ok, "Profile should be accessible before logout");

  const logout = await authorizedRequest(backendUrl, "/api/logout", player.token, { method: "POST" });
  assert(logout.ok, "Logout should succeed");

  const profileAfter = await authorizedRequest(backendUrl, "/api/profile", player.token);
  assert(!profileAfter.ok, "Revoked token should no longer access profile");

  const relogin = await login(backendUrl, player.username, player.password);
  assert(relogin, "Relogin should succeed after logout");
  player.token = relogin.token;
}

async function testPlayWithBot(player) {
  const socket = connect(backendUrl, player.token);
  await waitForEvent(socket, "CONNECTED");
  socket.emit("PLAY_WITH_BOT");
  const botMatch = await waitForEvent(socket, "MATCH_FOUND");
  assert(botMatch.roomId, "PLAY_WITH_BOT should return roomId");
  await waitForEvent(socket, "GAME_STATE");
  socket.emit("MOVE", { from: "a3", to: "a4" });
  await waitForEvent(socket, "MOVE_ACCEPTED");
  await waitForEvent(socket, "GAME_STATE");
  socket.disconnect();
}


async function testRankedQueueIsolation(player1, player2, player3) {
  const rankedA = connect(backendUrl, player1.token);
  const rankedB = connect(backendUrl, player2.token);
  const casual = connect(backendUrl, player3.token);
  await Promise.all([
    waitForEvent(rankedA, "CONNECTED"),
    waitForEvent(rankedB, "CONNECTED"),
    waitForEvent(casual, "CONNECTED")
  ]);

  rankedA.emit("FIND_MATCH", { mode: "ranked" });
  casual.emit("FIND_MATCH", { mode: "casual" });
  const waitingMessages = await Promise.all([
    waitForEvent(rankedA, "MATCHMAKING_WAITING", 15000),
    waitForEvent(casual, "MATCHMAKING_WAITING", 15000)
  ]);
  assert(waitingMessages[0].message.includes("rank"), "Ranked queue should report ranked waiting state");

  rankedB.emit("FIND_MATCH", { mode: "ranked" });
  const [matchA, matchB] = await Promise.all([
    waitForEvent(rankedA, "MATCH_FOUND", 15000),
    waitForEvent(rankedB, "MATCH_FOUND", 15000)
  ]);
  assert(matchA.mode === "ranked" && matchB.mode === "ranked", "Ranked players should match together");

  rankedA.disconnect();
  rankedB.disconnect();
  casual.disconnect();
}

async function testDrawFlow(player1, player2) {
  const match = await createHeadToHeadMatch(player1, player2);
  match.red.socket.emit("REQUEST_DRAW");
  await Promise.all([
    waitForEvent(match.red.socket, "DRAW_OFFERED"),
    waitForEvent(match.black.socket, "DRAW_OFFERED")
  ]);

  match.black.socket.emit("REQUEST_DRAW");
  const [endRed, endBlack] = await Promise.all([
    waitForEvent(match.red.socket, "GAME_END"),
    waitForEvent(match.black.socket, "GAME_END")
  ]);
  assert(endRed.resultType === "draw_agreement", "Draw flow should end by agreement");
  assert(endBlack.resultType === "draw_agreement", "Draw flow should broadcast agreement");
  disconnectMatch(match);
}

async function testResignFlow(player1, player2) {
  const match = await createHeadToHeadMatch(player1, player2);
  match.red.socket.emit("RESIGN");
  const [endRed, endBlack] = await Promise.all([
    waitForEvent(match.red.socket, "GAME_END"),
    waitForEvent(match.black.socket, "GAME_END")
  ]);
  assert(endRed.resultType === "resign", "Resign should end the game");
  assert(endBlack.resultType === "resign", "Opponent should see resign end state");
  disconnectMatch(match);
}

async function testReconnectFlow(player1, player2) {
  const match = await createHeadToHeadMatch(player1, player2);
  match.red.socket.disconnect();

  const disconnected = await waitForEvent(match.black.socket, "OPPONENT_DISCONNECTED", 20000);
  assert(disconnected.userId === player1.userId, "Opponent disconnect event should target disconnected user");

  const redReconnect = connect(backendUrl, player1.token);
  const [connected, reconnectOk, syncedState, opponentBack] = await Promise.all([
    waitForEvent(redReconnect, "CONNECTED"),
    waitForEvent(redReconnect, "RECONNECT_OK"),
    waitForEvent(redReconnect, "GAME_STATE"),
    waitForEvent(match.black.socket, "OPPONENT_RECONNECTED", 20000)
  ]);
  assert(connected.user.userId === player1.userId, "Reconnect should authenticate same user");
  assert(reconnectOk.roomId === match.roomId, "Reconnect should restore same room");
  assert(syncedState.roomId === match.roomId, "Reconnect should sync game state");
  assert(opponentBack.userId === player1.userId, "Opponent should be notified when player reconnects");

  redReconnect.disconnect();
  match.black.socket.disconnect();
}

async function testDisconnectForfeit(player1, player2) {
  const match = await createHeadToHeadMatch(player1, player2);
  match.black.socket.disconnect();
  const disconnected = await waitForEvent(match.red.socket, "OPPONENT_DISCONNECTED", 20000);
  assert(disconnected.userId === player2.userId, "Disconnect forfeit should announce disconnected player");

  const end = await waitForEvent(match.red.socket, "GAME_END", 25000);
  assert(end.resultType === "disconnect_forfeit", "Disconnect timeout should forfeit the game");
  match.red.socket.disconnect();
}


async function testReplayAndLiveApis(player1, player2) {
  const match = await createHeadToHeadMatch(player1, player2);
  const spectator = connect(backendUrl, player1.token);
  await waitForEvent(spectator, "CONNECTED");
  spectator.emit("WATCH_MATCH", { roomId: match.roomId });
  const watching = await waitForEvent(spectator, "WATCHING_MATCH", 15000);
  assert(watching.roomId === match.roomId, "Spectator should join live room");

  match.red.socket.emit("RESIGN");
  const [endRed] = await Promise.all([
    waitForEvent(match.red.socket, "GAME_END"),
    waitForEvent(match.black.socket, "GAME_END"),
    waitForEvent(spectator, "GAME_END")
  ]);
  const liveMatches = await request(backendUrl, "/api/live-matches");
  assert(liveMatches.ok, "Live matches API should respond");

  const matchDetail = await request(backendUrl, `/api/matches/${endRed.record.matchId}`);
  assert(matchDetail.ok, "Match detail API should return replay data");
  assert(Array.isArray(matchDetail.data.replayFrames) && matchDetail.data.replayFrames.length >= 1, "Replay frames should be present");

  const userProfile = await request(backendUrl, `/api/users/${player1.username}`);
  assert(userProfile.ok && Array.isArray(userProfile.data.recentMatches), "Opponent profile API should include recent matches");

  spectator.disconnect();
  disconnectMatch(match);
}

async function maybeTestMultiInstancePubSub(player1, player2) {
  if (!multiRedisUrl || !multiDatabaseUrl) {
    console.log("Skipping multi-instance pub/sub test (requires REDIS_URL and DATABASE_URL).");
    return;
  }

  const envBase = {
    ...process.env,
    CLIENT_ORIGIN: "http://localhost:8080",
    REDIS_URL: multiRedisUrl,
    DATABASE_URL: multiDatabaseUrl
  };

  const serverA = spawn(process.execPath, ["server/src/index.js"], {
    cwd: process.cwd(),
    env: { ...envBase, PORT: "3101" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  const serverB = spawn(process.execPath, ["server/src/index.js"], {
    cwd: process.cwd(),
    env: { ...envBase, PORT: "3102" },
    stdio: ["ignore", "pipe", "pipe"]
  });

  try {
    await Promise.all([
      waitForServerReady(serverA),
      waitForServerReady(serverB)
    ]);

    const login1 = await login("http://localhost:3101", player1.username, player1.password);
    const login2 = await login("http://localhost:3102", player2.username, player2.password);
    assert(login1 && login2, "Players should login against separate instances");

    const socket1 = connect("http://localhost:3101", login1.token);
    const socket2 = connect("http://localhost:3102", login2.token);
    await Promise.all([waitForEvent(socket1, "CONNECTED"), waitForEvent(socket2, "CONNECTED")]);
    socket1.emit("FIND_MATCH");
    socket2.emit("FIND_MATCH");
    const [m1, m2] = await Promise.all([
      waitForEvent(socket1, "MATCH_FOUND", 15000),
      waitForEvent(socket2, "MATCH_FOUND", 15000)
    ]);
    assert(m1.roomId && m1.roomId === m2.roomId, "Cross-instance matchmaking should share the same room");
    await Promise.all([
      waitForEvent(socket1, "GAME_STATE", 15000),
      waitForEvent(socket2, "GAME_STATE", 15000)
    ]);

    socket1.disconnect();
    socket2.disconnect();
  } finally {
    serverA.kill();
    serverB.kill();
    await Promise.allSettled([onceEvent(serverA, "exit"), onceEvent(serverB, "exit")]);
  }
}

async function createHeadToHeadMatch(player1, player2, url1 = backendUrl, url2 = backendUrl) {
  const socket1 = connect(url1, player1.token);
  const socket2 = connect(url2, player2.token);
  await Promise.all([waitForEvent(socket1, "CONNECTED"), waitForEvent(socket2, "CONNECTED")]);

  socket1.emit("FIND_MATCH");
  socket2.emit("FIND_MATCH");

  const [m1, m2] = await Promise.all([
    waitForEvent(socket1, "MATCH_FOUND", 15000),
    waitForEvent(socket2, "MATCH_FOUND", 15000)
  ]);
  assert(m1.roomId && m1.roomId === m2.roomId, "FIND_MATCH should create shared room");

  await Promise.all([
    waitForEvent(socket1, "GAME_STATE", 15000),
    waitForEvent(socket2, "GAME_STATE", 15000)
  ]);

  const red = m1.playerColor === "red"
    ? { socket: socket1, userId: player1.userId }
    : { socket: socket2, userId: player2.userId };
  const black = red.socket === socket1
    ? { socket: socket2, userId: player2.userId }
    : { socket: socket1, userId: player1.userId };

  return {
    roomId: m1.roomId,
    red,
    black,
    sockets: [socket1, socket2]
  };
}

function disconnectMatch(match) {
  for (const socket of match.sockets) {
    socket.disconnect();
  }
}

async function ensurePlayer(username, password) {
  const existingLogin = await login(backendUrl, username, password);
  if (existingLogin) {
    return { ...existingLogin, username, password };
  }

  await request(backendUrl, "/api/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password })
  });

  const created = await login(backendUrl, username, password);
  assert(created, `Unable to create ${username}`);
  return { ...created, username, password };
}

async function login(baseUrl, username, password) {
  const response = await request(baseUrl, "/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password })
  });
  if (!response.ok) return null;
  return response.data;
}

async function authorizedRequest(baseUrl, path, token, options = {}) {
  return request(baseUrl, path, {
    ...options,
    headers: {
      ...(options.headers || {}),
      Authorization: `Bearer ${token}`
    }
  });
}

async function request(baseUrl, path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, options);
  const data = await response.json();
  return {
    ok: response.ok && data.success,
    ...data
  };
}

function connect(baseUrl, token) {
  return io(baseUrl, {
    auth: { token },
    transports: ["websocket", "polling"]
  });
}

function waitForEvent(socket, eventName, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      cleanup();
      reject(new Error(`Timeout waiting for ${eventName}`));
    }, timeoutMs);

    const handleEvent = (payload) => {
      cleanup();
      resolve(payload);
    };

    const handleError = (error) => {
      cleanup();
      reject(error);
    };

    const cleanup = () => {
      clearTimeout(timeoutId);
      socket.off(eventName, handleEvent);
      socket.off("connect_error", handleError);
    };

    socket.once(eventName, handleEvent);
    socket.once("connect_error", handleError);
  });
}

function waitForServerReady(child) {
  return new Promise((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for server process to boot"));
    }, 15000);

    const handleStdout = (chunk) => {
      const text = chunk.toString();
      if (text.includes("Co Tuong backend listening on port")) {
        cleanup();
        resolve();
      }
    };

    const handleExit = (code) => {
      cleanup();
      reject(new Error(`Server exited early with code ${code}`));
    };

    const cleanup = () => {
      clearTimeout(timeoutId);
      child.stdout?.off("data", handleStdout);
      child.off("exit", handleExit);
    };

    child.stdout?.on("data", handleStdout);
    child.on("exit", handleExit);
  });
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}
