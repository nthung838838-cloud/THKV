import { generateLegalMoves } from "./shared/xiangqiRules.js";

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h", "i"];
const RED = "red";
const BLACK = "black";
const SESSION_KEY = "cotuong:web:session";
const API_BASE_URL =
  window.CO_TUONG_CONFIG?.apiBaseUrl ||
  (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1"
    ? `${window.location.protocol}//${window.location.hostname}:3000`
    : "");

const PIECE_LABELS = {
  red: {
    general: "\u5e25",
    advisor: "\u4ed5",
    elephant: "\u76f8",
    horse: "\u508c",
    chariot: "\u4fe5",
    cannon: "\u70ae",
    soldier: "\u5175"
  },
  black: {
    general: "\u5c07",
    advisor: "\u58eb",
    elephant: "\u8c61",
    horse: "\u99ac",
    chariot: "\u8eca",
    cannon: "\u7832",
    soldier: "\u5352"
  }
};

// PERSISTENT DOM CACHE
const domCache = {
  appWrapper: null,
  board: null,
  boardWrap: null
};

const state = {
  session: loadSession(),
  authForm: {
    backendUrl: loadSession()?.backendUrl || API_BASE_URL || "",
    loginPhone: "",
    loginOtp: "",
    loginIdentifier: "",
    loginPassword: "",
    registerUsername: "",
    registerEmail: "",
    registerPhone: "",
    registerPassword: "",
    resetEmail: "",
    resetOtp: "",
    resetNewPassword: ""
  },
  authMode: "phoneOtp",
  authMessage: "",
  profile: null,
  socket: null,
  socketStatus: "offline",
  lobbyStatus: "Chua ket noi backend.",
  notifications: [],
  soundEnabled: true,
  audioContext: null,
  audioMasterGain: null,
  selectedSquare: null,
  matchmakingMode: "casual",
  liveMatches: [],
  leaderboard: [],
  shopCatalog: [],
  shopTransactions: [],
  adminReports: [],
  moderationAudit: [],
  oauthPopup: null,
  lobbyTab: "hall",
  lobbyPanel: "command",
  replay: null,
  match: {
    roomId: null,
    playerColor: null,
    opponent: null,
    gameState: null,
    chatDraft: "",
    chatMessages: [],
    drawOfferedByOpponent: false,
    lastCheckTurn: null,
    checkFlashUntil: 0
  },
  matchEndModal: null,
  lobbyDetailModal: null,
  currentScreen: null // Track which screen is currently rendered
};

const app = document.getElementById("app");

window.addEventListener("message", handleOauthMessage);

render();
if (state.session) {
  bootstrapSession();
}

async function bootstrapSession() {
  try {
    await fetchProfile();
    await fetchLobbyData();
    await fetchShopCatalog();
    await fetchShopTransactions();
  if (state.profile?.role === "admin") {
    await fetchAdminOpsData();
  }
  await ensureSocketConnected();
    state.authMessage = "";
    render();
  } catch (error) {
    await logout({ rerender: false, preserveAuthMessage: true });
    state.authMessage = error.message;
    render();
  }
}

function render() {
  // 1. Ensure the persistent shell exists
  if (!domCache.appWrapper) {
    domCache.appWrapper = el("div", { className: "shell" });
    app.innerHTML = "";
    app.append(domCache.appWrapper);
  }

  // 2. Identify which "screen" to show
  const isAuth = !state.session || !state.profile;
  const screenType = isAuth ? "auth" : "game";

  // 3. Only replace the screen if it changed, or update it in-place
  if (state.currentScreen !== screenType) {
    domCache.appWrapper.innerHTML = "";
    const screenContent = isAuth ? renderAuthScreen() : renderGameScreen();
    domCache.appWrapper.append(screenContent);
    state.currentScreen = screenType;
    // Apply/remove full-screen class on shell
    domCache.appWrapper.classList.toggle("shell--fullscreen", isAuth);
  } else {
    // Screen is the same, but state updated.
    if (isAuth) {
      // For auth, simple redraw is fine
      const oldAuth = domCache.appWrapper.querySelector(".login-screen");
      if (oldAuth) oldAuth.replaceWith(renderAuthScreen());
    } else {
      // For game, we want to be surgical to avoid board flicker
      updateGameScreen();
    }
  }

  // 4. Handle Modal separately to avoid re-rendering background
  const oldModal = document.querySelector(".overlay");
  const modal = state.matchEndModal
    ? renderEndGameModal()
    : state.lobbyDetailModal
      ? renderLobbyDetailModal()
      : null;

  if (modal) {
    if (oldModal) {
      oldModal.replaceWith(modal);
    } else {
      document.body.append(modal);
    }
  } else if (oldModal) {
    oldModal.remove();
  }
}


function updateGameScreen() {
  const screen = domCache.appWrapper.querySelector(".game-shell, .royal-lobby, .battle-shell");
  if (!screen) {
    domCache.appWrapper.append(renderGameScreen());
    return;
  }

  screen.replaceWith(renderGameScreen());
}

function renderHero() {
  return el(
    "section",
    { className: "hero" },
    el("p", { className: "eyebrow", text: "Vercel + Realtime Backend" }),
    el("h1", { className: "title", text: "Co Tuong Online" }),
    el("p", {
      className: "subtitle",
      text:
        "Web client nay dang dang nhap qua backend, ket noi Socket.io that, tim tran, vao room va nhan trang thai ban co tu server authoritative."
    })
  );
}

function renderAuthScreen() {
  const screen = el("div", { className: "login-screen" });
  const card = el("div", { className: "login-card login-card--auth-modes" });

  const header = el("div", { className: "login-header" });
  header.append(
    el("p", { className: "login-eyebrow", text: "THI\u00caN H\u1ea0 K\u1ef2 V\u01af\u01a0NG" }),
    el("h1", { className: "login-title", text: "\u0110\u0103ng Nh\u1eadp\nK\u1ef3 V\u01b0\u01a1ng" }),
    el("div", { className: "login-ornament" }, el("i", { className: "fa-solid fa-chess-rook" }))
  );

  const body = el("div", { className: "login-auth-body" });
  if (!state.authForm.backendUrl) state.authForm.backendUrl = API_BASE_URL || "";

  if (state.authMode === "phoneOtp") {
    const phoneSection = el("div", { className: "login-section" });
    phoneSection.append(el("label", { className: "login-label", text: "S\u1ed0 \u0110I\u1ec6N THO\u1ea0I" }));
    phoneSection.append(renderLoginInputWrap("fa-solid fa-phone", "loginPhone", "Nh\u1eadp s\u1ed1 \u0111i\u1ec7n tho\u1ea1i...", "tel"));
    const otpWrap = el("div", { className: "login-otp-wrap" });
    otpWrap.append(
      el("input", {
        className: "login-input login-otp-input",
        type: "text",
        placeholder: "Nh\u1eadp m\u00e3 OTP",
        value: state.authForm.loginOtp,
        onInput: (event) => { state.authForm.loginOtp = event.target.value; }
      }),
      el("button", { className: "otp-send-btn", type: "button", title: "G\u1eedi OTP", onClick: () => { void requestLoginOtp(); } }, icon("fa-solid fa-paper-plane"))
    );
    body.append(
      phoneSection,
      otpWrap,
      el("button", { className: "login-btn", type: "button", text: "\u0110\u0102NG NH\u1eacP", onClick: () => { void onLoginSubmit({ preventDefault() {} }); } }),
      el("div", { className: "login-helper-row" },
        el("button", { className: "login-text-link", type: "button", text: "G\u1eedi l\u1ea1i OTP", onClick: () => { void requestLoginOtp(); } }),
        el("button", { className: "login-text-link", type: "button", text: "\u0110\u0103ng nh\u1eadp b\u1eb1ng m\u1eadt kh\u1ea9u", onClick: () => setAuthMode("password") })
      )
    );
  } else if (state.authMode === "password") {
    body.append(
      renderAuthLabeledInput("EMAIL / S\u1ed0 \u0110I\u1ec6N THO\u1ea0I", "fa-regular fa-id-badge", "loginIdentifier", "Nh\u1eadp email ho\u1eb7c s\u1ed1 \u0111i\u1ec7n tho\u1ea1i..."),
      renderAuthLabeledInput("M\u1eacT KH\u1ea8U", "fa-solid fa-lock", "loginPassword", "Nh\u1eadp m\u1eadt kh\u1ea9u...", "password"),
      el("button", { className: "login-btn", type: "button", text: "\u0110\u0102NG NH\u1eacP", onClick: () => { void submitPasswordLogin(); } }),
      el("div", { className: "login-helper-row" },
        el("button", { className: "login-text-link", type: "button", text: "Qu\u00ean m\u1eadt kh\u1ea9u?", onClick: () => setAuthMode("forgot") }),
        el("button", { className: "login-text-link", type: "button", text: "D\u00f9ng OTP thay th\u1ebf", onClick: () => setAuthMode("phoneOtp") })
      )
    );
  } else if (state.authMode === "register") {
    body.append(
      renderAuthLabeledInput("T\u00caN T\u00c0I KHO\u1ea2N", "fa-regular fa-user", "registerUsername", "Nh\u1eadp t\u00ean t\u00e0i kho\u1ea3n..."),
      renderAuthLabeledInput("EMAIL", "fa-regular fa-envelope", "registerEmail", "email@example.com", "email"),
      renderAuthLabeledInput("S\u1ed0 \u0110I\u1ec6N THO\u1ea0I", "fa-solid fa-phone", "registerPhone", "Nh\u1eadp s\u1ed1 \u0111i\u1ec7n tho\u1ea1i...", "tel"),
      renderAuthLabeledInput("M\u1eacT KH\u1ea8U", "fa-solid fa-lock", "registerPassword", "T\u1ea1o m\u1eadt kh\u1ea9u...", "password"),
      el("button", { className: "login-btn", type: "button", text: "T\u1ea0O T\u00c0I KHO\u1ea2N", onClick: () => { void submitRegister(); } }),
      el("div", { className: "login-helper-row login-helper-row--center" },
        el("button", { className: "login-text-link", type: "button", text: "\u0110\u00e3 c\u00f3 t\u00e0i kho\u1ea3n? \u0110\u0103ng nh\u1eadp", onClick: () => setAuthMode("password") })
      )
    );
  } else {
    body.append(
      el("div", { className: "login-reset-note", text: "Nhập email để nhận OTP và đặt lại mật khẩu." }),
      renderAuthLabeledInput("EMAIL", "fa-regular fa-envelope", "resetEmail", "Nh\u1eadp email \u0111\u1ec3 nh\u1eadn OTP...", "email"),
      renderAuthLabeledInput("M\u00c3 OTP", "fa-solid fa-key", "resetOtp", "Nh\u1eadp m\u00e3 OTP email..."),
      renderAuthLabeledInput("M\u1eacT KH\u1ea8U M\u1edaI", "fa-solid fa-lock", "resetNewPassword", "Nh\u1eadp m\u1eadt kh\u1ea9u m\u1edbi...", "password"),
      el("div", { className: "button-row button-row--split" },
        el("button", { className: "ghost-button login-secondary-btn", type: "button", text: "G\u1eedi OTP email", onClick: () => { void requestEmailResetOtp(); } }),
        el("button", { className: "login-btn", type: "button", text: "\u0110\u1eb6T L\u1ea0I M\u1eacT KH\u1ea8U", onClick: () => { void submitEmailPasswordReset(); } })
      ),
      el("div", { className: "login-helper-row login-helper-row--center" },
        el("button", { className: "login-text-link", type: "button", text: "Quay lại đăng nhập", onClick: () => setAuthMode("password") })
      )
    );
  }

  const messageEl = state.authMessage ? el("div", { className: "login-message", text: state.authMessage }) : null;
  const footerRow = el("div", { className: "login-register-row" });

  if (state.authMode === "register") {
    footerRow.append(
      el("span", { text: "Đã có tài khoản? " }),
      el("button", { className: "login-register-link", type: "button", text: "Đăng nhập", onClick: () => setAuthMode("password") })
    );
  } else if (state.authMode === "forgot") {
    footerRow.append(
      el("span", { text: "Quay lại " }),
      el("button", { className: "login-register-link", type: "button", text: "Đăng nhập bằng mật khẩu", onClick: () => setAuthMode("password") })
    );
  } else {
    footerRow.append(
      el("span", { className: "login-register-copy", text: "Nếu chưa có tài khoản" }),
      el("button", { className: "login-register-link", type: "button", text: "Đăng ký", onClick: () => setAuthMode("register") }),
      el("span", { className: "login-inline-sep", text: "hoặc" }),
      el("button", { className: "login-register-link login-register-link--small", type: "button", text: "Facebook", onClick: () => { void startOAuthLogin("facebook"); } }),
      el("button", { className: "login-register-link login-register-link--small", type: "button", text: "Google", onClick: () => { void startOAuthLogin("google"); } })
    );
  }

  card.append(header, body);
  if (messageEl) card.append(messageEl);
  card.append(footerRow);
  if (state.authMode !== "register" && state.authMode !== "forgot") {
    const demoHint = el("div", { className: "login-demo-hint" });
    demoHint.innerHTML = '<i class="fa-solid fa-circle-info"></i> Demo nhanh: bấm <b>Dùng tài khoản demo</b> để vào thẳng đại sảnh';
    demoHint.addEventListener("click", () => { void useDemoAccount(); });
    card.append(demoHint);
  }
  screen.append(card);
  return screen;
}

function renderAuthLabeledInput(label, iconClass, field, placeholder, type = "text") {
  const section = el("div", { className: "login-section" });
  section.append(el("label", { className: "login-label", text: label }));
  section.append(renderLoginInputWrap(iconClass, field, placeholder, type));
  return section;
}

function renderLoginInputWrap(iconClass, field, placeholder, type = "text") {
  const wrap = el("div", { className: "login-input-wrap" });
  wrap.append(
    el("i", { className: iconClass + " login-input-icon" }),
    el("input", {
      className: "login-input",
      type,
      placeholder,
      value: state.authForm[field] || "",
      onInput: (event) => { state.authForm[field] = event.target.value; }
    })
  );
  return wrap;
}
function renderInput(label, field, placeholder, type = "text") {
  const wrap = el("div", { className: "field" });
  wrap.append(el("label", { text: label, htmlFor: field }));
  const input = el("input", {
    id: field,
    name: field,
    type,
    value: state.authForm[field],
    placeholder
  });
  input.addEventListener("input", (event) => {
    state.authForm[field] = event.target.value;
  });
  wrap.append(input);
  return wrap;
}

function renderGameScreen() {
  if (!state.match.gameState && !state.replay) {
    return renderRoyalLobby();
  }

  return renderBattleScreen();
}

function renderBattleScreen() {
  const shell = el("section", { className: `battle-shell ${getViewModeClass()}` });
  shell.append(
    renderBattleTopbar(),
    el("div", { className: "battle-body" },
      el("div", { className: "battle-arena" },
        renderBattlePlayerCard("top"),
        renderBattleBoardPanel(),
        renderBattlePlayerCard("bottom")
      ),
      renderBattleRightRail()
    ),
    renderBattleActionBar()
  );
  return shell;
}

function renderBattleTopbar() {
  return el("header", { className: "battle-topbar" },
    el("div", { className: "battle-brand", text: "THI\u00caN H\u1ea0 K\u1ef2 V\u01af\u01a0NG" }),
    el("div", { className: "battle-top-icons" },
      el("button", {
        className: `battle-icon-btn ${state.soundEnabled ? "is-active" : "is-muted"}`,
        type: "button",
        title: state.soundEnabled ? "T\u1eaft \u00e2m thanh" : "B\u1eadt \u00e2m thanh",
        onClick: toggleSound
      }, icon(state.soundEnabled ? "fa-solid fa-volume-high" : "fa-solid fa-volume-xmark")),
      el("button", { className: "battle-icon-btn", type: "button", title: "Tr\u1ee3 gi\u00fap" }, icon("fa-regular fa-circle-question")),
      el("button", { className: "battle-icon-btn", type: "button", title: "Thi\u1ebft l\u1eadp" }, icon("fa-solid fa-gear"))
    )
  );
}

function renderBattlePlayerCard(position) {
  const isTop = position === "top";
  const opponent = state.match.opponent || { username: "M\u1eb7c T\u1eedu S\u01b0", elo: 2150, rank: "K\u1ef2 V\u01af\u01a0NG" };
  const me = state.profile || { username: "B\u1ea1ch C\u00f4ng T\u1eed", elo: 2340, rank: "K\u1ef2 TH\u00c1NH" };
  const info = isTop ? opponent : me;
  const botIdentity = isBotIdentity(info);
  const displayName = botIdentity ? "Bot luy\u1ec7n t\u1eadp" : (info?.username || (isTop ? "\u0110\u1ed1i th\u1ee7" : "K\u1ef3 th\u1ee7"));
  const displayRank = info?.rank || (botIdentity ? "Master" : "\u1ea8n danh");
  const displayElo = info?.elo ?? (botIdentity ? 1600 : "?");
  const time = isTop ? "15:00" : state.replay ? "12:45" : state.match.gameState?.currentTurn === state.match.playerColor ? "\u0110\u1ebfn l\u01b0\u1ee3t" : "\u0110ang ch\u1edd";
  const badge = isTop ? "TRUNG T\u00c1" : state.replay ? "REPLAY" : "L\u01af\u1ee2T B\u1ea0N";

  return el("section", { className: `battle-player-card battle-player-card--${position}` },
    el("div", { className: "battle-player-identity" },
      el("div", { className: "battle-player-avatar-wrap" },
        el("span", { className: "battle-player-badge", text: badge }),
        el("div", { className: "battle-player-avatar", text: displayName.slice(0, 1).toUpperCase() })
      ),
      el("div", { className: "battle-player-copy" },
        el("strong", { text: displayName }),
        el("span", { text: `Elo: ${displayElo} (${displayRank})` })
      )
    ),
    el("div", { className: "battle-clock", text: time })
  );
}

function renderBattleBoardPanel() {
  return el("section", { className: "battle-board-panel" },
    renderBoard()
  );
}

function renderBattleRightRail() {
  return el("aside", { className: "battle-side" },
    renderBattleNotationPanel(),
    renderBattleChatPanel()
  );
}

function renderBattleNotationPanel() {
  const panel = el("section", { className: "battle-panel battle-panel--notation" });
  const rows = buildBattleMoveRows();
  panel.append(
    el("div", { className: "battle-panel-head battle-panel-head--accent" },
      el("strong", { text: state.replay ? "K\u1ef3 Ph\u1ed5 Replay" : "K\u1ef3 Ph\u1ed5" }),
      el("span", { className: "battle-panel-chip", text: state.match.roomId ? `Tr\u1eadn ${state.match.roomId.slice(-4)}` : "Tr\u1eadn #420" })
    ),
    el("div", { className: "battle-notation-head" },
      el("span", { text: "#" }),
      el("span", { text: "B\u1ea0N" }),
      el("span", { text: "\u0110\u1ed0I TH\u1ee6" }),
      el("span", { text: "TH\u1edcI GIAN" })
    )
  );

  const list = el("div", { className: "battle-notation-list" });
  if (!rows.length) {
    list.append(el("div", { className: "battle-empty", text: "\u0110ang ch\u1edd n\u01b0\u1edbc \u0111i \u0111\u1ea7u ti\u00ean..." }));
  } else {
    rows.forEach((row, index) => {
      list.append(
        el("div", { className: `battle-notation-row ${index === 1 ? "is-active" : ""}` },
          el("span", { text: `${index + 1}.` }),
          el("strong", { text: row.me || "--" }),
          el("span", { text: row.opp || "--" }),
          el("span", { text: row.time })
        )
      );
    });
  }
  panel.append(list, el("div", { className: "battle-analysis", text: state.replay ? "\u0110ang xem l\u1ea1i th\u1ebf tr\u1eadn..." : "\u0110ang ph\u00e2n t\u00edch th\u1ebf tr\u1eadn..." }));
  return panel;
}

function buildBattleMoveRows() {
  const history = state.match.gameState?.moveHistory || [];
  const rows = [];
  for (let index = 0; index < history.length; index += 2) {
    const meMove = history[index];
    const oppMove = history[index + 1];
    rows.push({
      me: meMove ? `${squareToLabel(meMove.from)} ${squareToLabel(meMove.to)}` : "",
      opp: oppMove ? `${squareToLabel(oppMove.from)} ${squareToLabel(oppMove.to)}` : "",
      time: index === 0 ? "0:12" : index === 2 ? "0:08" : index === 4 ? "0:25" : "0:15"
    });
  }
  return rows.slice(-6);
}

function squareToLabel(square) {
  if (!square) return "--";
  return `${square[0].toUpperCase()}${square.slice(1)}`;
}

function renderBattleChatPanel() {
  const readOnly = state.replay || isSpectatingLive() || !state.match.roomId;
  const opponentName = isBotOpponent()
    ? "Bot luyen tap"
    : (state.match.opponent?.username || "Mac Tuu Su");
  const panel = el("section", { className: "battle-panel battle-panel--chat" },
    el("div", { className: "battle-panel-head" },
      el("div", { className: "battle-panel-title" },
        icon("fa-regular fa-comments"),
        el("strong", { text: "Tro Chuyen" })
      ),
      !readOnly && state.match.opponent?.userId && !isBotOpponent()
        ? el("div", { className: "royal-history-actions" },
            el("button", { className: "ghost-button royal-mini-ghost", type: "button", text: "Bao cao", onClick: () => { void reportOpponent(); } }),
            el("button", { className: "ghost-button royal-mini-ghost", type: "button", text: "Tat chat", onClick: () => { void muteOpponent(); } }),
            el("button", { className: "ghost-button royal-mini-ghost", type: "button", text: "Chan", onClick: () => { void blockOpponent(); } })
          )
        : null
    )
  );
  const stream = el("div", { className: "battle-chat-stream" });
  if (!state.match.chatMessages.length) {
    stream.append(el("div", {
      className: "battle-empty",
      text: readOnly ? "Khong co tin nhan trong che do nay." : "Chua co tin nhan. Hay mo loi truoc."
    }));
  } else {
    state.match.chatMessages.slice(-24).forEach((message) => {
      const isMine = message.userId === state.profile?.userId;
      const isBot = String(message.userId || "").startsWith("bot_") || String(message.username || "").toLowerCase().includes("bot");
      stream.append(
        el("div", { className: `battle-chat-message ${isMine ? "battle-chat-message--me" : "battle-chat-message--other"}` },
          el("div", { className: "battle-chat-headline" },
            el("span", { className: `battle-chat-icon ${isMine ? "battle-chat-icon--me" : isBot ? "battle-chat-icon--bot" : "battle-chat-icon--other"}` },
              icon(isMine ? "fa-solid fa-user" : isBot ? "fa-solid fa-robot" : "fa-regular fa-user")
            ),
            el("span", { className: "battle-chat-author", text: isMine ? "Ban" : (message.username || opponentName) })
          ),
          el("div", { className: "battle-chat-bubble", text: message.text })
        )
      );
    });
  }
  const sendBtn = el("button", {
    className: "battle-send-btn",
    type: "button",
    disabled: readOnly,
    onClick: sendChatMessage
  });
  sendBtn.append(icon("fa-solid fa-paper-plane"));

  panel.append(
    stream,
    el("div", { className: "battle-chat-input" },
      el("input", {
        type: "text",
        placeholder: readOnly ? "Chat chi dung khi dang choi truc tiep..." : "Nhap tin nhan...",
        value: state.match.chatDraft || "",
        disabled: readOnly,
        onInput: (event) => {
          state.match.chatDraft = event.target.value;
        },
        onKeyDown: (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            sendChatMessage();
          }
        }
      }),
      sendBtn
    )
  );
  return panel;
}
function renderBattleActionBar() {
  const bar = el("footer", { className: "battle-actions" });
  const buttons = state.replay
    ? [
        ["Quay l\u1ea1i", () => { resetMatchUi(); render(); }],
        ["Prev", () => stepReplay(-1)],
        ["Next", () => stepReplay(1)],
        ["V\u1ec1 \u0111\u1ea1i s\u1ea3nh", () => { resetMatchUi(); render(); }]
      ]
    : isSpectatingLive()
      ? [
          ["R\u1eddi xem", () => { resetMatchUi(); render(); }],
          ["K\u1ebft n\u1ed1i l\u1ea1i", reconnectSocket],
          ["V\u1ec1 \u0111\u1ea1i s\u1ea3nh", () => { resetMatchUi(); render(); }]
        ]
      : [
          [state.match.drawOfferedByOpponent ? "Ch\u1ea5p nh\u1eadn h\u00f2a" : "C\u1ea7u h\u00f2a", requestDraw],
          ["Xin thua", resignMatch],
          ["K\u1ebft n\u1ed1i l\u1ea1i", reconnectSocket],
          ["\u0110\u1ed5i \u0111\u1ed1i th\u1ee7", () => { cancelMatch(); resetMatchUi(); render(); }]
        ];

  buttons.forEach(([label, handler], index) => {
    bar.append(el("button", {
      className: `battle-action-btn ${index === buttons.length - 1 ? "battle-action-btn--primary" : ""}`,
      type: "button",
      text: label,
      onClick: handler
    }));
  });
  return bar;
}

function setLobbyTab(tab, panel = null) {
  state.lobbyTab = tab;
  if (panel) {
    state.lobbyPanel = panel;
  } else if (tab === "hall") {
    state.lobbyPanel = "command";
  } else if (tab === "ranking") {
    state.lobbyPanel = "ranking";
  } else if (tab === "shop") {
    state.lobbyPanel = "treasury";
  } else if (tab === "help") {
    state.lobbyPanel = "academy";
  }
  render();
}

function getLobbyTabLabel(tab = state.lobbyTab) {
  return {
    hall: "\u0110\u1ea1i S\u1ea3nh",
    shop: "C\u1eeda Ti\u1ec7m",
    ranking: "B\u1ea3ng X\u1ebfp H\u1ea1ng",
    help: "Tr\u1ee3 Gi\u00fap"
  }[tab] || "\u0110\u1ea1i S\u1ea3nh";
}

function getLobbyPanelLabel(panel = state.lobbyPanel) {
  return {
    command: "Trung T\u00e2m Ch\u1ec9 Huy",
    history: "L\u1ecbch S\u1eed \u0110\u1ea5u",
    ranking: "H\u1ea1ng B\u1eadc",
    treasury: "Tr\u00e2n B\u1ea3o C\u00e1c",
    academy: "H\u1ecdc Vi\u1ec7n"
  }[panel] || "Trung T\u00e2m Ch\u1ec9 Huy";
}

function openLobbyDetailModal(payload) {

  state.lobbyDetailModal = payload;
  render();
}

function closeLobbyDetailModal() {
  state.lobbyDetailModal = null;
  render();
}

function getSeasonProgress() {
  const elo = state.profile?.elo || 0;
  const floor = Math.floor(elo / 100) * 100;
  const progress = Math.max(0, Math.min(((elo - floor) / 100) * 100, 100));
  return {
    tier: `MÃ¹a XuÃ¢n ${new Date().getFullYear()}`,
    current: floor,
    next: floor + 100,
    progress: Number(progress.toFixed(0))
  };
}

function getViewModeClass() {
  if (state.replay) return "game-shell--replay";
  if (isSpectatingLive()) return "game-shell--spectate";
  if (state.match.gameState) return "game-shell--playing";
  return "game-shell--lobby";
}

function isSpectatingLive() {
  return Boolean(state.match.gameState && !state.match.playerColor && !state.replay);
}

function getExperienceLabel() {
  if (state.replay) return "Replay Room";
  if (isSpectatingLive()) return "Live Spectate";
  if (state.match.gameState) return "Battle Table";
  return "Lobby Hall";
}

function renderExperienceHero() {
  const gameState = state.match.gameState;
  const hero = el("section", { className: "experience-hero" });
  const title = state.replay
    ? `Replay ${state.replay.matchId}`
    : isSpectatingLive()
      ? `Dang quan sat ${state.match.roomId || "tran live"}`
      : state.match.roomId
        ? `Tran ${state.match.roomId}`
        : "Sanh choi Co Tuong";
  const subtitle = state.replay
    ? "Xem lai tung nuoc di, theo doi timeline va chuyen khung hinh nhu mot ban tin tran dau."
    : isSpectatingLive()
      ? "Ban dang o che do khan gia. Ban co the theo doi van dau ma khong tac dong vao ban co."
      : state.match.gameState
        ? "Backend authoritative dang dieu phoi toan bo room, luot di va ket qua tran dau."
        : "Chon queue phu hop, xem tran live, hoac mo replay de phan tich van dau gan day.";

  const badgeRow = el("div", { className: "badge-row" },
    renderBadge(getExperienceLabel(), "hero"),
    renderBadge((state.match.gameState ? state.matchmakingMode : "lobby").toUpperCase(), state.match.gameState ? state.matchmakingMode : "neutral"),
    renderBadge(state.socketStatus.toUpperCase(), state.socketStatus),
    gameState ? renderBadge(`TURN ${formatColor(gameState.currentTurn).toUpperCase()}`, gameState.currentTurn) : null,
    state.replay ? renderBadge(`PLY ${state.replay.index}/${Math.max(state.replay.frames.length - 1, 0)}`, "replay") : null
  );

  const meta = el("div", { className: "experience-meta" },
    renderHeroStat("Phong", state.match.roomId || "Chua co"),
    renderHeroStat("Doi thu", state.match.opponent?.username || (isSpectatingLive() ? "2 ky thu" : "Dang cho")),
    renderHeroStat("Trang thai", gameState?.status || state.lobbyStatus),
    renderHeroStat("Che do", state.replay ? "Replay" : isSpectatingLive() ? "Spectate" : state.match.playerColor ? formatColor(state.match.playerColor) : "Lobby")
  );

  hero.append(
    badgeRow,
    el("div", { className: "experience-copy" },
      el("h2", { className: "experience-title", text: title }),
      el("p", { className: "experience-subtitle", text: subtitle })
    ),
    meta
  );
  return hero;
}

function renderHeroStat(label, value) {
  return el("div", { className: "hero-stat" },
    el("strong", { text: label }),
    el("span", { text: value })
  );
}

function renderBoardStage() {
  const boardCard = el("div", { className: `panel board-card ${state.replay ? "board-card--replay" : isSpectatingLive() ? "board-card--spectate" : ""}` });
  boardCard.append(
    el("div", { className: "board-topline" },
      el("div", { className: "board-topline-copy" },
        el("p", { className: "board-kicker", text: state.replay ? "Replay Timeline" : isSpectatingLive() ? "Live Broadcast" : state.match.gameState ? "Authoritative Room" : "Ready Room" }),
        el("h2", { text: state.match.gameState ? "Phong dau" : "Sanh choi" })
      ),
      el("div", { className: "badge-row" },
        renderBadge(`Socket ${state.socketStatus}`, state.socketStatus),
        state.match.roomId ? renderBadge(state.match.roomId, "room") : null,
        state.replay ? renderBadge("REPLAY", "replay") : isSpectatingLive() ? renderBadge("LIVE", "live") : null
      )
    )
  );

  if (state.match.gameState) {
    boardCard.append(renderStageBanner(), renderRiver(), renderBoard());
  } else {
    boardCard.append(
      el("div", { className: "banner banner--hero", text: state.lobbyStatus }),
      el("p", {
        className: "helper-text",
        text: "Bam tim tran de ghep nguoi choi that, hoac bam danh voi bot de tao phong bot tren server."
      })
    );
  }

  return boardCard;
}

function renderStageBanner() {
  return el("div", { className: "stage-banner" },
    el("div", { className: "stage-banner-copy" },
      el("strong", { text: state.replay ? "Replay feed" : isSpectatingLive() ? "Spectate feed" : "Tran truc tiep" }),
      el("span", { text: buildMatchBanner(state.match.gameState) })
    ),
    el("div", { className: "badge-row" },
      state.replay ? renderBadge("READ ONLY", "replay") : null,
      isSpectatingLive() ? renderBadge("SPECTATOR", "live") : null,
      state.match.playerColor ? renderBadge(`BAN ${formatColor(state.match.playerColor).toUpperCase()}`, state.match.playerColor) : null
    )
  );
}

function renderBadge(text, tone = "neutral") {
  const safeTone = ["hero", "room", "neutral", "ranked", "casual", "red", "black", "live", "online", "replay", "reconnecting", "offline"].includes(tone)
    ? tone
    : "neutral";
  return el("span", { className: `ui-badge ui-badge--${safeTone}`, text });
}

function renderProfilePanel() {
  return el(
    "div",
    { className: "panel" },
    el("h3", { text: "Nguoi choi" }),
    renderMetaBox("Tai khoan", state.profile.username),
    renderMetaBox("Rank", `${state.profile.rank} (${state.profile.elo})`),
    renderMetaBox(
      "Thanh tich",
      `${state.profile.stats.wins}W - ${state.profile.stats.losses}L - ${state.profile.stats.draws}D`
    ),
    renderMetaBox("Coin", String(state.profile.coins)),
    el(
      "div",
      { className: "button-row" },
      el("button", {
        className: "button",
        type: "button",
        text: "Tim casual",
        onClick: () => findMatch("casual")
      }),
      el("button", {
        className: "ghost-button",
        type: "button",
        text: "Tim ranked",
        onClick: () => findMatch("ranked")
      }),
      el("button", {
        className: "ghost-button",
        type: "button",
        text: "??nh v?i bot",
        onClick: playWithBot
      }),
      el("button", {
        className: "ghost-button",
        type: "button",
        text: "Huy tim tran",
        onClick: cancelMatch
      }),
      el("button", {
        className: "ghost-button",
        type: "button",
        text: "Dang xuat",
        onClick: () => { void logout({ rerender: true }); }
      }),
      el("button", {
        className: "ghost-button",
        type: "button",
        text: "Ket noi lai",
        onClick: reconnectSocket
      }),
      el("button", {
        className: "ghost-button",
        type: "button",
        text: "Xin hoa",
        onClick: requestDraw
      }),
      el("button", {
        className: "ghost-button",
        type: "button",
        text: "Tu choi hoa",
        onClick: rejectDraw
      }),
      el("button", {
        className: "ghost-button",
        type: "button",
        text: "Dau hang",
        onClick: resignMatch
      })
    )
  );
}

function renderMatchPanel() {
  const gameState = state.match.gameState;
  return el(
    "div",
    { className: "panel" },
    el("h3", { text: "Trang thai tran" }),
    el(
      "div",
      { className: "meta-grid" },
      renderMetaBox("Backend", stripProtocol(state.session.backendUrl)),
      renderMetaBox("Phong", state.match.roomId || "Chua co"),
      renderMetaBox("Mau quan", state.match.playerColor ? formatColor(state.match.playerColor) : "Chua xep"),
      renderMetaBox("Doi thu", state.match.opponent?.username || "Dang cho"),
      renderMetaBox("Queue", state.matchmakingMode),
      renderMetaBox(
        "Luot hien tai",
        gameState ? formatColor(gameState.currentTurn) : "Chua bat dau"
      ),
      renderMetaBox("Trang thai", gameState ? gameState.status : state.lobbyStatus),
      renderMetaBox("Socket", state.socketStatus)
    ),
    state.match.gameState
      ? el("div", {
          className: "banner",
          text: buildMatchBanner(gameState)
        })
      : null
  );
}

function renderDiscoverPanel() {
  const panel = el("div", { className: "panel discover-panel" });
  panel.append(
    el("div", { className: "split" },
      el("h3", { text: "Arena Feed" }),
      el("button", {
        className: "ghost-button",
        type: "button",
        text: "Tai sanh",
        onClick: () => { void fetchLobbyData(); }
      })
    )
  );

  const liveList = el("div", { className: "feed-list" });
  if (!state.liveMatches.length) {
    liveList.append(el("div", { className: "move-item", text: "Chua co tran live nao." }));
  } else {
    state.liveMatches.slice(0, 4).forEach((match) => {
      liveList.append(
        el("div", { className: "feed-card" },
          el("div", { className: "feed-card-copy" },
            el("div", { className: "badge-row" },
              renderBadge(match.mode.toUpperCase(), match.mode),
              renderBadge("LIVE", "live")
            ),
            el("strong", { text: match.players.map((player) => player.username).join(" vs ") }),
            el("div", { className: "helper-text", text: `${match.moveCount} nuoc di | Luot ${formatColor(match.currentTurn)}` })
          ),
          el("button", {
            className: "ghost-button",
            type: "button",
            text: "Xem",
            onClick: () => spectateRoom(match.roomId)
          })
        )
      );
    });
  }
  panel.append(el("h4", { text: "Tran live" }), liveList);

  const matchList = el("div", { className: "feed-list" });
  const recentMatches = state.profile?.recentMatches || [];
  if (!recentMatches.length) {
    matchList.append(el("div", { className: "move-item", text: "Chua co lich su tran." }));
  } else {
    recentMatches.slice(0, 4).forEach((match) => {
      matchList.append(
        el("div", { className: "feed-card" },
          el("div", { className: "feed-card-copy" },
            el("div", { className: "badge-row" },
              renderBadge(match.isBotMatch ? "BOT" : "PVP", match.isBotMatch ? "live" : "room"),
              renderBadge((match.resultType || "done").toUpperCase(), "replay")
            ),
            el("strong", { text: match.matchId }),
            el("div", { className: "helper-text", text: `Ket qua: ${match.resultType}` })
          ),
          el("button", {
            className: "ghost-button",
            type: "button",
            text: "Replay",
            onClick: () => { void openReplay(match.matchId); }
          })
        )
      );
    });
  }
  panel.append(el("h4", { text: "Replay" }), matchList);

  const leaderboard = el("div", { className: "feed-list" });
  if (!state.leaderboard.length) {
    leaderboard.append(el("div", { className: "move-item", text: "Chua co bxh." }));
  } else {
    state.leaderboard.slice(0, 5).forEach((entry, index) => {
      leaderboard.append(
        el("div", { className: "leader-card" },
          el("div", { className: "leader-rank", text: `#${index + 1}` }),
          el("div", { className: "leader-copy" },
            el("strong", { text: entry.username }),
            el("div", { className: "helper-text", text: `${entry.rank} - ${entry.elo} Elo` })
          )
        )
      );
    });
  }
  panel.append(el("h4", { text: "Bang xep hang" }), leaderboard);
  return panel;
}

function renderRoyalLobby() {
  const shell = el("section", { className: "royal-lobby" });
  shell.append(renderRoyalTopbar(), renderRoyalBody(), renderRoyalStartDock());
  return shell;
}

function renderRoyalTopbar() {
  const nav = el("header", { className: "royal-topbar" });
  const brand = el("div", { className: "royal-brand" },
    el("span", { text: "\u0054\u0048\u0049\u00ca\u004e\u0020\u0048\u1ea0" }),
    el("strong", { text: "\u004b\u1ef2\u0020\u0056\u01af\u01a0\u004e\u0047" })
  );

  const tabs = el("nav", { className: "royal-tabs" });
  [
    ["hall", "\u0110\u1ea1i S\u1ea3nh"],
    ["shop", "C\u1eeda Ti\u1ec7m"],
    ["ranking", "B\u1ea3ng X\u1ebfp H\u1ea1ng"],
    ["help", "Tr\u1ee3 Gi\u00fap"]
  ].forEach(([tab, label]) => {
    tabs.append(el("button", {
      className: `royal-tab ${state.lobbyTab === tab ? "is-active" : ""}`,
      type: "button",
      text: label,
      onClick: () => setLobbyTab(tab)
    }));
  });

  const actions = el("div", { className: "royal-top-actions" },
    el("button", { className: "royal-icon-btn", type: "button", title: "Th\u00f4ng b\u00e1o" }, icon("fa-regular fa-bell")),
    el("button", { className: "royal-icon-btn", type: "button", title: "T\u1ea3i s\u1ea3nh", onClick: () => { void fetchLobbyData(); } }, icon("fa-solid fa-rotate-right")),
    el("button", { className: "royal-icon-btn", type: "button", title: "\u0110\u0103ng xu\u1ea5t", onClick: () => { void logout({ rerender: true }); } }, icon("fa-solid fa-right-from-bracket"))
  );

  nav.append(brand, tabs, actions);
  return nav;
}

function renderRoyalBody() {
  const body = el("div", { className: "royal-body" });
  body.append(renderRoyalSidebar(), renderRoyalCenter(), renderRoyalAside());
  return body;
}

function renderRoyalSidebar() {
  const sidebar = el("aside", { className: "royal-sidebar" });
  const profile = state.profile || { username: "Commander", rank: "Grandmaster", elo: 0, coins: 0, stats: { wins: 0, losses: 0, draws: 0 } };
  const avatarLetter = (profile.username || "C").slice(0, 1).toUpperCase();

  sidebar.append(
    el("div", { className: "royal-profile" },
      el("div", { className: "royal-avatar", text: avatarLetter }),
      el("div", { className: "royal-profile-copy" },
        el("strong", { text: profile.username }),
        el("span", { text: `Rank: ${profile.rank}` }),
        el("span", { text: `Elo ${profile.elo}` })
      )
    )
  );

  const menu = el("div", { className: "royal-menu" });
  const menuItems = [
    ["command", "fa-solid fa-chess-rook", "Trung Tâm Chỉ Huy", "hall"],
    ["history", "fa-solid fa-clock-rotate-left", "Lịch Sử Đấu", "hall"],
    ["ranking", "fa-solid fa-trophy", "Hạng Bậc", "ranking"],
    ["treasury", "fa-solid fa-store", "Trân Bảo Các", "shop"],
    ["academy", "fa-solid fa-graduation-cap", "Học Viện", "help"]
  ];
  if (profile.role === "admin") {
    menuItems.push(["ops", "fa-solid fa-shield-halved", "Điều Phối", "hall"]);
  }
  menuItems.forEach(([panel, iconClass, label, tab]) => {
    menu.append(
      el("button", {
        className: `royal-menu-item ${state.lobbyPanel === panel ? "is-active" : ""}`,
        type: "button",
        onClick: () => setLobbyTab(tab, panel)
      },
        icon(iconClass),
        el("span", { text: label })
      )
    );
  });
  sidebar.append(menu);
  return sidebar;
}

function renderRoyalCenter() {
  const center = el("main", { className: "royal-center" });
  const profile = state.profile || { username: "K\u1ef3 Th\u1ee7", rank: "Jade Dragon", elo: 0, coins: 0, stats: { wins: 0, losses: 0, draws: 0 } };
  const totalGames = profile.stats.wins + profile.stats.losses + profile.stats.draws;
  const winRate = totalGames ? `${((profile.stats.wins / totalGames) * 100).toFixed(1)}%` : "0%";
  const subtitleMap = {
    hall: "S\u1eb5n s\u00e0ng \u0111i\u1ec1u binh, ch\u1ecdn ch\u1ebf \u0111\u1ed9 ph\u00f9 h\u1ee3p v\u00e0 lao v\u00e0o m\u1ed9t v\u00e1n c\u1edd tr\u1ef1c tuy\u1ebfn.",
    shop: "Kho v\u1eadt ph\u1ea9m ho\u00e0ng gia \u0111ang m\u1edf. Xem g\u00f3i skin, t\u00e0i nguy\u00ean v\u00e0 \u0111\u1eb7c quy\u1ec1n n\u1ed5i b\u1eadt.",
    ranking: "Theo d\u00f5i qu\u00e1n qu\u00e2n, th\u1ee9 h\u1ea1ng Elo v\u00e0 c\u00e1c tr\u1eadn \u0111\u1ea5u \u0111ang t\u1ea1o s\u00f3ng trong \u0111\u1ea1i s\u1ea3nh.",
    help: "Kho h\u01b0\u1edbng d\u1eabn cho t\u00e2n th\u1ee7 l\u1eabn k\u1ef3 th\u1ee7 l\u00e2u n\u0103m: khai cu\u1ed9c, m\u1eb9o chi\u1ebfn thu\u1eadt v\u00e0 l\u1ed9 tr\u00ecnh leo rank."
  };

  center.append(
    el("section", { className: "royal-welcome" },
      el("p", { className: "royal-welcome-tag", text: `${profile.username.toUpperCase()} MINH NGUY\u1ec6T` }),
      el("h1", { className: "royal-welcome-title", text: `${getLobbyTabLabel()} cho K\u1ef3 th\u1ee7` }),
      el("div", { className: "royal-welcome-meta" },
        el("span", { className: "royal-rank-chip", text: `Rank: ${profile.rank}` }),
        el("span", { className: "royal-quote", text: subtitleMap[state.lobbyTab] })
      )
    )
  );

  if (state.lobbyTab === "hall") {
    center.append(renderRoyalBattleBanner());
  }

  center.append(renderRoyalCenterContent());
  center.append(
    el("section", { className: "royal-stats-grid" },
      renderRoyalStatCard("C\u1ea5p b\u1eadc", String(profile.elo), "fa-solid fa-medal"),
      renderRoyalStatCard("V\u00e0ng hi\u1ec7n c\u00f3", String(profile.coins), "fa-solid fa-coins"),
      renderRoyalStatCard("T\u1ec9 l\u1ec7 th\u1eafng", winRate, "fa-solid fa-arrow-trend-up")
    )
  );
  return center;
}

function renderRoyalCenterContent() {
  const panel = el("section", { className: "royal-content-panel" });
  panel.append(
    el("div", { className: "royal-content-head" },
      el("div", {},
        el("p", { className: "royal-section-kicker", text: getLobbyTabLabel() }),
        el("h2", { className: "royal-content-title", text: getLobbyPanelLabel() })
      ),
      el("div", { className: "badge-row" },
        renderBadge(state.socketStatus.toUpperCase(), state.socketStatus),
        renderBadge(`${state.liveMatches.length} LIVE`, "live"),
        renderBadge(`${(state.profile?.recentMatches || []).length} REPLAY`, "replay")
      )
    )
  );

  if (state.lobbyPanel === "history") {
    panel.append(renderRoyalHistoryList());
  } else if (state.lobbyPanel === "ranking") {
    panel.append(renderRoyalRankingTable());
  } else if (state.lobbyPanel === "treasury") {
    panel.append(renderRoyalShopPanel());
  } else if (state.lobbyPanel === "academy") {
    panel.append(renderRoyalAcademyGrid());
  } else if (state.lobbyPanel === "ops") {
    panel.append(renderRoyalOpsPanel());
  } else {
    panel.append(renderRoyalCommandGrid());
  }

  return panel;
}

function renderRoyalCommandGrid() {
  const grid = el("div", { className: "royal-command-grid" });
  const cards = [
    ["fa-solid fa-bolt", "Gh\u00e9p tr\u1eadn nhanh", "T\u00ecm m\u1ed9t \u0111\u1ed1i th\u1ee7 ph\u00f9 h\u1ee3p v\u00e0 b\u1eaft \u0111\u1ea7u v\u00e1n c\u1edd ngay.", "V\u00e0o tr\u1eadn", () => findMatch("casual")],
    ["fa-solid fa-trophy", "\u0110\u1ea5u x\u1ebfp h\u1ea1ng", "\u01afu ti\u00ean h\u00e0ng \u0111\u1ee3i Elo \u0111\u1ec3 leo b\u1eadc v\u00e0 s\u0103n huy hi\u1ec7u.", "Ch\u01a1i ranked", () => findMatch("ranked")],
    ["fa-solid fa-robot", "\u0110\u1ea5u luy\u1ec7n t\u1eadp", "T\u1ea1o ph\u00f2ng v\u1edbi bot minimax \u0111\u1ec3 th\u1eed khai cu\u1ed9c v\u00e0 th\u1ebf c\u1edd.", "\u0110\u00e1nh v\u1edbi bot", playWithBot],
    ["fa-solid fa-eye", "Kh\u00e1n chi\u1ebfn live", "Theo d\u00f5i c\u00e1c tr\u1eadn \u0111ang di\u1ec5n ra v\u00e0 h\u1ecdc c\u00e1ch \u0111i\u1ec1u binh.", state.liveMatches[0] ? "Xem tr\u1eadn" : "Ch\u01b0a c\u00f3 tr\u1eadn", state.liveMatches[0] ? () => spectateRoom(state.liveMatches[0].roomId) : null]
  ];

  cards.forEach(([iconClass, title, body, cta, action]) => {
    grid.append(
      el("article", { className: "royal-action-card" },
        icon(iconClass),
        el("strong", { text: title }),
        el("p", { text: body }),
        el("button", {
          className: "royal-inline-btn royal-action-link",
          type: "button",
          text: cta,
          disabled: !action,
          onClick: action || undefined
        })
      )
    );
  });
  return grid;
}

function renderRoyalHistoryList() {
  const list = el("div", { className: "royal-history-list" });
  const matches = state.profile?.recentMatches || [];
  if (!matches.length) {
    list.append(el("div", { className: "royal-empty-state", text: "Ch\u01b0a c\u00f3 l\u1ecbch s\u1eed tr\u1eadn \u0111\u1ec3 hi\u1ec3n th\u1ecb." }));
    return list;
  }

  matches.slice(0, 6).reverse().forEach((match, index) => {
    const title = getHistoryTitle(match, index);
    const summary = getHistorySummary(match);
    const modeLabel = match.isBotMatch ? "Tr\u1eadn v\u1edbi bot" : "Tr\u1eadn PvP";
    const startedText = formatMatchDateTime(match.startedAt || match.createdAt) || "Ch\u01b0a l\u01b0u";
    const endedText = formatMatchDateTime(match.endedAt || match.createdAt) || "Ch\u01b0a l\u01b0u";
    list.append(
      el("article", { className: "royal-history-item" },
        el("div", { className: "royal-history-copy" },
          el("strong", { text: title }),
          el("span", { text: summary }),
          el("span", { text: modeLabel }),
          el("span", { text: `B\u1eaft \u0111\u1ea7u: ${startedText}` }),
          el("span", { text: `K\u1ebft th\u00fac: ${endedText}` })
        ),
        el("button", { className: "ghost-button royal-mini-ghost", type: "button", text: "M\u1edf replay", onClick: () => { void openReplay(match.matchId); } })
      )
    );
  });
  return list;
}

function getCheckAlertText() {
  const gameState = state.match.gameState;
  if (!gameState || gameState.status === "finished") return "";
  return gameState.inCheck ? "Chi\u1ebfu t\u01b0\u1edbng" : "";
}

function shouldShowCheckFlash() {
  return Boolean(state.match.checkFlashUntil && Date.now() < state.match.checkFlashUntil);
}

function triggerCheckFlash() {
  state.match.checkFlashUntil = Date.now() + 1400;
  window.clearTimeout(triggerCheckFlash.timeoutId);
  triggerCheckFlash.timeoutId = window.setTimeout(() => {
    if (Date.now() >= state.match.checkFlashUntil) {
      state.match.checkFlashUntil = 0;
      render();
    }
  }, 1450);
}

function getHistoryTitle(match, index = 0) {
  const modeLabel = match.isBotMatch ? "Tr\u1eadn v\u1edbi bot" : "Tr\u1eadn \u0111\u1ea5u PvP";
  return modeLabel + " #" + (index + 1);
}

function getHistorySummary(match) {
  const myUserId = state.profile?.userId;
  const myColor = match.redUserId === myUserId ? "red" : match.blackUserId === myUserId ? "black" : null;
  const didWin = myColor ? match.winnerColor === myColor : false;
  const didDraw = match.winnerColor == null;
  switch (match.resultType) {
    case "checkmate":
      return didDraw ? "K\u1ebft qu\u1ea3: h\u00f2a" : didWin ? "K\u1ebft qu\u1ea3: b\u1ea1n th\u1eafng do chi\u1ebfu b\u00ed" : "K\u1ebft qu\u1ea3: b\u1ea1n thua do b\u1ecb chi\u1ebfu b\u00ed";
    case "stalemate":
      return didDraw ? "K\u1ebft qu\u1ea3: h\u00f2a" : didWin ? "K\u1ebft qu\u1ea3: b\u1ea1n th\u1eafng do \u0111\u1ed1i th\u1ee7 h\u1ebft n\u01b0\u1edbc \u0111i" : "K\u1ebft qu\u1ea3: b\u1ea1n thua do h\u1ebft n\u01b0\u1edbc \u0111i";
    case "resign":
      return didDraw ? "K\u1ebft qu\u1ea3: h\u00f2a" : didWin ? "K\u1ebft qu\u1ea3: b\u1ea1n th\u1eafng do \u0111\u1ed1i th\u1ee7 xin thua" : "K\u1ebft qu\u1ea3: b\u1ea1n thua do xin thua";
    case "draw_agreement":
      return "K\u1ebft qu\u1ea3: h\u00f2a th\u1ecfa thu\u1eadn";
    case "repetition":
      return "K\u1ebft qu\u1ea3: h\u00f2a do l\u1eb7p l\u1ea1i th\u1ebf c\u1edd";
    case "disconnect_forfeit":
      return didDraw ? "K\u1ebft qu\u1ea3: h\u00f2a" : didWin ? "K\u1ebft qu\u1ea3: b\u1ea1n th\u1eafng do \u0111\u1ed1i th\u1ee7 m\u1ea5t k\u1ebft n\u1ed1i" : "K\u1ebft qu\u1ea3: b\u1ea1n thua do m\u1ea5t k\u1ebft n\u1ed1i";
    default:
      return "K\u1ebft qu\u1ea3: ho\u00e0n t\u1ea5t";
  }
}

function formatMatchDateTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  });
}
function renderRoyalRankingTable() {
  const season = getSeasonProgress();
  const table = el("div", { className: "royal-ranking-table" });
  table.append(
    el("section", { className: "royal-season-card" },
      el("div", { className: "royal-season-head" },
        el("div", {},
          el("span", { className: "royal-season-kicker", text: season.tier }),
          el("strong", { className: "royal-season-title", text: "Ti\u1ebfn \u0110\u1ed9 M\u00f9a Gi\u1ea3i" })
        ),
        el("span", { className: "royal-season-badge", text: `${season.progress}%` })
      ),
      el("div", { className: "royal-season-bar" },
        el("span", { className: "royal-season-fill" })
      ),
      el("div", { className: "royal-season-meta" },
        el("span", { text: `Hi\u1ec7n t\u1ea1i ${season.current} Elo` }),
        el("span", { text: `M\u1ed1c k\u1ebf ${season.next} Elo` })
      ),
      el("div", { className: "royal-tier-track" },
        renderRoyalTierReward("1000", "Khung \u0111\u1ed3ng", season.current >= 1000),
        renderRoyalTierReward("1200", "V\u00e9 quan chi\u1ebfn", season.current >= 1200),
        renderRoyalTierReward("1400", "Huy hi\u1ec7u m\u00f9a", season.current >= 1400)
      )
    )
  );
  table.querySelector(".royal-season-fill").style.width = `${season.progress}%`;

  if (!state.leaderboard.length) {
    table.append(el("div", { className: "royal-empty-state", text: "B\u1ea3ng x\u1ebfp h\u1ea1ng \u0111ang \u0111\u01b0\u1ee3c c\u1eadp nh\u1eadt." }));
    return table;
  }

  state.leaderboard.slice(0, 8).forEach((entry, index) => {
    const live = state.liveMatches.find((match) => match.players.some((player) => player.username === entry.username));
    table.append(
      el("article", { className: `royal-ranking-row royal-ranking-row--${index < 3 ? "elite" : "standard"}` },
        renderRoyalPodium(index),
        el("div", { className: "royal-ranking-copy" },
          el("strong", { text: entry.username }),
          el("span", { text: `${entry.rank} - ${entry.elo} Elo` }),
          el("div", { className: "royal-ranking-tags" },
            renderBadge(index < 3 ? "TOP" : "RANK", index < 3 ? "hero" : "neutral"),
            live ? renderBadge("LIVE", "live") : renderBadge("\u1ed4n \u0111\u1ecbnh", "room")
          )
        ),
        el("div", { className: "royal-ranking-actions" },
          el("button", {
            className: "royal-inline-btn",
            type: "button",
            text: live ? "Quan s\u00e1t" : "Chi ti\u1ebft",
            onClick: () => {
              if (live) {
                spectateRoom(live.roomId);
                return;
              }
              openLobbyDetailModal({
                title: entry.username,
                eyebrow: "H\u1ed3 s\u01a1 x\u1ebfp h\u1ea1ng",
                accent: `${entry.rank} - ${entry.elo} Elo`,
                description: `${entry.username} hi\u1ec7n \u0111\u1ee9ng #${index + 1} tr\u00ean b\u1ea3ng v\u00e0ng. Theo d\u00f5i phong \u0111\u1ed9, s\u1ed1 Elo v\u00e0 chu\u1ea9n b\u1ecb th\u00e1ch \u0111\u1ea5u khi c\u00f3 tr\u1eadn live.`,
                stats: [
                  ["Th\u1ee9 h\u1ea1ng", `#${index + 1}`],
                  ["Danh hi\u1ec7u", entry.rank],
                  ["Elo", String(entry.elo)]
                ],
                artClass: `royal-detail-art--rank-${Math.min(index + 1, 3)}`,
                iconClass: index === 0 ? "fa-solid fa-crown" : index === 1 ? "fa-solid fa-medal" : "fa-solid fa-shield",
                actions: live ? [{ label: "Quan s\u00e1t tr\u1eadn live", onClick: () => spectateRoom(live.roomId) }] : []
              });
            }
          }),
          el("button", {
            className: "ghost-button royal-mini-ghost",
            type: "button",
            text: "Xem h\u1ed3 s\u01a1",
            onClick: () => openLobbyDetailModal({
              title: entry.username,
              eyebrow: "K\u1ef3 th\u1ee7 n\u1ed5i b\u1eadt",
              accent: `${entry.rank} - M\u00f9a ${new Date().getFullYear()}`,
              description: `T\u00e2m \u0111i\u1ec3m c\u1ee7a \u0111\u1ea1i s\u1ea3nh v\u1edbi ${entry.elo} Elo. \u0110\u00e2y l\u00e0 h\u1ed3 s\u01a1 tr\u01b0ng b\u00e0y nhanh \u0111\u1ec3 ng\u01b0\u1eddi ch\u01a1i tham kh\u1ea3o ngay trong b\u1ea3ng x\u1ebfp h\u1ea1ng.`,
              stats: [
                ["Th\u1ee9 h\u1ea1ng", `#${index + 1}`],
                ["Rank", entry.rank],
                ["Phong \u0111\u1ed9", index < 3 ? "R\u1ea5t cao" : "\u1ed4n \u0111\u1ecbnh"]
              ],
              artClass: `royal-detail-art--rank-${Math.min(index + 1, 3)}`,
              iconClass: index === 0 ? "fa-solid fa-crown" : index === 1 ? "fa-solid fa-medal" : "fa-solid fa-shield",
              actions: live ? [{ label: "Quan s\u00e1t ngay", onClick: () => spectateRoom(live.roomId) }] : []
            })
          })
        )
      )
    );
  });
  return table;
}

function renderRoyalTierReward(tier, reward, unlocked) {
  return el("div", { className: `royal-tier-reward ${unlocked ? "is-unlocked" : ""}` },
    el("strong", { text: tier }),
    el("span", { text: reward })
  );
}

function renderRoyalShopPanel() {
  return el("div", { className: "royal-shop-panel" },
    renderRoyalTreasuryGrid(),
    renderRoyalTransactionPanel()
  );
}

function renderRoyalTreasuryGrid() {
  const grid = el("div", { className: "royal-shop-grid" });
  const catalog = state.shopCatalog.length
    ? state.shopCatalog
    : [
        { itemId: "skin_phoenix", title: "Goi Phuong Hoang", description: "Trang phuc hoang kim cho ban co va quan co do.", price: 1200, artClass: "royal-shop-card--phoenix", rarity: "Huyen thoai", category: "skin" },
        { itemId: "skin_jade", title: "Ban Co Ngoc", description: "Mat ban moi voi khung ngoc va hieu ung nuoc di.", price: 850, artClass: "royal-shop-card--jade", rarity: "Suu tam", category: "skin" },
        { itemId: "sigil_honor", title: "An Danh Du", description: "Mo khoa bieu tuong ho so va vien rank dac biet.", price: 450, artClass: "royal-shop-card--sigil", rarity: "Tien ich", category: "profile" },
        { itemId: "effect_ember", title: "Hieu Ung Hoa Ky", description: "Bo hieu ung nuoc di va chieu tuong chu de lua.", price: 620, artClass: "royal-shop-card--ember", rarity: "Hieu ung", category: "effect" }
      ];

  catalog.forEach((item) => {
    const owned = Boolean(item.owned);
    const equipped = Boolean(item.equipped);
    const actionLabel = equipped ? "Dang dung" : owned ? "Trang bi" : "Mua ngay";
    grid.append(
      el("article", { className: `royal-shop-card ${item.artClass || "royal-shop-card--phoenix"}` },
        el("div", { className: "royal-shop-art" },
          icon(getShopIcon(item.category)),
          el("span", { className: "royal-shop-tag", text: item.rarity || item.category || "Vat pham" })
        ),
        el("strong", { text: item.title }),
        el("p", { text: item.description }),
        el("div", { className: "royal-shop-footer" },
          el("span", { className: "royal-price", text: `${formatNumber(item.price || 0)} vang` }),
          el("button", {
            className: "ghost-button royal-mini-ghost",
            type: "button",
            text: "Chi tiet",
            onClick: () => openLobbyDetailModal({
              title: item.title,
              eyebrow: "Tran Bao Cac",
              accent: `${item.rarity || item.category || "Vat pham"} - ${formatNumber(item.price || 0)} vang`,
              description: item.description,
              artClass: `${item.artClass || "royal-shop-card--phoenix"} royal-detail-art--shop`,
              iconClass: getShopIcon(item.category),
              stats: [
                ["Gia", `${formatNumber(item.price || 0)} vang`],
                ["Loai", item.category || "Vat pham"],
                ["Tinh trang", equipped ? "Dang trang bi" : owned ? "Da so huu" : "Co the mua"]
              ],
              actions: equipped
                ? []
                : owned
                  ? [{ label: "Trang bi", onClick: () => { void equipShopItem(item.itemId); } }]
                  : [{ label: "Mua ngay", onClick: () => { void purchaseShopItem(item.itemId); } }]
            })
          }),
          el("button", {
            className: "royal-inline-btn",
            type: "button",
            text: actionLabel,
            disabled: equipped,
            onClick: equipped ? undefined : owned ? () => { void equipShopItem(item.itemId); } : () => { void purchaseShopItem(item.itemId); }
          })
        )
      )
    );
  });
  return grid;
}

function renderRoyalTransactionPanel() {
  const section = el("section", { className: "royal-transactions" },
    el("div", { className: "royal-content-head" },
      el("div", {},
        el("p", { className: "royal-section-kicker", text: "Giao dich" }),
        el("h3", { className: "royal-content-title", text: "Lich su vat pham" })
      ),
      el("button", { className: "ghost-button royal-mini-ghost", type: "button", text: "Tai lai", onClick: () => { void fetchShopTransactions(); } })
    )
  );
  const list = el("div", { className: "royal-history-list" });
  if (!state.shopTransactions.length) {
    list.append(el("div", { className: "royal-empty-state", text: "Chua co giao dich nao trong Tran Bao Cac." }));
  } else {
    state.shopTransactions.forEach((entry) => {
      list.append(
        el("article", { className: "royal-history-item" },
          el("div", { className: "royal-history-copy" },
            el("strong", { text: `${translateTransactionType(entry.transactionType)}: ${entry.itemId}` }),
            el("span", { text: entry.price ? `Chi phi: ${formatNumber(entry.price)} vang` : "Khong ton phi" }),
            el("span", { text: `Thoi gian: ${formatMatchDateTime(entry.createdAt) || "Khong ro"}` })
          )
        )
      );
    });
  }
  section.append(list);
  return section;
}

function renderRoyalOpsPanel() {
  const wrap = el("div", { className: "royal-ops-grid" });
  wrap.append(renderRoyalReportList(), renderRoyalAuditList(), renderRoyalEmailOpsCard());
  return wrap;
}

function renderRoyalReportList() {
  const section = el("section", { className: "royal-content-subpanel" },
    el("div", { className: "royal-content-head" },
      el("div", {},
        el("p", { className: "royal-section-kicker", text: "Moderation" }),
        el("h3", { className: "royal-content-title", text: "Bao cao nguoi choi" })
      ),
      el("button", { className: "ghost-button royal-mini-ghost", type: "button", text: "Tai lai", onClick: () => { void fetchAdminOpsData(); } })
    )
  );
  const list = el("div", { className: "royal-history-list" });
  if (!state.adminReports.length) {
    list.append(el("div", { className: "royal-empty-state", text: "Chua co bao cao nao can xu ly." }));
  } else {
    state.adminReports.forEach((report) => {
      const statusLabel = report.status === "resolved" ? "Da xu ly" : report.status === "dismissed" ? "Da bo qua" : "Dang cho";
      list.append(
        el("article", { className: "royal-history-item" },
          el("div", { className: "royal-history-copy" },
            el("strong", { text: `Doi tuong: ${report.targetUserId}` }),
            el("span", { text: `Nguoi bao cao: ${report.reporterUserId}` }),
            el("span", { text: `Ly do: ${report.reason}` }),
            el("span", { text: `Trang thai: ${statusLabel}` }),
            el("span", { text: `Thoi gian: ${formatMatchDateTime(report.createdAt) || "Khong ro"}` }),
            report.resolvedAt ? el("span", { text: `Xu ly luc: ${formatMatchDateTime(report.resolvedAt) || "Khong ro"}` }) : null
          ),
          el("div", { className: "royal-history-actions" },
            el("button", { className: "ghost-button royal-mini-ghost", type: "button", text: "Khoa", onClick: () => { void adminBanUser(report.targetUserId, true, report.reason || "Bao cao moderation"); } }),
            el("button", { className: "ghost-button royal-mini-ghost", type: "button", text: "Mo khoa", onClick: () => { void adminBanUser(report.targetUserId, false, ""); } }),
            el("button", { className: "ghost-button royal-mini-ghost", type: "button", text: "Da xu ly", disabled: report.status === "resolved", onClick: () => { void adminResolveReport(report.reportId, "resolved", "Da xu ly boi admin"); } }),
            el("button", { className: "royal-inline-btn", type: "button", text: "Bo qua", disabled: report.status === "dismissed", onClick: () => { void adminResolveReport(report.reportId, "dismissed", "Khong can xu ly them"); } })
          )
        )
      );
    });
  }
  section.append(list);
  return section;
}

function renderRoyalEmailOpsCard() {
  const section = el("section", { className: "royal-content-subpanel" },
    el("div", { className: "royal-content-head" },
      el("div", {},
        el("p", { className: "royal-section-kicker", text: "Email OTP" }),
        el("h3", { className: "royal-content-title", text: "Kiem thu he thong mail" })
      )
    ),
    el("div", { className: "royal-history-list" },
      el("article", { className: "royal-history-item" },
        el("div", { className: "royal-history-copy" },
          el("strong", { text: state.profile?.email || "Tai khoan admin chua co email" }),
          el("span", { text: state.profile?.email ? "Gui OTP email kiem thu ve chinh hop thu admin hien tai." : "Can cap nhat email cho tai khoan admin de test mail." })
        ),
        el("div", { className: "royal-history-actions" },
          el("button", { className: "royal-inline-btn", type: "button", text: "Gui OTP test", disabled: !state.profile?.email, onClick: () => { void sendEmailOtpTest(state.profile?.email || ""); } })
        )
      )
    )
  );
  return section;
}

function renderRoyalAuditList() {
  const section = el("section", { className: "royal-content-subpanel" },
    el("div", { className: "royal-content-head" },
      el("div", {},
        el("p", { className: "royal-section-kicker", text: "Audit" }),
        el("h3", { className: "royal-content-title", text: "Nhat ky van hanh" })
      )
    )
  );
  const list = el("div", { className: "royal-history-list" });
  if (!state.moderationAudit.length) {
    list.append(el("div", { className: "royal-empty-state", text: "Nhat ky moderation se hien tai day." }));
  } else {
    state.moderationAudit.forEach((entry) => {
      list.append(
        el("article", { className: "royal-history-item" },
          el("div", { className: "royal-history-copy" },
            el("strong", { text: entry.action }),
            el("span", { text: `Tac dong boi: ${entry.actorUserId || "system"}` }),
            el("span", { text: `Doi tuong: ${entry.targetUserId || "-"}` }),
            el("span", { text: `Thoi gian: ${formatMatchDateTime(entry.createdAt) || "Khong ro"}` })
          )
        )
      );
    });
  }
  section.append(list);
  return section;
}

function getShopIcon(category) {
  switch (category) {
    case "profile":
      return "fa-solid fa-shield-halved";
    case "effect":
      return "fa-solid fa-fire-flame-curved";
    case "skin":
    default:
      return "fa-solid fa-gem";
  }
}

function translateTransactionType(type) {
  return type === "equip" ? "Trang bi" : type === "purchase" ? "Mua vat pham" : type || "Giao dich";
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString("vi-VN");
}
function renderRoyalAcademyGrid() {
  const grid = el("div", { className: "royal-academy-grid" });
  [
    ["Khai cu\u1ed9c c\u0103n b\u1ea3n", "N\u1eafm b\u1ed1 c\u1ee5c ph\u00e1o \u0111\u1ea7u, b\u00ecnh phong m\u00e3 v\u00e0 c\u00e1ch tri\u1ec3n khai qu\u00e2n an to\u00e0n."],
    ["Trung cu\u1ed9c ph\u1ea3n \u0111\u00f2n", "Luy\u1ec7n c\u00e1ch t\u1ea1o \u0111\u00f2n d\u1ecda \u0111\u00f4i, \u00e9p t\u01b0\u1edbng v\u00e0 m\u1edf \u0111\u01b0\u1eddng xe."],
    ["T\u00e0n cu\u1ed9c hi\u1ec7u qu\u1ea3", "H\u1ecdc c\u00e1c m\u1eabu chi\u1ebfu b\u00ed v\u00e0 k\u1ef9 n\u0103ng \u0111\u1ed5i qu\u00e2n c\u00f3 l\u1ee3i khi \u00edt qu\u00e2n."],
    ["Theo d\u00f5i tr\u1eadn live", "D\u00f9ng ch\u1ebf \u0111\u1ed9 quan s\u00e1t \u0111\u1ec3 xem cao th\u1ee7 xoay chuy\u1ec3n th\u1ebf c\u1edd theo th\u1eddi gian th\u1ef1c."]
  ].forEach(([title, body]) => {
    grid.append(
      el("article", { className: "royal-academy-card" },
        el("strong", { text: title }),
        el("p", { text: body })
      )
    );
  });
  return grid;
}

function renderRoyalBattleBanner() {
  const liveMatch = state.liveMatches[0];
  const banner = el("section", { className: "royal-battle-banner" });
  banner.append(
    el("div", { className: "royal-battle-banner-backdrop" }),
    el("div", { className: "royal-battle-banner-inner" },
      el("div", { className: "royal-banner-corner royal-banner-corner--top" }, icon("fa-brands fa-connectdevelop")),
      el("button", { className: "royal-start-button", type: "button", text: "B\u1eaft \u0110\u1ea7u Quy\u1ebft \u0110\u1ea5u", onClick: () => findMatch("casual") }),
      el("div", { className: "royal-banner-actions" },
        el("button", { className: "ghost-button royal-banner-ghost", type: "button", text: "Ranked", onClick: () => findMatch("ranked") }),
        liveMatch
          ? el("button", { className: "ghost-button royal-banner-ghost", type: "button", text: "Xem tr\u1eadn live", onClick: () => spectateRoom(liveMatch.roomId) })
          : el("button", { className: "ghost-button royal-banner-ghost", type: "button", text: "\u0110\u00e1nh v\u1edbi bot", onClick: playWithBot })
      ),
      el("div", { className: "royal-banner-corner royal-banner-corner--bottom" }, icon("fa-brands fa-connectdevelop"))
    )
  );
  return banner;
}

function renderRoyalPodium(index) {
  if (index === 0) {
    return el("div", { className: "royal-ranking-rank royal-ranking-rank--podium royal-ranking-rank--gold" },
      icon("fa-solid fa-crown"),
      el("span", { text: "#1" })
    );
  }
  if (index === 1) {
    return el("div", { className: "royal-ranking-rank royal-ranking-rank--podium royal-ranking-rank--silver" },
      icon("fa-solid fa-medal"),
      el("span", { text: "#2" })
    );
  }
  if (index === 2) {
    return el("div", { className: "royal-ranking-rank royal-ranking-rank--podium royal-ranking-rank--bronze" },
      icon("fa-solid fa-shield"),
      el("span", { text: "#3" })
    );
  }
  return el("span", { className: "royal-ranking-rank", text: `#${index + 1}` });
}

function renderRoyalStatCard(label, value, iconClass) {
  return el("article", { className: "royal-stat-card" },
    icon(iconClass),
    el("span", { className: "royal-stat-label", text: label }),
    el("strong", { className: "royal-stat-value", text: value })
  );
}

function renderRoyalAside() {
  const aside = el("aside", { className: "royal-aside" });
  aside.append(renderRoyalQuestCard(), renderRoyalActivityRail());
  return aside;
}

function renderRoyalQuestCard() {
  const recent = (state.profile?.recentMatches || []).slice(0, 3);
  const wins = recent.filter((match) => match.winnerId === state.profile?.id).length;
  const card = el("section", { className: "royal-quest-card" },
    el("div", { className: "royal-quest-stars" }, icon("fa-regular fa-star"), icon("fa-regular fa-star"), icon("fa-regular fa-star")),
    el("h3", { text: "Tin T\u1ee9c Ho\u00e0ng Gia" }),
    el("p", { className: "royal-quest-title", text: "Th\u1eafng 3 v\u00e1n v\u1edbi B\u00e0n C\u1edd Ng\u1ecdc" })
  );

  const progress = el("div", { className: "royal-progress" },
    el("span", { className: "royal-progress-fill" })
  );
  progress.firstChild.style.width = `${Math.min((wins / 3) * 100, 100)}%`;
  card.append(progress);
  card.append(el("div", { className: "royal-quest-reward", text: "Ph\u1ea7n th\u01b0\u1edfng: 500 v\u00e0ng & 20 danh d\u1ef1" }));
  return card;
}

function renderRoyalActivityRail() {
  const wrap = el("section", { className: "royal-news" });
  wrap.append(
    el("div", { className: "royal-news-head" },
      el("h3", { text: state.lobbyTab === "ranking" ? "B\u1ea3ng Tin X\u1ebfp H\u1ea1ng" : state.lobbyTab === "shop" ? "\u0110i\u1ec3m Nh\u1ea5n C\u1eeda Ti\u1ec7m" : state.lobbyTab === "help" ? "Ch\u1ec9 D\u1eabn T\u00e2n Th\u1ee7" : "Tin T\u1ee9c Ho\u00e0ng Gia" }),
      el("button", { className: "royal-link-btn", type: "button", text: "Xem t\u1ea5t c\u1ea3", onClick: () => setLobbyTab("hall", "history") })
    )
  );

  const cards = state.lobbyTab === "ranking"
    ? buildRoyalRankingNewsCards()
    : state.lobbyTab === "shop"
      ? buildRoyalShopNewsCards()
      : state.lobbyTab === "help"
        ? buildRoyalHelpNewsCards()
        : buildRoyalHallNewsCards();

  cards.forEach((item) => wrap.append(item));
  return wrap;
}

function buildRoyalHallNewsCards() {
  return [buildRoyalNewsItem(), buildRoyalLeaderboardItem(), buildRoyalLiveNewsItem()];
}

function buildRoyalRankingNewsCards() {
  const cards = [buildRoyalLeaderboardItem()];
  if (state.leaderboard[1]) {
    cards.push(
      el("article", { className: "royal-news-card royal-news-card--soft" },
        el("div", { className: "royal-news-thumb royal-news-thumb--update" }, icon("fa-solid fa-ranking-star")),
        el("div", { className: "royal-news-copy" },
          el("span", { className: "royal-news-tag", text: "K\u1ebb b\u00e1m \u0111u\u1ed5i" }),
          el("strong", { text: `${state.leaderboard[1].username} \u0111ang \u00e1p s\u00e1t top 1` }),
          el("p", { text: `${state.leaderboard[1].rank} v\u1edbi ${state.leaderboard[1].elo} Elo. M\u1ed9t chi\u1ebfn th\u1eafng n\u1eefa c\u00f3 th\u1ec3 \u0111\u1ed5i ng\u00f4i.` })
        )
      )
    );
  }
  return cards;
}

function buildRoyalShopNewsCards() {
  return [
    el("article", { className: "royal-news-card" },
      el("div", { className: "royal-news-thumb royal-news-thumb--phoenix" }, icon("fa-solid fa-feather-pointed")),
      el("div", { className: "royal-news-copy" },
        el("span", { className: "royal-news-tag", text: "G\u00f3i m\u1edbi" }),
        el("strong", { text: "B\u1ed9 s\u01b0u t\u1eadp Ph\u01b0\u1ee3ng Ho\u00e0ng v\u1eeba c\u1eadp b\u1ebfn" }),
        el("p", { text: "N\u00e2ng c\u1ea5p di\u1ec7n m\u1ea1o b\u00e0n c\u1edd, hi\u1ec7u \u1ee9ng \u0103n qu\u00e2n v\u00e0 khung h\u1ed3 s\u01a1 theo phong c\u00e1ch ho\u00e0ng gia." })
      )
    ),
    el("article", { className: "royal-news-card royal-news-card--soft" },
      el("div", { className: "royal-news-thumb royal-news-thumb--update" }, icon("fa-solid fa-coins")),
      el("div", { className: "royal-news-copy" },
        el("span", { className: "royal-news-tag", text: "\u01afu \u0111\u00e3i v\u00e0ng" }),
        el("strong", { text: "Nh\u1eadn th\u01b0\u1edfng theo chu\u1ed7i \u0111\u0103ng nh\u1eadp" }),
        el("p", { text: "M\u1ed7i ng\u00e0y quay l\u1ea1i \u0111\u1ea1i s\u1ea3nh \u0111\u1ec3 nh\u1eadn th\u00eam v\u00e0ng, danh d\u1ef1 v\u00e0 v\u00e9 quan chi\u1ebfn." })
      )
    )
  ];
}

function buildRoyalHelpNewsCards() {
  return [
    el("article", { className: "royal-news-card" },
      el("div", { className: "royal-news-thumb royal-news-thumb--phoenix" }, icon("fa-solid fa-book-open")),
      el("div", { className: "royal-news-copy" },
        el("span", { className: "royal-news-tag", text: "L\u1ed9 tr\u00ecnh h\u1ecdc" }),
        el("strong", { text: "3 b\u01b0\u1edbc \u0111\u1ec3 l\u00ean rank nhanh h\u01a1n" }),
        el("p", { text: "B\u1eaft \u0111\u1ea7u v\u1edbi bot, xem l\u1ea1i replay c\u1ee7a ch\u00ednh m\u00ecnh, r\u1ed3i v\u00e0o h\u00e0ng \u0111\u1ee3i ranked khi \u0111\u00e3 \u1ed5n khai cu\u1ed9c." })
      )
    ),
    el("article", { className: "royal-news-card royal-news-card--soft" },
      el("div", { className: "royal-news-thumb royal-news-thumb--update" }, icon("fa-solid fa-headset")),
      el("div", { className: "royal-news-copy" },
        el("span", { className: "royal-news-tag", text: "H\u1ed7 tr\u1ee3" }),
        el("strong", { text: "M\u1ea5t k\u1ebft n\u1ed1i gi\u1eefa tr\u1eadn?" }),
        el("p", { text: "H\u1ec7 th\u1ed1ng s\u1ebd t\u1ef1 reconnect. N\u1ebfu c\u1ea7n, b\u1ea1n v\u1eabn c\u00f3 th\u1ec3 d\u00f9ng n\u00fat k\u1ebft n\u1ed1i l\u1ea1i trong giao di\u1ec7n tr\u1eadn \u0111\u1ea5u." })
      )
    )
  ];
}

function buildRoyalNewsItem() {
  const replay = (state.profile?.recentMatches || [])[0];
  return el("article", { className: "royal-news-card" },
    el("div", { className: "royal-news-thumb royal-news-thumb--phoenix" }, icon("fa-regular fa-newspaper")),
    el("div", { className: "royal-news-copy" },
      el("span", { className: "royal-news-tag", text: "Phi\u00ean b\u1ea3n gi\u1edbi h\u1ea1n" }),
      el("strong", { text: replay ? `Replay m\u1edbi: ${replay.matchId}` : "Skin m\u1edbi: Ph\u01b0\u1ee3ng Ho\u00e0ng Chi H\u1eadu" }),
      el("p", { text: replay ? `K\u1ebft qu\u1ea3 ${replay.resultType}. M\u1edf l\u1ea1i \u0111\u1ec3 ph\u00e2n t\u00edch t\u1eebng n\u01b0\u1edbc \u0111i.` : "B\u1eadc m\u1eabu nghi thi\u00ean h\u1ea1 xu\u1ea5t th\u1ebf v\u1edbi v\u1ebb ngo\u1ea1i m\u1edbi." }),
      replay
        ? el("button", { className: "royal-inline-btn", type: "button", text: "M\u1edf replay", onClick: () => { void openReplay(replay.matchId); } })
        : null
    )
  );
}

function buildRoyalLeaderboardItem() {
  const topPlayer = state.leaderboard[0];
  return el("article", { className: "royal-news-card royal-news-card--soft" },
    el("div", { className: "royal-news-thumb royal-news-thumb--update" }, icon("fa-solid fa-crown")),
    el("div", { className: "royal-news-copy" },
      el("span", { className: "royal-news-tag", text: "C\u1eadp nh\u1eadt b\u1ea3ng v\u00e0ng" }),
      el("strong", { text: topPlayer ? `Qu\u00e1n qu\u00e2n hi\u1ec7n t\u1ea1i: ${topPlayer.username}` : "B\u1ea3ng x\u1ebfp h\u1ea1ng m\u1edbi \u0111\u00e3 m\u1edf" }),
      el("p", { text: topPlayer ? `${topPlayer.rank} \u0111ang d\u1eabn \u0111\u1ea7u v\u1edbi ${topPlayer.elo} Elo.` : "Theo d\u00f5i th\u1ee9 h\u1ea1ng cao nh\u1ea5t v\u00e0 nh\u1eefng tr\u1eadn \u0111\u1ea5u \u0111ang \u0111\u01b0\u1ee3c quan s\u00e1t." })
    )
  );
}

function buildRoyalLiveNewsItem() {
  const live = state.liveMatches[0];
  return el("article", { className: "royal-news-card royal-news-card--soft" },
    el("div", { className: "royal-news-thumb royal-news-thumb--update" }, icon("fa-solid fa-tower-observation")),
    el("div", { className: "royal-news-copy" },
      el("span", { className: "royal-news-tag", text: "Live ngay l\u00fac n\u00e0y" }),
      el("strong", { text: live ? live.players.map((player) => player.username).join(" vs ") : "\u0110\u1ea1i s\u1ea3nh \u0111ang ch\u1edd th\u00eam tr\u1eadn \u0111\u1ea5u" }),
      el("p", { text: live ? `${live.moveCount} n\u01b0\u1edbc \u0111i - l\u01b0\u1ee3t ${formatColor(live.currentTurn)}` : "Khi c\u00f3 tr\u1eadn live m\u1edbi, b\u1ea1n c\u00f3 th\u1ec3 quan s\u00e1t tr\u1ef1c ti\u1ebfp t\u1eeb \u0111\u00e2y." }),
      live ? el("button", { className: "royal-inline-btn", type: "button", text: "Quan chi\u1ebfn", onClick: () => spectateRoom(live.roomId) }) : null
    )
  );
}

function renderRoyalStartDock() {
  return el("div", { className: "royal-start-dock" });
}

function icon(className) {
  return el("i", { className });
}

async function fetchShopCatalog() {
  if (!state.session?.backendUrl || !state.session?.token) return;
  try {
    const response = await fetch(`${state.session.backendUrl}/api/shop/catalog`, {
      headers: {
        Authorization: `Bearer ${state.session.token}`
      }
    });
    const payload = await response.json();
    if (response.ok && payload.success) {
      state.shopCatalog = payload.data || [];
      render();
    }
  } catch {
    // Best-effort shop fetch.
  }
}

async function fetchShopTransactions() {
  if (!state.session?.backendUrl || !state.session?.token) return;
  try {
    const response = await fetch(`${state.session.backendUrl}/api/shop/transactions?limit=12`, {
      headers: { Authorization: `Bearer ${state.session.token}` }
    });
    const payload = await response.json();
    if (response.ok && payload.success) {
      state.shopTransactions = payload.data || [];
      render();
    }
  } catch {
    // Best-effort transaction fetch.
  }
}

async function reportOpponent(reason = "hanh vi khong phu hop") {
  const targetUserId = state.match.opponent?.userId;
  if (!targetUserId) return;
  try {
    await authorizedPost(`/api/moderation/report`, {
      targetUserId,
      reason,
      roomId: state.match.roomId,
      source: "battle-chat"
    });
    state.authMessage = "Da gui bao cao nguoi choi.";
    if (state.profile?.role === "admin") {
      await fetchAdminOpsData();
    }
    render();
  } catch (error) {
    state.authMessage = error.message || "Khong gui duoc bao cao";
    render();
  }
}

async function muteOpponent() {
  const targetUserId = state.match.opponent?.userId;
  if (!targetUserId) return;
  try {
    const payload = await authorizedPost(`/api/moderation/mute`, { targetUserId });
    state.profile = { ...(state.profile || {}), ...(payload.data || {}) };
    state.authMessage = "Da tat chat doi thu.";
    render();
  } catch (error) {
    state.authMessage = error.message || "Khong tat duoc chat doi thu";
    render();
  }
}

async function blockOpponent() {
  const targetUserId = state.match.opponent?.userId;
  if (!targetUserId) return;
  try {
    const payload = await authorizedPost(`/api/moderation/block`, { targetUserId });
    state.profile = { ...(state.profile || {}), ...(payload.data || {}) };
    state.authMessage = "Da chan doi thu.";
    render();
  } catch (error) {
    state.authMessage = error.message || "Khong chan duoc doi thu";
    render();
  }
}
async function fetchAdminOpsData() {
  if (!state.session?.backendUrl || !state.session?.token || state.profile?.role !== "admin") {
    state.adminReports = [];
    state.moderationAudit = [];
    return;
  }
  try {
    const headers = { Authorization: `Bearer ${state.session.token}` };
    const [reportsResponse, auditResponse] = await Promise.all([
      fetch(`${state.session.backendUrl}/api/admin/reports?limit=20`, { headers }),
      fetch(`${state.session.backendUrl}/api/admin/audit?limit=20`, { headers })
    ]);
    const [reportsPayload, auditPayload] = await Promise.all([reportsResponse.json(), auditResponse.json()]);
    if (reportsResponse.ok && reportsPayload.success) {
      state.adminReports = reportsPayload.data || [];
    }
    if (auditResponse.ok && auditPayload.success) {
      state.moderationAudit = auditPayload.data || [];
    }
    render();
  } catch {
    // Admin data is optional in local UI.
  }
}

async function adminResolveReport(reportId, status, resolutionNote = "") {
  if (!state.session?.backendUrl || !state.session?.token || state.profile?.role !== "admin") return;
  try {
    const response = await fetch(`${state.session.backendUrl}/api/admin/reports/${encodeURIComponent(reportId)}/resolve`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${state.session.token}`
      },
      body: JSON.stringify({ status, resolutionNote })
    });
    const payload = await response.json();
    if (!response.ok || !payload.success) {
      throw new Error(payload.error?.message || "Khong xu ly duoc bao cao");
    }
    state.authMessage = status === "dismissed" ? "Da bo qua bao cao." : "Da danh dau bao cao da xu ly.";
    await fetchAdminOpsData();
    render();
  } catch (error) {
    state.authMessage = error.message || "Khong xu ly duoc bao cao";
    render();
  }
}
async function adminBanUser(targetUserId, isBanned, reason = "") {
  if (!state.session?.backendUrl || !state.session?.token || state.profile?.role !== "admin") return;
  try {
    const response = await fetch(`${state.session.backendUrl}/api/admin/ban/${encodeURIComponent(targetUserId)}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${state.session.token}`
      },
      body: JSON.stringify({ isBanned, reason })
    });
    const payload = await response.json();
    if (!response.ok || !payload.success) {
      throw new Error(payload.error?.message || "Khong cap nhat duoc trang thai khoa");
    }
    state.authMessage = isBanned ? "Da khoa tai khoan." : "Da mo khoa tai khoan.";
    await fetchAdminOpsData();
    render();
  } catch (error) {
    state.authMessage = error.message || "Khong xu ly duoc lenh moderation";
    render();
  }
}
async function purchaseShopItem(itemId) {
  if (!state.session?.backendUrl || !state.session?.token) return;
  try {
    const payload = await authorizedPost(`/api/shop/purchase`, { itemId });
    state.profile = { ...(state.profile || {}), ...(payload.data.profile || {}) };
    state.authMessage = `Da mua vat pham ${payload.data.item?.title || itemId}.`;
    await fetchProfile();
    await fetchShopCatalog();
    await fetchShopTransactions();
    closeLobbyDetailModal();
    render();
  } catch (error) {
    state.authMessage = error.message || "Khong mua duoc vat pham";
    render();
  }
}

async function equipShopItem(itemId) {
  if (!state.session?.backendUrl || !state.session?.token) return;
  try {
    const payload = await authorizedPost(`/api/shop/select`, { itemId });
    state.profile = { ...(state.profile || {}), ...(payload.data.profile || {}) };
    state.authMessage = "Da trang bi vat pham.";
    await fetchProfile();
    await fetchShopCatalog();
    await fetchShopTransactions();
    closeLobbyDetailModal();
    render();
  } catch (error) {
    state.authMessage = error.message || "Khong trang bi duoc vat pham";
    render();
  }
}

async function authorizedPost(path, body) {
  const response = await fetch(`${state.session.backendUrl}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${state.session.token}`
    },
    body: JSON.stringify(body)
  });
  const payload = await response.json();
  if (!response.ok || !payload.success) {
    throw new Error(payload.error?.message || "Thao tac that bai");
  }
  return payload;
}

async function fetchLobbyData() {
  if (!state.session?.backendUrl) return;
  try {
    const [liveResponse, leaderboardResponse] = await Promise.all([
      fetch(`${state.session.backendUrl}/api/live-matches?limit=8`),
      fetch(`${state.session.backendUrl}/api/leaderboard?limit=8`)
    ]);
    const [livePayload, leaderboardPayload] = await Promise.all([
      liveResponse.json(),
      leaderboardResponse.json()
    ]);
    if (liveResponse.ok && livePayload.success) {
      state.liveMatches = livePayload.data;
    }
    if (leaderboardResponse.ok && leaderboardPayload.success) {
      state.leaderboard = leaderboardPayload.data;
    }
    render();
  } catch {
    // Best-effort lobby fetch.
  }
}

function spectateRoom(roomId) {
  if (!state.socket || !state.socket.connected) return;
  state.matchEndModal = null;
  state.replay = null;
  state.matchmakingMode = "live";
  state.socket.emit("WATCH_MATCH", { roomId });
}

async function openReplay(matchId) {
  if (!state.session?.backendUrl) return;
  const response = await fetch(`${state.session.backendUrl}/api/matches/${matchId}`);
  const payload = await response.json();
  if (!response.ok || !payload.success) {
    state.lobbyStatus = payload.error?.message || "Khong mo duoc replay";
    render();
    return;
  }

  state.replay = {
    matchId,
    frames: payload.data.replayFrames,
    index: payload.data.replayFrames.length - 1
  };
  state.matchmakingMode = "replay";
  state.match.roomId = payload.data.roomId;
  state.match.playerColor = null;
  state.match.opponent = null;
  state.match.gameState = payload.data.replayFrames[state.replay.index]?.state || null;
  state.lobbyStatus = `Dang xem replay ${matchId}`;
  render();
}

function renderRealtimePanel() {
  const panel = el("div", { className: "panel" });
  panel.append(el("h3", { text: "Su kien realtime" }));
  const list = el("div", { className: "moves" });
  if (!state.notifications.length) {
    list.append(el("div", { className: "move-item", text: "Chua co su kien nao." }));
  } else {
    state.notifications.forEach((item) => {
      list.append(
        el("div", {
          className: "move-item",
          text: `${item.time} | ${item.kind.toUpperCase()}: ${item.message}`
        })
      );
    });
  }
  panel.append(list);
  return panel;
}

function renderMovePanel() {
  const gameState = state.match.gameState;
  const moveHistory = gameState?.moveHistory || [];
  const panel = el("div", { className: `panel timeline-panel ${state.replay ? "timeline-panel--replay" : isSpectatingLive() ? "timeline-panel--spectate" : ""}` });
  panel.append(
    el("div", { className: "split" },
      el("h3", { text: state.replay ? "Replay Timeline" : isSpectatingLive() ? "Live Timeline" : "Lich su nuoc di" }),
      el("div", { className: "badge-row" },
        state.replay ? renderBadge("REPLAY", "replay") : null,
        isSpectatingLive() ? renderBadge("LIVE", "live") : null,
        renderBadge(`${moveHistory.length} PLY`, "hero")
      )
    )
  );

  if (state.replay) {
    const total = Math.max(state.replay.frames.length - 1, 1);
    const fill = el("span", { className: "replay-progress-fill" });
    fill.style.width = `${(state.replay.index / total) * 100}%`;
    panel.append(
      el("div", { className: "replay-toolbar" },
        el("button", { className: "ghost-button", type: "button", text: "Prev", onClick: () => stepReplay(-1) }),
        el("div", { className: "replay-progress" },
          el("div", { className: "replay-progress-bar" }, fill),
          el("div", { className: "helper-text", text: `Khung ${state.replay.index}/${Math.max(state.replay.frames.length - 1, 0)}` })
        ),
        el("button", { className: "ghost-button", type: "button", text: "Next", onClick: () => stepReplay(1) })
      )
    );
  }

  const moves = el("div", { className: "timeline" });
  if (!moveHistory.length) {
    moves.append(el("div", { className: "move-item", text: "Chua co nuoc di nao." }));
  } else {
    moveHistory.forEach((move, index) => {
      const active = state.replay && index + 1 === state.replay.index;
      moves.append(
        el("div", { className: `timeline-item ${active ? "is-active" : ""}` },
          el("div", { className: `timeline-dot timeline-dot--${move.color}` }),
          el("div", { className: "timeline-content" },
            el("div", { className: "timeline-topline" },
              renderBadge(`#${index + 1}`, move.color),
              el("strong", { text: `${formatColor(move.color)}: ${move.from} -> ${move.to}` })
            ),
            el("div", { className: "helper-text", text: move.capture ? `An ${move.capture}` : "Nuoc di chien luoc" })
          )
        )
      );
    });
  }
  panel.append(moves);
  return panel;
}

function renderRiver() {
  return el(
    "div",
    { className: "river" },
    el("span", { text: "Song" }),
    el("span", { text: "Cung" })
  );
}

function renderBoard() {
  const gameState = state.match.gameState;
  if (!gameState) return el("div", { className: "error", text: "Khong co tran dau nao dang dien ra." });
  const boardState = gameState.board;
  const legalTargets = getSelectedLegalTargets();

  const boardWrap = el("div", { className: `board-wrap battle-board-wrap ${isSpectatingLive() ? "board-wrap--spectate" : ""} ${state.replay ? "board-wrap--replay" : ""}` });
  const board = el("div", { className: "board battle-board-skin", id: "live-board" });
  board.style.setProperty("--battle-board-svg", buildBattleBoardSvg());
  board.append(el("div", { className: "battle-board-art" }));

  for (let rank = 9; rank >= 0; rank -= 1) {
    for (let file = 0; file < 9; file += 1) {
      const square = `${FILES[file]}${rank}`;
      const piece = boardState[square] || null;
      const classes = ["square", "battle-square"];
      if (state.selectedSquare === square) classes.push("is-selected");
      if (legalTargets.some((target) => target.to === square)) {
        classes.push(piece ? "is-capture" : "is-highlight");
      }
      const squareEl = el("button", {
        className: classes.join(" "),
        type: "button"
      });
      squareEl.style.setProperty("--file-index", String(file));
      squareEl.style.setProperty("--rank-index", String(9 - rank));
      squareEl.dataset.label = square;
      squareEl.addEventListener("click", () => onSquareClick(square));
      if (piece) {
        squareEl.append(
          el("span", {
            className: `piece battle-piece ${piece.color}`,
            text: PIECE_LABELS[piece.color][piece.type]
          })
        );
      }
      board.append(squareEl);
    }
  }

  boardWrap.append(board);
  if (shouldShowCheckFlash()) {
    boardWrap.append(el("div", { className: "battle-check-flash", text: "Chiáº¿u tÆ°á»›ng" }));
  }
  return boardWrap;
}

function buildBattleBoardSvg() {
  const width = 900;
  const height = 1040;
  const x0 = 98;
  const xStep = 88;
  const y0 = 82;
  const yStep = 93;
  const xs = Array.from({ length: 9 }, (_, index) => x0 + index * xStep);
  const ys = Array.from({ length: 10 }, (_, index) => y0 + index * yStep);
  const riverTop = ys[4];
  const riverBottom = ys[5];
  const riverMid = (riverTop + riverBottom) / 2;
  const verticalSegments = xs.map((x) => `
      <line x1="${x}" y1="${ys[0]}" x2="${x}" y2="${riverTop}"/>
      <line x1="${x}" y1="${riverBottom}" x2="${x}" y2="${ys[9]}"/>
    `).join("");
  const horizontalSegments = ys.map((y) => `<line x1="${xs[0]}" y1="${y}" x2="${xs[8]}" y2="${y}"/>`).join("");

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">
      <defs>
        <linearGradient id="bg" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stop-color="#4b180d"/>
          <stop offset="52%" stop-color="#6a2511"/>
          <stop offset="100%" stop-color="#4b180d"/>
        </linearGradient>
        <radialGradient id="glow" cx="50%" cy="45%" r="70%">
          <stop offset="0%" stop-color="#7a2f16" stop-opacity="0.34"/>
          <stop offset="100%" stop-color="#2f0f08" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="goldTrim" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0%" stop-color="#7b4a22"/>
          <stop offset="22%" stop-color="#d6a768"/>
          <stop offset="50%" stop-color="#fff0c8"/>
          <stop offset="78%" stop-color="#c98a4d"/>
          <stop offset="100%" stop-color="#74441e"/>
        </linearGradient>
        <pattern id="woodgrain" width="180" height="180" patternUnits="userSpaceOnUse">
          <path d="M0 26 C26 14, 56 34, 92 24 S148 12, 180 28" fill="none" stroke="#8d5a36" stroke-opacity="0.09" stroke-width="1.8"/>
          <path d="M0 78 C24 68, 60 92, 98 78 S152 62, 180 82" fill="none" stroke="#2d130c" stroke-opacity="0.1" stroke-width="1.6"/>
          <path d="M0 134 C28 122, 54 146, 90 134 S144 120, 180 136" fill="none" stroke="#a46a42" stroke-opacity="0.07" stroke-width="1.4"/>
          <path d="M0 160 C22 152, 48 170, 82 160 S138 148, 180 164" fill="none" stroke="#3a170d" stroke-opacity="0.06" stroke-width="1.2"/>
        </pattern>
        <g id="cornerMotif" fill="none" stroke="url(#goldTrim)" stroke-linecap="round">
          <path d="M0 34 L0 0 L34 0" stroke-width="2.8" opacity="0.92"/>
          <path d="M8 24 L8 8 L24 8" stroke-width="1.5" opacity="0.62"/>
        </g>
        <g id="riverOrnament" fill="none" stroke="url(#goldTrim)" stroke-linecap="round" stroke-linejoin="round">
          <path d="M0 12 L22 12" stroke-width="1.5" opacity="0.4"/>
          <path d="M84 12 L106 12" stroke-width="1.5" opacity="0.4"/>
          <path d="M32 12 C38 6, 46 6, 53 12 C60 18, 68 18, 74 12" stroke-width="1.8" opacity="0.56"/>
          <circle cx="53" cy="12" r="3.8" stroke-width="1.2" opacity="0.5"/>
        </g>
      </defs>
      <rect x="0" y="0" width="${width}" height="${height}" fill="#6d341d"/>
      <rect x="34" y="34" width="${width - 68}" height="${height - 68}" fill="url(#bg)"/>
      <rect x="34" y="34" width="${width - 68}" height="${height - 68}" fill="url(#woodgrain)"/>
      <rect x="34" y="34" width="${width - 68}" height="${height - 68}" fill="url(#glow)"/>
      <rect x="24" y="24" width="${width - 48}" height="${height - 48}" fill="none" stroke="#5f2d1b" stroke-width="18"/>
      <rect x="30" y="30" width="${width - 60}" height="${height - 60}" fill="none" stroke="url(#goldTrim)" stroke-opacity="0.34" stroke-width="2.2"/>
      <rect x="48" y="48" width="${width - 96}" height="${height - 96}" fill="none" stroke="#1d0a06" stroke-width="10"/>
      <rect x="58" y="58" width="${width - 116}" height="${height - 116}" fill="none" stroke="#6c2b16" stroke-opacity="0.42" stroke-width="1.5"/>
      <g opacity="0.78">
        <use href="#cornerMotif" transform="translate(72 72)"/>
        <use href="#cornerMotif" transform="translate(${width - 72} 72) scale(-1 1)"/>
        <use href="#cornerMotif" transform="translate(72 ${height - 72}) scale(1 -1)"/>
        <use href="#cornerMotif" transform="translate(${width - 72} ${height - 72}) scale(-1 -1)"/>
      </g>
      <g stroke="#cfc9c3" stroke-width="2.4" opacity="0.74">
        ${verticalSegments}
        ${horizontalSegments}
        <line x1="${xs[3]}" y1="${ys[0]}" x2="${xs[5]}" y2="${ys[2]}"/>
        <line x1="${xs[5]}" y1="${ys[0]}" x2="${xs[3]}" y2="${ys[2]}"/>
        <line x1="${xs[3]}" y1="${ys[7]}" x2="${xs[5]}" y2="${ys[9]}"/>
        <line x1="${xs[5]}" y1="${ys[7]}" x2="${xs[3]}" y2="${ys[9]}"/>
      </g>
      <rect x="${xs[0]}" y="${riverTop}" width="${xs[8] - xs[0]}" height="${riverBottom - riverTop}" fill="#5c2818" opacity="0.72"/>
      <g opacity="0.48">
        <use href="#riverOrnament" transform="translate(${xs[0] + 38} ${riverTop + 14})"/>
        <use href="#riverOrnament" transform="translate(${xs[8] - 144} ${riverTop + 14}) scale(-1 1)"/>
      </g>
      <text x="${xs[2]}" y="${riverMid + 12}" text-anchor="middle" fill="#c8bbb1" fill-opacity="0.9" font-size="31" letter-spacing="10" font-family="'STKaiti','KaiTi','DFKai-SB','Songti SC','Noto Serif SC','Noto Serif',serif">\u695a\u6cb3</text>
      <text x="${xs[6]}" y="${riverMid + 12}" text-anchor="middle" fill="#c8bbb1" fill-opacity="0.9" font-size="31" letter-spacing="10" font-family="'STKaiti','KaiTi','DFKai-SB','Songti SC','Noto Serif SC','Noto Serif',serif">\u6f22\u754c</text>
    </svg>
  `;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

function renderMetaBox(title, value) {
  return el(
    "div",
    { className: "meta-box" },
    el("strong", { text: title }),
    el("div", { text: value })
  );
}

function setAuthMode(mode) {
  state.authMode = mode;
  state.authMessage = "";
  render();
}

async function useDemoAccount() {
  const backendUrl = normalizeUrl(API_BASE_URL || state.authForm.backendUrl);
  if (!backendUrl) {
    state.authMessage = "Kh\u00f4ng t\u00ecm th\u1ea5y backend cho t\u00e0i kho\u1ea3n demo.";
    render();
    return;
  }
  state.authForm.backendUrl = backendUrl;
  state.authForm.loginPhone = "0900000001";
  state.authForm.loginOtp = "";
  state.authMessage = "\u0110ang v\u00e0o nhanh b\u1eb1ng t\u00e0i kho\u1ea3n demo...";
  render();
  try {
    const response = await fetch(backendUrl + "/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: "guest_player", password: "demo" })
    });
    const payload = await response.json();
    if (!response.ok || !payload.success) throw new Error(payload.error?.message || "Kh\u00f4ng \u0111\u0103ng nh\u1eadp \u0111\u01b0\u1ee3c t\u00e0i kho\u1ea3n demo");
    await completeLoginSession({ backendUrl, userId: payload.data.userId, username: payload.data.username, token: payload.data.token, profile: payload.data.profile });
  } catch (error) {
    const message = String(error?.message || "");
    state.authMessage = message.includes("fetch")
      ? "Backend chưa chạy hoặc chưa kết nối được. Hãy bật server rồi thử lại tài khoản demo."
      : (error.message || "Không đăng nhập được tài khoản demo");
    render();
  }
}

async function requestLoginOtp({ silentSuccess = false } = {}) {
  const backendUrl = normalizeUrl(state.authForm.backendUrl || API_BASE_URL);
  const phone = String(state.authForm.loginPhone || "").trim();
  if (!backendUrl || !phone) {
    state.authMessage = "H\u00e3y nh\u1eadp s\u1ed1 \u0111i\u1ec7n tho\u1ea1i \u0111\u1ec3 nh\u1eadn OTP.";
    render();
    return;
  }
  try {
    const response = await fetch(backendUrl + "/api/auth/request-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone })
    });
    const payload = await response.json();
    if (!response.ok || !payload.success) throw new Error(payload.error?.message || "Kh\u00f4ng g\u1eedi \u0111\u01b0\u1ee3c OTP");
    if (payload.data?.devOtpCode) state.authForm.loginOtp = payload.data.devOtpCode;
    state.authMessage = (silentSuccess ? "OTP \u0111\u00e3 s\u1eb5n s\u00e0ng cho " : "\u0110\u00e3 g\u1eedi OTP t\u1edbi ") + payload.data.phone + ".";
    render();
  } catch (error) {
    state.authMessage = error.message || "Kh\u00f4ng g\u1eedi \u0111\u01b0\u1ee3c OTP";
    render();
  }
}

async function sendEmailOtpTest(email, purpose = "login_test") {
  const backendUrl = normalizeUrl(state.authForm.backendUrl || state.session?.backendUrl || API_BASE_URL);
  if (!backendUrl || !email) {
    state.authMessage = "Cần có email để gửi OTP test.";
    state.lobbyStatus = state.authMessage;
    render();
    return;
  }
  try {
    const response = await fetch(backendUrl + "/api/auth/request-email-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, purpose })
    });
    const payload = await response.json();
    if (!response.ok || !payload.success) {
      const detail = payload.error?.adminHint ? ` ${payload.error.adminHint}` : "";
      throw new Error((payload.error?.message || "Không gửi được OTP test") + detail);
    }
    state.authMessage = payload.data?.devOtpCode
      ? `Đã tạo OTP test cho ${payload.data.email}. OTP dev: ${payload.data.devOtpCode}`
      : `Đã gửi OTP test cho ${payload.data.email} qua ${payload.data.delivery?.provider || "mail"}.`;
    state.lobbyStatus = state.authMessage;
    render();
  } catch (error) {
    state.authMessage = error.message || "Không gửi được OTP test";
    state.lobbyStatus = state.authMessage;
    render();
  }
}
async function requestEmailResetOtp() {
  const backendUrl = normalizeUrl(state.authForm.backendUrl || API_BASE_URL);
  const email = String(state.authForm.resetEmail || "").trim();
  if (!backendUrl || !email) {
    state.authMessage = "Hãy nhập email để nhận OTP đặt lại mật khẩu.";
    render();
    return;
  }
  try {
    const response = await fetch(backendUrl + "/api/auth/request-email-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, purpose: "reset_password" })
    });
    const payload = await response.json();
    if (!response.ok || !payload.success) {
      const detail = payload.error?.adminHint ? ` ${payload.error.adminHint}` : "";
      throw new Error((payload.error?.message || "Không gửi được OTP email") + detail);
    }
    if (payload.data?.devOtpCode) state.authForm.resetOtp = payload.data.devOtpCode;
    state.authMessage = payload.data?.delivery?.provider === "dev-console"
      ? `Đã tạo OTP email cho ${payload.data.email}. OTP dev: ${payload.data.devOtpCode || "(ẩn)"}`
      : `Đã gửi OTP email tới ${payload.data.email}.`;
    render();
  } catch (error) {
    state.authMessage = error.message || "Không gửi được OTP email";
    render();
  }
}
async function submitPasswordLogin() {
  const backendUrl = normalizeUrl(state.authForm.backendUrl || API_BASE_URL);
  const identifier = String(state.authForm.loginIdentifier || "").trim();
  const password = String(state.authForm.loginPassword || "").trim();
  if (!backendUrl || !identifier || !password) {
    state.authMessage = "H\u00e3y nh\u1eadp email ho\u1eb7c s\u1ed1 \u0111i\u1ec7n tho\u1ea1i v\u00e0 m\u1eadt kh\u1ea9u.";
    render();
    return;
  }
  try {
    const response = await fetch(backendUrl + "/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier, password })
    });
    const payload = await response.json();
    if (!response.ok || !payload.success) throw new Error(payload.error?.message || "\u0110\u0103ng nh\u1eadp th\u1ea5t b\u1ea1i");
    await completeLoginSession({ backendUrl, userId: payload.data.userId, username: payload.data.username, token: payload.data.token, profile: payload.data.profile });
  } catch (error) {
    const message = String(error?.message || "");
    state.authMessage = message.includes("fetch")
      ? "Backend chưa chạy hoặc chưa kết nối được."
      : (error.message || "Không thể kết nối backend");
    render();
  }
}

async function submitRegister() {
  const backendUrl = normalizeUrl(state.authForm.backendUrl || API_BASE_URL);
  const username = String(state.authForm.registerUsername || "").trim();
  const email = String(state.authForm.registerEmail || "").trim();
  const phone = String(state.authForm.registerPhone || "").trim();
  const password = String(state.authForm.registerPassword || "").trim();
  if (!backendUrl || !username || !password || (!email && !phone)) {
    state.authMessage = "\u0110\u0103ng k\u00fd c\u1ea7n t\u00ean t\u00e0i kho\u1ea3n, m\u1eadt kh\u1ea9u v\u00e0 email ho\u1eb7c s\u1ed1 \u0111i\u1ec7n tho\u1ea1i.";
    render();
    return;
  }
  try {
    const response = await fetch(backendUrl + "/api/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, email, phone, password })
    });
    const payload = await response.json();
    if (!response.ok || !payload.success) throw new Error(payload.error?.message || "\u0110\u0103ng k\u00fd th\u1ea5t b\u1ea1i");
    await completeLoginSession({ backendUrl, userId: payload.data.userId, username: payload.data.username, token: payload.data.token, profile: payload.data.profile });
  } catch (error) {
    state.authMessage = error.message || "Kh\u00f4ng th\u1ec3 \u0111\u0103ng k\u00fd";
    render();
  }
}

async function submitEmailPasswordReset() {
  const backendUrl = normalizeUrl(state.authForm.backendUrl || API_BASE_URL);
  const email = String(state.authForm.resetEmail || "").trim();
  const otpCode = String(state.authForm.resetOtp || "").trim();
  const newPassword = String(state.authForm.resetNewPassword || "").trim();
  if (!backendUrl || !email || !otpCode || !newPassword) {
    state.authMessage = "H\u00e3y nh\u1eadp email, OTP v\u00e0 m\u1eadt kh\u1ea9u m\u1edbi.";
    render();
    return;
  }
  try {
    const response = await fetch(backendUrl + "/api/auth/reset-password-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, otpCode, newPassword })
    });
    const payload = await response.json();
    if (!response.ok || !payload.success) throw new Error(payload.error?.message || "Kh\u00f4ng \u0111\u1eb7t l\u1ea1i \u0111\u01b0\u1ee3c m\u1eadt kh\u1ea9u");
    state.authMode = "password";
    state.authForm.loginIdentifier = email;
    state.authForm.loginPassword = newPassword;
    state.authMessage = "\u0110\u00e3 \u0111\u1ed5i m\u1eadt kh\u1ea9u. B\u1ea1n c\u00f3 th\u1ec3 \u0111\u0103ng nh\u1eadp ngay.";
    render();
  } catch (error) {
    state.authMessage = error.message || "Kh\u00f4ng \u0111\u1eb7t l\u1ea1i \u0111\u01b0\u1ee3c m\u1eadt kh\u1ea9u";
    render();
  }
}

async function startOAuthLogin(provider) {
  const backendUrl = normalizeUrl(state.authForm.backendUrl || API_BASE_URL);
  if (!backendUrl) {
    state.authMessage = "Backend URL ch\u01b0a s\u1eb5n s\u00e0ng.";
    render();
    return;
  }
  const popup = window.open(backendUrl + "/api/auth/oauth/" + provider + "/start?returnTo=" + encodeURIComponent(window.location.origin), "cotuong-oauth", "width=640,height=760,menubar=no,toolbar=no,status=no");
  if (!popup) {
    state.authMessage = "Tr\u00ecnh duy\u1ec7t \u0111ang ch\u1eb7n popup \u0111\u0103ng nh\u1eadp.";
    render();
    return;
  }
  state.oauthPopup = popup;
  state.authMessage = "\u0110ang m\u1edf c\u1eeda s\u1ed5 \u0111\u0103ng nh\u1eadp " + (provider === "google" ? "Google" : "Facebook") + "...";
  render();
}

function handleOauthMessage(event) {
  if (event.origin !== window.location.origin && event.origin !== normalizeUrl(API_BASE_URL)) return;
  if (event.data?.type !== "cotuong-oauth-result") return;
  const payload = event.data.payload || {};
  if (!payload.ok) {
    state.authMessage = payload.error || "\u0110\u0103ng nh\u1eadp m\u1ea1ng x\u00e3 h\u1ed9i th\u1ea5t b\u1ea1i.";
    render();
    return;
  }
  void completeLoginSession({
    backendUrl: normalizeUrl(state.authForm.backendUrl || API_BASE_URL),
    userId: payload.session.userId,
    username: payload.session.username,
    token: payload.session.token,
    profile: payload.session.profile
  });
}

async function onLoginSubmit(event) {
  event.preventDefault();
  const backendUrl = normalizeUrl(state.authForm.backendUrl || API_BASE_URL);
  const phone = String(state.authForm.loginPhone || "").trim();
  const otpCode = String(state.authForm.loginOtp || "").trim();
  if (!backendUrl || !phone || !otpCode) {
    state.authMessage = "H\u00e3y nh\u1eadp s\u1ed1 \u0111i\u1ec7n tho\u1ea1i v\u00e0 OTP.";
    render();
    return;
  }
  try {
    const response = await fetch(backendUrl + "/api/auth/login-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone, otpCode })
    });
    const payload = await response.json();
    if (!response.ok || !payload.success) throw new Error(payload.error?.message || "\u0110\u0103ng nh\u1eadp th\u1ea5t b\u1ea1i");
    await completeLoginSession({ backendUrl, userId: payload.data.userId, username: payload.data.username, token: payload.data.token, profile: payload.data.profile });
  } catch (error) {
    const message = String(error?.message || "");
    state.authMessage = message.includes("fetch")
      ? "Backend chưa chạy hoặc chưa kết nối được."
      : (error.message || "Không thể kết nối backend");
    render();
  }
}

async function completeLoginSession({ backendUrl, userId, username, token, profile = null }) {
  state.session = { backendUrl, token, username, userId };
  persistSession(state.session);
  state.profile = profile;
  state.authMessage = "";
  state.lobbyStatus = "Dang tao phien ket noi...";

  await fetchProfile();
  render();

  const sideEffects = [
    fetchLobbyData(),
    fetchShopCatalog(),
    fetchShopTransactions(),
    ensureSocketConnected()
  ];
  if (state.profile?.role === "admin") {
    sideEffects.push(fetchAdminOpsData());
  }

  const results = await Promise.allSettled(sideEffects);
  const failed = results.find((entry) => entry.status === "rejected");
  if (failed) {
    state.lobbyStatus = failed.reason?.message || "Dang nhap thanh cong, nhung mot so du lieu phu chua tai duoc.";
  }
  render();
}
async function fetchProfile() {
  const response = await fetch(`${state.session.backendUrl}/api/profile`, {
    headers: {
      Authorization: `Bearer ${state.session.token}`
    }
  });
  const payload = await response.json();
  if (!response.ok || !payload.success) {
    throw new Error(payload.error?.message || "Khong tai duoc profile");
  }
  state.profile = payload.data;
}

async function ensureSocketConnected() {
  if (state.socket?.connected) return;
  await loadSocketIoClient(state.session.backendUrl);
  await new Promise((resolve, reject) => {
    const socket = window.io(state.session.backendUrl, {
      auth: {
        token: state.session.token
      },
      transports: ["websocket", "polling"]
    });
    wireSocketEvents(socket);

    const cleanup = () => {
      socket.off("connect", handleConnect);
      socket.off("connect_error", handleError);
    };

    const handleConnect = () => {
      cleanup();
      state.socket = socket;
      state.socketStatus = "online";
      state.lobbyStatus = "Da ket noi backend. San sang tim tran.";
      pushEvent("system", "Ket noi realtime thanh cong.");
      resolve();
    };

    const handleError = (error) => {
      cleanup();
      reject(new Error(error.message || "Khong ket noi duoc realtime server"));
    };

    socket.on("connect", handleConnect);
    socket.on("connect_error", handleError);
  });
}

function wireSocketEvents(socket) {
  socket.on("connect", () => {
    const wasRecovering = state.socketStatus === "reconnecting";
    state.socketStatus = "online";
    if (wasRecovering) {
      state.lobbyStatus = "Da ket noi lai backend.";
      pushEvent("reconnect", "Da ket noi lai va dang dong bo trang thai.");
      socket.emit("GET_GAME_STATE");
    }
    render();
  });

  socket.on("disconnect", () => {
    state.socketStatus = state.session ? "reconnecting" : "offline";
    state.lobbyStatus = "Mat ket noi realtime. Dang cho ket noi lai...";
    pushEvent("disconnect", "Mat ket noi realtime.");
    render();
  });

  socket.on("CONNECTED", () => {
    state.socketStatus = "online";
    ensureAudioContext();
    pushEvent("system", "Backend da xac thuc ket noi socket.");
    render();
  });

  socket.on("RECONNECT_OK", (payload) => {
    state.match.roomId = payload.roomId;
    state.match.playerColor = payload.playerColor;
    state.match.opponent = payload.opponent;
    state.match.chatMessages = payload.chatMessages || [];
    state.match.drawOfferedByOpponent = Boolean(payload.drawOfferedByOpponent);
    pushEvent("reconnect", `Da quay lai phong ${payload.roomId}.`);
    render();
  });

  socket.on("MATCHMAKING_WAITING", (payload) => {
    state.lobbyStatus = payload.message || "Dang tim doi thu";
    pushEvent("queue", state.lobbyStatus);
    render();
  });

  socket.on("MATCH_FOUND", (payload) => {
    state.matchmakingMode = payload.mode || state.matchmakingMode;
    state.replay = null;
    state.match.roomId = payload.roomId;
    state.match.playerColor = payload.playerColor;
    state.match.opponent = payload.opponent;
    state.match.chatDraft = "";
    state.match.chatMessages = payload.chatMessages || [];
    state.match.drawOfferedByOpponent = false;
    state.selectedSquare = null;
    state.lobbyStatus = `Da tim thay tran voi ${payload.opponent.username}`;
    pushEvent("match", state.lobbyStatus);
    render();
  });

  socket.on("MOVE_ACCEPTED", () => {
    window.clearTimeout(scheduleMoveSound.timeoutId);
    scheduleMoveSound.timeoutId = window.setTimeout(() => {
      playUiSound("move");
    }, 90);
  });

  socket.on("MATCH_CANCELLED", () => {
    state.lobbyStatus = "Da huy tim tran.";
    pushEvent("queue", "Da huy tim tran.");
    render();
  });

  socket.on("GAME_STATE", (payload) => {
    const previousTurn = state.match.gameState?.currentTurn || null;
    const previousInCheck = Boolean(state.match.gameState?.inCheck);
    state.replay = null;
    state.match.gameState = payload;
    if (!state.match.roomId) {
      state.match.roomId = payload.roomId;
    }
    if (payload.status === "finished") {
      window.clearTimeout(scheduleMoveSound.timeoutId);
      state.lobbyStatus = payload.winnerText || "Tran dau ket thuc";
      state.match.lastCheckTurn = null;
      state.match.checkFlashUntil = 0;
    } else if (payload.inCheck) {
      state.lobbyStatus = `Chi\u1ebfu t\u01b0\u1edbng! ${formatColor(payload.currentTurn)} \u0111ang b\u1ecb chi\u1ebfu.`;
      if (!previousInCheck || previousTurn !== payload.currentTurn) {
        window.clearTimeout(scheduleMoveSound.timeoutId);
        pushEvent("check", state.lobbyStatus);
        playUiSound("check");
        triggerCheckFlash();
      }
      state.match.lastCheckTurn = payload.currentTurn;
    } else if (state.match.lastCheckTurn) {
      state.match.lastCheckTurn = null;
      state.match.checkFlashUntil = 0;
    }
    render();
  });

  socket.on("CHAT_MESSAGE", (payload) => {
    if (payload.userId === state.profile?.userId) {
      const existingIndex = (state.match.chatMessages || []).findIndex((item) => item.pending && item.text === payload.text);
      if (existingIndex >= 0) {
        const nextMessages = [...state.match.chatMessages];
        nextMessages.splice(existingIndex, 1, payload);
        state.match.chatMessages = nextMessages.slice(-30);
      } else {
        state.match.chatMessages = [...(state.match.chatMessages || []), payload].slice(-30);
      }
    } else {
      state.match.chatMessages = [...(state.match.chatMessages || []), payload].slice(-30);
    }
    if (payload.userId !== state.profile?.userId) {
      playUiSound("chat");
    }
    render();
  });

  socket.on("CHAT_ERROR", (payload) => {
    state.lobbyStatus = payload.message || "Kh\u00f4ng th\u1ec3 g\u1eedi tin nh\u1eafn.";
    pushEvent("error", state.lobbyStatus);
    render();
  });

  socket.on("DRAW_OFFERED", (payload) => {
    state.match.drawOfferedByOpponent = payload.fromUserId !== state.profile.userId;
    const text = payload.fromUserId === state.profile.userId
      ? "Da gui de nghi hoa."
      : `${payload.fromUsername} dang xin hoa. Bam 'Xin hoa' de chap nhan hoac 'Tu choi hoa'.`;
    state.lobbyStatus = text;
    pushEvent("draw", text);
    render();
  });

  socket.on("DRAW_RESOLVED", (payload) => {
    state.match.drawOfferedByOpponent = false;
    const text = payload.result === "accepted"
      ? "De nghi hoa da duoc chap nhan."
      : `De nghi hoa da bi tu choi boi ${payload.by}.`;
    state.lobbyStatus = text;
    pushEvent("draw", text);
    render();
  });

  socket.on("OPPONENT_DISCONNECTED", (payload) => {
    const seconds = Math.round((payload.forfeitInMs || 0) / 1000);
    const text = `Doi thu mat ket noi. Neu khong quay lai trong ${seconds}s se bi xu thua.`;
    state.lobbyStatus = text;
    pushEvent("disconnect", text);
    render();
  });

  socket.on("OPPONENT_RECONNECTED", (payload) => {
    const text = `${payload.username} da quay lai tran.`;
    state.lobbyStatus = text;
    pushEvent("reconnect", text);
    render();
  });

  socket.on("INVALID_MOVE", (payload) => {
    state.lobbyStatus = payload.message || "Nuoc di khong hop le";
    pushEvent("error", state.lobbyStatus);
    render();
  });

  socket.on("WATCHING_MATCH", (payload) => {
    state.matchmakingMode = payload.mode || "live";
    state.match.roomId = payload.roomId;
    state.match.playerColor = null;
    state.match.opponent = payload.players?.find((player) => !player.isBot) || null;
    state.lobbyStatus = `Dang xem tran ${payload.roomId}`;
    pushEvent("watch", `Dang spectate tran ${payload.roomId}.`);
    render();
  });

  socket.on("INVALID_WATCH", (payload) => {
    state.lobbyStatus = payload.message || "Khong the spectate tran nay";
    pushEvent("error", state.lobbyStatus);
    render();
  });

  socket.on("GAME_END", (payload) => {
    state.lobbyStatus = payload.winnerText || "Tran dau ket thuc";
    state.matchEndModal = payload;
    playUiSound(getEndSoundKind(payload));
    if (payload.profiles) {
      const myProfile =
        payload.profiles.red?.userId === state.profile.userId
          ? payload.profiles.red
          : payload.profiles.black?.userId === state.profile.userId
            ? payload.profiles.black
            : null;
      if (myProfile) {
        state.profile = {
          ...state.profile,
          elo: myProfile.elo,
          rank: myProfile.rank,
          coins: myProfile.coins,
          stats: myProfile.stats
        };
      }
    }
    pushEvent(
      "end",
      `${payload.winnerText || "Tran dau ket thuc"}${payload.resultType ? ` | ${payload.resultType}` : ""}${payload.eloSummary ? ` | Elo red ${payload.eloSummary.red}, black ${payload.eloSummary.black}` : ""}`
    );
    void fetchLobbyData();
    void fetchProfile();
    render();
  });
}

async function findMatch(mode = "casual") {
  if (!state.session) return alert("Ban can dang nhap de tim tran.");
  
  if (!state.socket || !state.socket.connected) {
    state.lobbyStatus = "Dang ket noi lai server...";
    render();
    try {
      await ensureSocketConnected();
    } catch (e) {
      alert("Khong the ket noi den server.");
      return;
    }
  }

  resetMatchUi();
  state.matchmakingMode = mode;
  state.lobbyStatus = `Dang tim doi thu ${mode}...`;
  state.socket.emit("FIND_MATCH", { mode });
  render();
}

async function playWithBot() {
  if (!state.session) return alert("Ban can dang nhap de choi.");
  
  if (!state.socket || !state.socket.connected) {
    state.lobbyStatus = "Dang ket noi lai server...";
    render();
    try {
      await ensureSocketConnected();
    } catch (e) {
      alert("Khong the ket noi den server. Vui long kiem tra backend.");
      return;
    }
  }

  resetMatchUi();
  state.lobbyStatus = "Dang tao tran voi bot tren server...";
  state.socket.emit("PLAY_WITH_BOT", { mode: state.matchmakingMode });
  render();
}

function cancelMatch() {
  if (!state.socket) return;
  state.socket.emit("CANCEL_MATCH");
}

function requestDraw() {
  if (state.replay || isSpectatingLive()) {
    state.lobbyStatus = "Ch\u1ee9c n\u0103ng h\u00f2a ch\u1ec9 d\u00f9ng trong v\u00e1n \u0111\u1ea5u tr\u1ef1c ti\u1ebfp.";
    pushEvent("draw", state.lobbyStatus);
    render();
    return;
  }
  if (!state.socket?.connected) {
    state.lobbyStatus = "Socket ch\u01b0a k\u1ebft n\u1ed1i. H\u00e3y th\u1eed k\u1ebft n\u1ed1i l\u1ea1i.";
    pushEvent("error", state.lobbyStatus);
    render();
    return;
  }
  if (!state.match.roomId || !state.match.gameState || state.match.gameState.status === "finished") {
    state.lobbyStatus = "Kh\u00f4ng c\u00f3 v\u00e1n \u0111\u1ea5u \u0111ang di\u1ec5n ra \u0111\u1ec3 xin h\u00f2a.";
    pushEvent("draw", state.lobbyStatus);
    render();
    return;
  }
  state.socket.emit("REQUEST_DRAW");
  state.lobbyStatus = state.match.drawOfferedByOpponent
    ? "\u0110\u00e3 ch\u1ea5p nh\u1eadn \u0111\u1ec1 ngh\u1ecb h\u00f2a."
    : "\u0110\u00e3 g\u1eedi \u0111\u1ec1 ngh\u1ecb h\u00f2a.";
  pushEvent("draw", state.lobbyStatus);
  render();
}

function rejectDraw() {
  if (!state.socket) return;
  state.socket.emit("REJECT_DRAW");
}

function resignMatch() {
  if (state.replay || isSpectatingLive()) {
    state.lobbyStatus = "Kh\u00f4ng th\u1ec3 xin thua khi \u0111ang xem replay ho\u1eb7c spectate.";
    pushEvent("resign", state.lobbyStatus);
    render();
    return;
  }
  if (!state.socket?.connected) {
    state.lobbyStatus = "Socket ch\u01b0a k\u1ebft n\u1ed1i. H\u00e3y th\u1eed k\u1ebft n\u1ed1i l\u1ea1i.";
    pushEvent("error", state.lobbyStatus);
    render();
    return;
  }
  if (!state.match.roomId || !state.match.gameState || state.match.gameState.status === "finished") {
    state.lobbyStatus = "Kh\u00f4ng c\u00f3 v\u00e1n \u0111\u1ea5u \u0111ang di\u1ec5n ra \u0111\u1ec3 xin thua.";
    pushEvent("resign", state.lobbyStatus);
    render();
    return;
  }
  state.socket.emit("RESIGN");
  state.lobbyStatus = "\u0110\u00e3 g\u1eedi y\u00eau c\u1ea7u xin thua.";
  pushEvent("resign", state.lobbyStatus);
  render();
}

function reconnectSocket() {
  if (!state.session) return;
  if (state.socket) {
    state.socket.connect();
    state.lobbyStatus = "Dang thu ket noi lai...";
    pushEvent("system", "Da gui yeu cau ket noi lai.");
    render();
    return;
  }
  ensureSocketConnected().catch((error) => {
    state.lobbyStatus = error.message;
    pushEvent("error", error.message);
    render();
  });
}

function sendChatMessage() {
  const text = (state.match.chatDraft || "").trim();
  if (!text) return;
  if (state.replay || isSpectatingLive()) return;
  if (!state.socket?.connected || !state.match.roomId) {
    state.lobbyStatus = "Kh\u00f4ng th\u1ec3 g\u1eedi chat khi ch\u01b0a k\u1ebft n\u1ed1i ph\u00f2ng.";
    pushEvent("error", state.lobbyStatus);
    render();
    return;
  }
  state.match.chatMessages = [...(state.match.chatMessages || []), {
    userId: state.profile?.userId,
    username: state.profile?.username || "B\u1ea1n",
    text,
    createdAt: new Date().toISOString(),
    pending: true
  }].slice(-30);
  state.socket.emit("SEND_CHAT", { text });
  state.match.chatDraft = "";
  if (isBotOpponent()) {
    const replySeed = text;
    window.clearTimeout(sendChatMessage.botReplyTimeoutId);
    sendChatMessage.botReplyTimeoutId = window.setTimeout(() => {
      const latestIncoming = (state.match.chatMessages || []).findLast?.((item) => item.userId !== state.profile?.userId);
      if (latestIncoming && Date.now() - Date.parse(latestIncoming.createdAt || 0) < 1500) return;
      state.match.chatMessages = [...(state.match.chatMessages || []), {
        userId: state.match.opponent?.userId || "bot_local",
        username: state.match.opponent?.username || "manual_bot",
        text: pickLocalBotReply(replySeed),
        createdAt: new Date().toISOString()
      }].slice(-30);
      playUiSound("chat");
      render();
    }, 700);
  }
  render();
}

function scheduleMoveSound() {}

function onSquareClick(square) {
  const gameState = state.match.gameState;
  if (!gameState || gameState.status !== "playing") return;
  if (state.replay || isSpectatingLive()) return;
  if (gameState.currentTurn !== state.match.playerColor) {
    state.lobbyStatus = "Dang cho doi thu di.";
    render();
    return;
  }

  const piece = gameState.board[square];
  if (!state.selectedSquare) {
    if (!piece || piece.color !== state.match.playerColor) {
      state.lobbyStatus = "Hay chon quan co cua ban.";
      render();
      return;
    }
    state.selectedSquare = square;
    render();
    return;
  }

  if (state.selectedSquare === square) {
    state.selectedSquare = null;
    render();
    return;
  }

  if (piece && piece.color === state.match.playerColor) {
    state.selectedSquare = square;
    render();
    return;
  }

  const legalMoves = generateLegalMoves(gameState.board, state.match.playerColor, state.selectedSquare);
  const target = legalMoves.find((move) => move.to === square);
  if (!target) {
    state.lobbyStatus = "Nuoc di nay khong hop le.";
    render();
    return;
  }

  state.socket.emit("MOVE", {
    from: state.selectedSquare,
    to: square
  });
  state.selectedSquare = null;
  render();
}

function getSelectedLegalTargets() {
  const gameState = state.match.gameState;
  if (!gameState || !state.selectedSquare) return [];
  if (gameState.currentTurn !== state.match.playerColor) return [];
  return generateLegalMoves(gameState.board, state.match.playerColor, state.selectedSquare);
}

function buildMatchBanner(gameState) {
  if (gameState.status === "finished") {
    return gameState.winnerText || "Tran dau ket thuc.";
  }
  if (gameState.inCheck) {
    return `Chi\u1ebfu t\u01b0\u1edbng! ${formatColor(gameState.currentTurn)} \u0111ang b\u1ecb chi\u1ebfu.`;
  }
  if (state.replay) {
    return "Replay dang mo. Dung timeline de di chuyen qua tung nuoc.";
  }
  if (isSpectatingLive()) {
    return "Ban dang spectate live. Trang thai ban co se duoc dong bo theo room.";
  }
  if (state.match.drawOfferedByOpponent) {
    return "Doi thu dang xin hoa. Bam 'Xin hoa' de chap nhan hoac 'Tu choi hoa'.";
  }
  if (gameState.currentTurn === state.match.playerColor) {
    return "Den luot ban. Chon quan va gui MOVE len server.";
  }
  return "Dang cho doi thu di.";
}

function resetMatchUi() {
  state.selectedSquare = null;
  state.replay = null;
  window.clearTimeout(triggerCheckFlash.timeoutId);
  window.clearTimeout(scheduleMoveSound.timeoutId);
  window.clearTimeout(sendChatMessage.botReplyTimeoutId);
  state.match = {
    roomId: null,
    playerColor: null,
    opponent: null,
    gameState: null,
    chatDraft: "",
    chatMessages: [],
    drawOfferedByOpponent: false,
    lastCheckTurn: null,
    checkFlashUntil: 0
  };
}

function isBotIdentity(info) {
  if (!info) return false;
  const username = String(info.username || "").toLowerCase();
  const userId = String(info.userId || "").toLowerCase();
  return Boolean(info.isBot || username.includes("bot") || userId.startsWith("bot_"));
}

function isBotOpponent() {
  return isBotIdentity(state.match.opponent);
}

function pickLocalBotReply(text) {
  const normalized = String(text || "").toLowerCase();
  if (normalized.includes("chao")) return "Chào đạo hữu, mời đi trước.";
  if (normalized.includes("hay")) return "Nước cờ đó khá hay, để ta ứng biến.";
  if (normalized.includes("hoa")) return "Ván này vẫn còn thú vị, thử thêm vài nước nữa nhé.";
  if (normalized.includes("chiếu")) return "Ta đã thấy thế cờ rồi, cứ bình tĩnh.";
  return "Ta đã nhận được lời nhắn, mời tiếp chiêu.";
}

function toggleSound() {
  state.soundEnabled = !state.soundEnabled;
  if (state.soundEnabled) {
    ensureAudioContext();
    playUiSound("toggle");
  }
  render();
}

function ensureAudioContext() {
  if (state.audioContext) return state.audioContext;
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return null;
  state.audioContext = new AudioCtor();
  return state.audioContext;
}

function getAudioOutput(audio) {
  if (state.audioMasterGain) return state.audioMasterGain;
  const master = audio.createGain();
  master.gain.value = 1.85;
  master.connect(audio.destination);
  state.audioMasterGain = master;
  return master;
}

function playUiSound(kind = "move") {
  if (!state.soundEnabled) return;
  const audio = ensureAudioContext();
  if (!audio) return;
  if (audio.state === "suspended") {
    audio.resume().catch(() => {});
  }
  const output = getAudioOutput(audio);

  if (kind === "move") {
    const startAt = audio.currentTime + 0.01;
    const bufferSize = Math.max(1, Math.floor(audio.sampleRate * 0.075));
    const noiseBuffer = audio.createBuffer(1, bufferSize, audio.sampleRate);
    const channel = noiseBuffer.getChannelData(0);
    for (let index = 0; index < bufferSize; index += 1) {
      const decay = 1 - index / bufferSize;
      channel[index] = (Math.random() * 2 - 1) * decay;
    }

    const noiseSource = audio.createBufferSource();
    noiseSource.buffer = noiseBuffer;

    const noiseFilter = audio.createBiquadFilter();
    noiseFilter.type = "bandpass";
    noiseFilter.frequency.setValueAtTime(780, startAt);
    noiseFilter.Q.value = 0.85;

    const noiseLowpass = audio.createBiquadFilter();
    noiseLowpass.type = "lowpass";
    noiseLowpass.frequency.setValueAtTime(1200, startAt);

    const noiseGain = audio.createGain();
    noiseGain.gain.setValueAtTime(0.0001, startAt);
    noiseGain.gain.exponentialRampToValueAtTime(0.24, startAt + 0.003);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.07);

    const thumpOsc = audio.createOscillator();
    thumpOsc.type = "sine";
    thumpOsc.frequency.setValueAtTime(168, startAt);
    thumpOsc.frequency.exponentialRampToValueAtTime(108, startAt + 0.095);

    const thumpGain = audio.createGain();
    thumpGain.gain.setValueAtTime(0.0001, startAt);
    thumpGain.gain.exponentialRampToValueAtTime(0.2, startAt + 0.006);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.11);

    noiseSource.connect(noiseFilter);
    noiseFilter.connect(noiseLowpass);
    noiseLowpass.connect(noiseGain);
    noiseGain.connect(output);

    thumpOsc.connect(thumpGain);
    thumpGain.connect(output);

    noiseSource.start(startAt);
    noiseSource.stop(startAt + 0.075);
    thumpOsc.start(startAt);
    thumpOsc.stop(startAt + 0.115);
    return;
  }

  if (kind === "check") {
    const startAt = audio.currentTime + 0.01;
    output.gain.cancelScheduledValues(startAt);
    output.gain.setValueAtTime(output.gain.value, startAt);
    output.gain.exponentialRampToValueAtTime(3.25, startAt + 0.01);
    output.gain.exponentialRampToValueAtTime(2.55, startAt + 0.16);
    output.gain.exponentialRampToValueAtTime(1.9, startAt + 1.42);
    const bufferSize = Math.max(1, Math.floor(audio.sampleRate * 0.74));
    const noiseBuffer = audio.createBuffer(1, bufferSize, audio.sampleRate);
    const channel = noiseBuffer.getChannelData(0);
    for (let index = 0; index < bufferSize; index += 1) {
      const progress = index / bufferSize;
      const decay = Math.pow(1 - progress, 4.2);
      channel[index] = (Math.random() * 2 - 1) * decay * 0.72;
    }

    const noiseSource = audio.createBufferSource();
    noiseSource.buffer = noiseBuffer;

    const noiseFilter = audio.createBiquadFilter();
    noiseFilter.type = "lowpass";
    noiseFilter.frequency.setValueAtTime(95, startAt);
    noiseFilter.Q.value = 0.4;

    const noiseGain = audio.createGain();
    noiseGain.gain.setValueAtTime(0.0001, startAt);
    noiseGain.gain.exponentialRampToValueAtTime(0.5, startAt + 0.006);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.82);

    const drumOsc = audio.createOscillator();
    drumOsc.type = "sine";
    drumOsc.frequency.setValueAtTime(38, startAt);
    drumOsc.frequency.exponentialRampToValueAtTime(14, startAt + 1.28);

    const drumGain = audio.createGain();
    drumGain.gain.setValueAtTime(0.0001, startAt);
    drumGain.gain.exponentialRampToValueAtTime(1.58, startAt + 0.012);
    drumGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 1.34);

    const boomOsc = audio.createOscillator();
    boomOsc.type = "triangle";
    boomOsc.frequency.setValueAtTime(54, startAt + 0.02);
    boomOsc.frequency.exponentialRampToValueAtTime(20, startAt + 1.08);

    const boomGain = audio.createGain();
    boomGain.gain.setValueAtTime(0.0001, startAt + 0.02);
    boomGain.gain.exponentialRampToValueAtTime(0.32, startAt + 0.05);
    boomGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 1.16);

    const rumbleOsc = audio.createOscillator();
    rumbleOsc.type = "sine";
    rumbleOsc.frequency.setValueAtTime(24, startAt + 0.06);
    rumbleOsc.frequency.exponentialRampToValueAtTime(14, startAt + 1.4);

    const rumbleGain = audio.createGain();
    rumbleGain.gain.setValueAtTime(0.0001, startAt + 0.06);
    rumbleGain.gain.exponentialRampToValueAtTime(0.34, startAt + 0.14);
    rumbleGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 1.46);

    noiseSource.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(output);

    drumOsc.connect(drumGain);
    drumGain.connect(output);

    boomOsc.connect(boomGain);
    boomGain.connect(output);

    rumbleOsc.connect(rumbleGain);
    rumbleGain.connect(output);

    noiseSource.start(startAt);
    noiseSource.stop(startAt + 0.82);
    drumOsc.start(startAt);
    drumOsc.stop(startAt + 1.34);
    boomOsc.start(startAt + 0.02);
    boomOsc.stop(startAt + 1.16);
    rumbleOsc.start(startAt + 0.06);
    rumbleOsc.stop(startAt + 1.46);
    return;
  }

  if (kind === "end_win") {
    const startAt = audio.currentTime + 0.01;
    output.gain.cancelScheduledValues(startAt);
    output.gain.setValueAtTime(output.gain.value, startAt);
    output.gain.exponentialRampToValueAtTime(2.3, startAt + 0.02);
    output.gain.exponentialRampToValueAtTime(1.85, startAt + 1.6);

    const chord = [392, 523, 659];
    chord.forEach((frequency, index) => {
      const noteAt = startAt + index * 0.11;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      const shimmer = audio.createOscillator();
      const shimmerGain = audio.createGain();

      osc.type = "triangle";
      osc.frequency.setValueAtTime(frequency, noteAt);
      osc.frequency.exponentialRampToValueAtTime(frequency * 0.985, noteAt + 1.3);

      gain.gain.setValueAtTime(0.0001, noteAt);
      gain.gain.exponentialRampToValueAtTime(0.18, noteAt + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, noteAt + 1.28);

      shimmer.type = "sine";
      shimmer.frequency.setValueAtTime(frequency * 2, noteAt + 0.02);
      shimmer.frequency.exponentialRampToValueAtTime(frequency * 1.5, noteAt + 0.85);

      shimmerGain.gain.setValueAtTime(0.0001, noteAt + 0.02);
      shimmerGain.gain.exponentialRampToValueAtTime(0.05, noteAt + 0.08);
      shimmerGain.gain.exponentialRampToValueAtTime(0.0001, noteAt + 0.92);

      osc.connect(gain);
      gain.connect(output);
      shimmer.connect(shimmerGain);
      shimmerGain.connect(output);

      osc.start(noteAt);
      osc.stop(noteAt + 1.3);
      shimmer.start(noteAt + 0.02);
      shimmer.stop(noteAt + 0.92);
    });

    const gongOsc = audio.createOscillator();
    const gongGain = audio.createGain();
    gongOsc.type = "sine";
    gongOsc.frequency.setValueAtTime(146, startAt);
    gongOsc.frequency.exponentialRampToValueAtTime(96, startAt + 1.4);
    gongGain.gain.setValueAtTime(0.0001, startAt);
    gongGain.gain.exponentialRampToValueAtTime(0.26, startAt + 0.04);
    gongGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 1.45);
    gongOsc.connect(gongGain);
    gongGain.connect(output);
    gongOsc.start(startAt);
    gongOsc.stop(startAt + 1.45);
    return;
  }

  if (kind === "end_lose") {
    const startAt = audio.currentTime + 0.01;
    output.gain.cancelScheduledValues(startAt);
    output.gain.setValueAtTime(output.gain.value, startAt);
    output.gain.exponentialRampToValueAtTime(2.0, startAt + 0.015);
    output.gain.exponentialRampToValueAtTime(1.85, startAt + 0.85);

    const bassOsc = audio.createOscillator();
    bassOsc.type = "sine";
    bassOsc.frequency.setValueAtTime(184, startAt);
    bassOsc.frequency.exponentialRampToValueAtTime(92, startAt + 0.6);

    const bassGain = audio.createGain();
    bassGain.gain.setValueAtTime(0.0001, startAt);
    bassGain.gain.exponentialRampToValueAtTime(0.22, startAt + 0.025);
    bassGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.72);

    const lowOsc = audio.createOscillator();
    lowOsc.type = "triangle";
    lowOsc.frequency.setValueAtTime(110, startAt + 0.03);
    lowOsc.frequency.exponentialRampToValueAtTime(62, startAt + 0.7);

    const lowGain = audio.createGain();
    lowGain.gain.setValueAtTime(0.0001, startAt + 0.03);
    lowGain.gain.exponentialRampToValueAtTime(0.14, startAt + 0.06);
    lowGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.78);

    bassOsc.connect(bassGain);
    bassGain.connect(output);
    lowOsc.connect(lowGain);
    lowGain.connect(output);

    bassOsc.start(startAt);
    bassOsc.stop(startAt + 0.72);
    lowOsc.start(startAt + 0.03);
    lowOsc.stop(startAt + 0.78);
    return;
  }

  if (kind === "end_draw") {
    kind = "end";
  }

  if (kind === "end") {
    const startAt = audio.currentTime + 0.01;
    output.gain.cancelScheduledValues(startAt);
    output.gain.setValueAtTime(output.gain.value, startAt);
    output.gain.exponentialRampToValueAtTime(2.05, startAt + 0.02);
    output.gain.exponentialRampToValueAtTime(1.85, startAt + 1.2);

    const chord = [349, 440, 523];
    chord.forEach((frequency, index) => {
      const noteAt = startAt + index * 0.09;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(frequency, noteAt);
      osc.frequency.exponentialRampToValueAtTime(frequency * 0.985, noteAt + 1.05);
      gain.gain.setValueAtTime(0.0001, noteAt);
      gain.gain.exponentialRampToValueAtTime(0.14, noteAt + 0.028);
      gain.gain.exponentialRampToValueAtTime(0.0001, noteAt + 1.02);
      osc.connect(gain);
      gain.connect(output);
      osc.start(noteAt);
      osc.stop(noteAt + 1.05);
    });
    return;
  }

  const presets = {
    chat: [660, 880],
    toggle: [540]
  };
  const notes = presets[kind] || presets.move;
  const startAt = audio.currentTime + 0.01;
  notes.forEach((frequency, index) => {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = kind === "check" ? "triangle" : "sine";
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, startAt + index * 0.11);
    gain.gain.exponentialRampToValueAtTime(kind === "chat" ? 0.04 : 0.06, startAt + index * 0.11 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + index * 0.11 + 0.12);
    oscillator.connect(gain);
    gain.connect(output);
    oscillator.start(startAt + index * 0.11);
    oscillator.stop(startAt + index * 0.11 + 0.13);
  });
}

function pushEvent(kind, message) {
  state.notifications = [
    {
      kind,
      message,
      time: new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    },
    ...state.notifications
  ].slice(0, 12);
}

function renderLobbyDetailModal() {
  const detail = state.lobbyDetailModal;
  const overlay = el("div", { className: "overlay", onClick: closeLobbyDetailModal });
  const modal = el("div", { className: "modal modal--lobby-detail" });
  modal.addEventListener("click", (event) => event.stopPropagation());

  const stats = el("div", { className: "royal-detail-stats" });
  (detail.stats || []).forEach(([label, value]) => {
    stats.append(
      el("div", { className: "royal-detail-stat" },
        el("strong", { text: label }),
        el("span", { text: value })
      )
    );
  });

  const actions = el("div", { className: "button-row" });
  (detail.actions || []).forEach((action) => {
    actions.append(el("button", {
      className: "button",
      type: "button",
      text: action.label,
      onClick: () => {
        closeLobbyDetailModal();
        action.onClick?.();
      }
    }));
  });
  actions.append(el("button", { className: "ghost-button", type: "button", text: "Đóng", onClick: closeLobbyDetailModal }));

  const art = el("div", { className: `royal-detail-art ${detail.artClass || "royal-detail-art--default"}` },
    detail.iconClass ? icon(detail.iconClass) : icon("fa-solid fa-chess-rook")
  );

  modal.append(
    art,
    el("p", { className: "eyebrow royal-detail-eyebrow", text: detail.eyebrow || "Chi tiết" }),
    el("h2", { className: "modal-title royal-detail-title", text: detail.title || "Mục đại sảnh" }),
    el("p", { className: "helper-text royal-detail-copy", text: detail.description || "" }),
    stats,
    actions
  );

  overlay.append(modal);
  return overlay;
}

function renderEndGameModal() {
  const m = state.matchEndModal;
  const summaryText = getEndGameSummaryText(m);
  const resultLabel = getEndGameResultLabel(m);
  const eloText = getEndGameEloText(m);
  const coinText = state.profile?.coins != null ? String(state.profile.coins) : "0";
  const overlay = el("div", { className: "overlay" });
  const modal = el("div", { className: "modal" });

  modal.append(
    el("h2", { className: "modal-title", text: "K\u1ebft Th\u00fac Tr\u1eadn \u0110\u1ea5u" }),
    el("div", { className: "modal-body" },
      el("p", { className: "helper-text", text: summaryText }),
      el("div", { className: "reward-list" },
        renderRewardItem("K\u1ebft qu\u1ea3", resultLabel),
        renderRewardItem("Thay \u0111\u1ed5i Elo", eloText),
        renderRewardItem("S\u1ed1 d\u01b0 Coin m\u1edbi", coinText)
      )
    ),
    el("button", {
      className: "button",
      text: "V\u1ec1 \u0111\u1ea1i s\u1ea3nh",
      onClick: () => {
        state.matchEndModal = null;
        resetMatchUi();
        state.lobbyStatus = "\u0110\u00e3 quay v\u1ec1 \u0111\u1ea1i s\u1ea3nh.";
        render();
      }
    })
  );

  overlay.append(modal);
  return overlay;
}

function getPlayerNameByColor(color, modalPayload) {
  if (!color) return null;
  const profiles = modalPayload?.profiles || {};
  if (profiles[color]?.username) return profiles[color].username;
  if (state.match.playerColor === color && state.profile?.username) return state.profile.username;
  if (state.match.playerColor && oppositeClientColor(state.match.playerColor) === color && state.match.opponent?.username) {
    return state.match.opponent.username;
  }
  return color === "red" ? "B\u00ean \u0111\u1ecf" : "B\u00ean \u0111en";
}

function getEndGameSummaryText(modalPayload) {
  if (!modalPayload) return "V\u00e1n \u0111\u1ea5u \u0111\u00e3 k\u1ebft th\u00fac.";
  const winnerName = getPlayerNameByColor(modalPayload.winner, modalPayload);
  switch (modalPayload.resultType) {
    case "checkmate":
      return winnerName ? `${winnerName} th\u1eafng b\u1eb1ng chi\u1ebfu b\u00ed.` : "V\u00e1n \u0111\u1ea5u k\u1ebft th\u00fac b\u1eb1ng chi\u1ebfu b\u00ed.";
    case "stalemate":
      return winnerName ? `${winnerName} th\u1eafng v\u00ec \u0111\u1ed1i th\u1ee7 h\u1ebft n\u01b0\u1edbc \u0111i h\u1ee3p l\u1ec7.` : "V\u00e1n \u0111\u1ea5u k\u1ebft th\u00fac do h\u1ebft n\u01b0\u1edbc \u0111i h\u1ee3p l\u1ec7.";
    case "resign":
      return winnerName ? `${winnerName} th\u1eafng do \u0111\u1ed1i th\u1ee7 xin thua.` : "V\u00e1n \u0111\u1ea5u k\u1ebft th\u00fac do xin thua.";
    case "draw_agreement":
      return "Hai b\u00ean \u0111\u1ed3ng \u00fd h\u00f2a.";
    case "repetition":
      return "V\u00e1n \u0111\u1ea5u h\u00f2a do l\u1eb7p l\u1ea1i th\u1ebf c\u1edd 3 l\u1ea7n.";
    case "disconnect_forfeit":
      return winnerName ? `${winnerName} th\u1eafng do \u0111\u1ed1i th\u1ee7 m\u1ea5t k\u1ebft n\u1ed1i qu\u00e1 l\u00e2u.` : "V\u00e1n \u0111\u1ea5u k\u1ebft th\u00fac do x\u1eed thua v\u00ec m\u1ea5t k\u1ebft n\u1ed1i.";
    default:
      return modalPayload.winnerText || "V\u00e1n \u0111\u1ea5u \u0111\u00e3 k\u1ebft th\u00fac.";
  }
}

function getEndGameResultLabel(modalPayload) {
  switch (modalPayload?.resultType) {
    case "checkmate":
      return "Chi\u1ebfu b\u00ed";
    case "stalemate":
      return "H\u1ebft n\u01b0\u1edbc \u0111i";
    case "resign":
      return "Xin thua";
    case "draw_agreement":
      return "H\u00f2a th\u1ecfa thu\u1eadn";
    case "repetition":
      return "H\u00f2a l\u1eb7p l\u1ea1i th\u1ebf c\u1edd";
    case "disconnect_forfeit":
      return "X\u1eed thua do m\u1ea5t k\u1ebft n\u1ed1i";
    default:
      return "Ho\u00e0n t\u1ea5t";
  }
}

function getEndSoundKind(payload) {
  if (!payload) return "end_draw";
  if (!payload.winner || !state.match.playerColor) return "end_draw";
  return payload.winner === state.match.playerColor ? "end_win" : "end_lose";
}

function getEndGameEloText(modalPayload) {
  if (!modalPayload?.eloSummary) return "Kh\u00f4ng thay \u0111\u1ed5i";
  const redName = getPlayerNameByColor("red", modalPayload);
  const blackName = getPlayerNameByColor("black", modalPayload);
  const redDelta = `${modalPayload.eloSummary.red > 0 ? "+" : ""}${modalPayload.eloSummary.red}`;
  const blackDelta = `${modalPayload.eloSummary.black > 0 ? "+" : ""}${modalPayload.eloSummary.black}`;
  return `${redName}: ${redDelta}, ${blackName}: ${blackDelta}`;
}

function oppositeClientColor(color) {
  return color === RED ? BLACK : RED;
}
function renderRewardItem(label, value) {
  return el("div", { className: "reward-item" },
    el("strong", { text: label }),
    el("span", { text: value })
  );
}

async function logout({ rerender = false, preserveAuthMessage = false } = {}) {
  const session = state.session;
  if (state.socket) {
    state.socket.disconnect();
  }

  if (session?.backendUrl && session?.token) {
    try {
      await fetch(`${session.backendUrl}/api/logout`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.token}`
        }
      });
    } catch {
      // Best-effort logout on the client even if the backend is unreachable.
    }
  }

  state.socket = null;
  state.socketStatus = "offline";
  state.session = null;
  state.profile = null;
  state.lobbyDetailModal = null;
  if (!preserveAuthMessage) {
    state.authMessage = "";
  }
  state.notifications = [];
  resetMatchUi();
  localStorage.removeItem(SESSION_KEY);
  if (rerender) render();
}

function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function persistSession(session) {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

function normalizeUrl(url) {
  return String(url || "").trim().replace(/\/+$/, "");
}

function stripProtocol(url) {
  return url.replace(/^https?:\/\//, "");
}

async function loadSocketIoClient(baseUrl) {
  if (window.io) return;
  await new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `${baseUrl}/socket.io/socket.io.js`;
    script.onload = resolve;
    script.onerror = () => reject(new Error("Khong tai duoc Socket.io client tu backend"));
    document.body.append(script);
  });
}

function el(tag, options = {}, ...children) {
  const node = document.createElement(tag);
  if (options.className) node.className = options.className;
  if (options.text) node.textContent = options.text;
  if (options.type) node.type = options.type;
  if (options.id) node.id = options.id;
  if (options.name) node.name = options.name;
  if (options.htmlFor) node.htmlFor = options.htmlFor;
  if (options.placeholder) node.placeholder = options.placeholder;
  if (options.value !== undefined) node.value = options.value;
  if (options.title) node.title = options.title;
  if (options.disabled !== undefined) node.disabled = options.disabled;
  if (options.onClick) node.addEventListener("click", options.onClick);
  if (options.onInput) node.addEventListener("input", options.onInput);
  if (options.onKeyDown) node.addEventListener("keydown", options.onKeyDown);
  children.flat().filter(Boolean).forEach((child) => node.append(child));
  return node;
}

function formatColor(color) {
  return color === RED ? "Do" : "Den";
}

function stepReplay(delta) {
  if (!state.replay) return;
  const nextIndex = Math.max(0, Math.min(state.replay.frames.length - 1, state.replay.index + delta));
  state.replay.index = nextIndex;
  state.match.gameState = state.replay.frames[nextIndex]?.state || null;
  render();
  const fill = document.querySelector(".replay-progress-fill");
  if (fill) {
    const total = Math.max(state.replay.frames.length - 1, 1);
    fill.style.width = `${(state.replay.index / total) * 100}%`;
  }
}



































