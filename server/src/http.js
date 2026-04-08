import crypto from "node:crypto";
import express from "express";
import cors from "cors";
import {
  loginUser,
  loginWithOtp,
  loginWithSocial,
  logoutUser,
  registerUser,
  requestEmailOtp,
  requestOtp,
  resetPasswordWithEmailOtp,
  resolveUserByToken,
  sanitizeUser,
  seedDemoUser
} from "./auth.js";
import { buildReplayFrames } from "./replay.js";

const httpRateState = new Map();
const oauthStateStore = new Map();

export async function createHttpApp(config, storage) {
  await seedDemoUser(storage);

  const app = express();
  app.disable("x-powered-by");
  app.use(cors({ origin: config.clientOrigin, credentials: true }));
  app.use(express.json({ limit: "32kb" }));
  app.use(applySecurityHeaders(config));

  app.get("/health", (_req, res) => {
    res.json({
      success: true,
      data: {
        status: "ok",
        transport: "express-socketio",
        storage: storage.mode
      }
    });
  });

  app.post("/api/register", createRateLimit("register", 10 * 60 * 1000, 8), async (req, res) => {
    const username = String(req.body?.username || "").trim();
    const password = String(req.body?.password || "").trim();
    const phone = normalizePhone(req.body?.phone);
    const email = normalizeEmail(req.body?.email);
    if (!username || !password || (!phone && !email)) {
      res.status(400).json(errorPayload("BAD_REQUEST", "Can co ten tai khoan, mat khau va email hoac so dien thoai"));
      return;
    }

    const result = await registerUser(storage, { username, password, phone, email });
    if (!result.ok) {
      res.status(409).json({ success: false, error: result.error });
      return;
    }

    const loginResult = await loginUser(storage, config, email || phone || username, password);
    res.status(201).json({
      success: true,
      data: {
        userId: result.user.userId,
        username: result.user.username,
        token: loginResult.token,
        profile: sanitizeUser(result.user)
      }
    });
  });

  app.post("/api/login", createRateLimit("login", 10 * 60 * 1000, 15), async (req, res) => {
    const identifier = String(req.body?.identifier || req.body?.username || req.body?.email || req.body?.phone || "").trim();
    const password = String(req.body?.password || "").trim();
    const result = await loginUser(storage, config, identifier, password);
    if (!result.ok) {
      res.status(401).json({ success: false, error: result.error });
      return;
    }

    res.json({
      success: true,
      data: {
        userId: result.user.userId,
        username: result.user.username,
        token: result.token,
        profile: sanitizeUser(result.user)
      }
    });
  });

  app.post("/api/auth/request-otp", createRateLimit("request-otp", 10 * 60 * 1000, 8), async (req, res) => {
    const result = await requestOtp(storage, config, req.body?.phone);
    if (!result.ok) {
      res.status(400).json({ success: false, error: result.error });
      return;
    }
    res.json({ success: true, data: result.data });
  });

  app.post("/api/auth/request-email-otp", createRateLimit("request-email-otp", 10 * 60 * 1000, 8), async (req, res) => {
    const purpose = String(req.body?.purpose || "reset_password").trim();
    try {
      const result = await requestEmailOtp(storage, config, req.body?.email, purpose);
      if (!result.ok) {
        res.status(result.error.code === "EMAIL_NOT_FOUND" ? 404 : 400).json({ success: false, error: result.error });
        return;
      }
      res.json({ success: true, data: result.data });
    } catch (error) {
      const status = Number(error?.statusCode || 502);
      res.status(status).json({
        success: false,
        error: {
          code: String(error?.code || "SMTP_SEND_FAILED"),
          message: error?.message || "Không gửi được OTP email",
          adminHint: error?.details?.adminHint || "Kiểm tra lại cấu hình gửi mail và kết nối SMTP."
        }
      });
    }
  });

  app.post("/api/auth/reset-password-email", createRateLimit("reset-password-email", 10 * 60 * 1000, 10), async (req, res) => {
    const result = await resetPasswordWithEmailOtp(storage, config, req.body?.email, req.body?.otpCode, req.body?.newPassword);
    if (!result.ok) {
      res.status(result.error.code === "EMAIL_NOT_FOUND" ? 404 : 400).json({ success: false, error: result.error });
      return;
    }
    res.json({ success: true, data: { profile: sanitizeUser(result.user), reset: true } });
  });

  app.post("/api/auth/login-otp", createRateLimit("login-otp", 10 * 60 * 1000, 20), async (req, res) => {
    const result = await loginWithOtp(storage, config, req.body?.phone, req.body?.otpCode);
    if (!result.ok) {
      res.status(result.error.code === "ACCOUNT_BANNED" ? 403 : 401).json({ success: false, error: result.error });
      return;
    }
    res.json({
      success: true,
      data: {
        userId: result.user.userId,
        username: result.user.username,
        token: result.token,
        profile: sanitizeUser(result.user)
      }
    });
  });

  app.post("/api/auth/social", createRateLimit("social-login", 10 * 60 * 1000, 12), async (req, res) => {
    const provider = String(req.body?.provider || "").trim().toLowerCase();
    const result = await loginWithSocial(storage, config, provider, req.body || {});
    if (!result.ok) {
      res.status(result.error.code === "ACCOUNT_BANNED" ? 403 : 400).json({ success: false, error: result.error });
      return;
    }
    res.json({
      success: true,
      data: {
        userId: result.user.userId,
        username: result.user.username,
        token: result.token,
        profile: sanitizeUser(result.user)
      }
    });
  });

  app.get("/api/auth/oauth/:provider/start", createRateLimit("oauth-start", 10 * 60 * 1000, 20), async (req, res) => {
    const provider = normalizeProvider(req.params.provider);
    const oauthConfig = getOauthProviderConfig(config, provider);
    if (!oauthConfig.ok) {
      res.status(400).json({ success: false, error: oauthConfig.error });
      return;
    }

    const stateId = createOauthState(provider, req.query?.returnTo || config.clientOrigin, config.oauthStateTtlSeconds);
    res.redirect(buildOauthAuthorizationUrl(oauthConfig.data, stateId));
  });

  app.get("/api/auth/oauth/:provider/callback", async (req, res) => {
    const provider = normalizeProvider(req.params.provider);
    const oauthConfig = getOauthProviderConfig(config, provider);
    const oauthState = consumeOauthState(String(req.query?.state || ""));
    if (!provider || !oauthConfig.ok || !oauthState) {
      res.status(400).send(buildOauthResultPage(config.clientOrigin, { ok: false, error: "Phiï¿½n dang nh?p m?ng xï¿½ h?i khï¿½ng h?p l? ho?c dï¿½ h?t h?n." }));
      return;
    }

    const code = String(req.query?.code || "").trim();
    if (!code) {
      res.status(400).send(buildOauthResultPage(oauthState.returnTo, { ok: false, error: "Nhï¿½ cung c?p khï¿½ng tr? v? mï¿½ xï¿½c th?c." }));
      return;
    }

    try {
      const profile = await fetchOauthProfile(provider, oauthConfig.data, code);
      const result = await loginWithSocial(storage, config, provider, {
        externalId: profile.externalId,
        username: profile.username,
        phone: profile.email || "",
        profile
      });
      if (!result.ok) {
        res.status(result.error.code === "ACCOUNT_BANNED" ? 403 : 400).send(buildOauthResultPage(oauthState.returnTo, { ok: false, error: result.error.message || "Khï¿½ng th? dang nh?p b?ng m?ng xï¿½ h?i." }));
        return;
      }

      res.send(buildOauthResultPage(oauthState.returnTo, {
        ok: true,
        session: {
          userId: result.user.userId,
          username: result.user.username,
          token: result.token,
          profile: sanitizeUser(result.user)
        }
      }));
    } catch (error) {
      res.status(400).send(buildOauthResultPage(oauthState.returnTo, { ok: false, error: error.message || "ï¿½ang nh?p m?ng xï¿½ h?i th?t b?i." }));
    }
  });

  app.get("/api/leaderboard", async (req, res) => {
    const limit = clampLimit(req.query?.limit, 20, 100);
    const seasonId = req.query?.season || null;
    const leaderboard = await storage.getLeaderboard(limit, seasonId);
    res.json({ success: true, data: leaderboard });
  });

  app.get("/api/matchmaking-stats/:userId", async (req, res) => {
    const user = await storage.getUserById(String(req.params.userId || "").trim());
    if (!user) {
      res.status(404).json(errorPayload("USER_NOT_FOUND", "Khong tim thay nguoi choi"));
      return;
    }

    const matchmakingStats = getMatchmakingStats(user);
    const smurfAnalysis = detectSmurf(user, user.elo); // Simplified: using own ELO as avg opponent
    
    res.json({
      success: true,
      data: {
        userId: user.userId,
        username: user.username,
        matchmakingStats,
        smurfAnalysis,
        placementInfo: {
          placementMatchesPlayed: user.placementMatchesPlayed || 0,
          isPlacementActive: user.isPlacementActive ?? true,
          matchesRemaining: Math.max(0, 5 - (user.placementMatchesPlayed || 0))
        }
      }
    });
  });

  app.post("/api/admin/apply-elo-decay", async (req, res) => {
    // Admin endpoint to apply ELO decay for inactive players
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json(errorPayload("UNAUTHORIZED", "Yeu cau xac thuc"));
      return;
    }
    
    const token = authHeader.split(' ')[1];
    const userId = await storage.getUserIdByToken(token);
    if (!userId) {
      res.status(401).json(errorPayload("UNAUTHORIZED", "Token khong hop le"));
      return;
    }
    
    const adminUser = await storage.getUserById(userId);
    if (!adminUser || adminUser.role !== 'admin') {
      res.status(403).json(errorPayload("FORBIDDEN", "Khong co quyen truy cap"));
      return;
    }

    const now = new Date();
    const users = pg 
      ? (await pg.query("select * from users where last_active_at < now() - interval '30 days'")).rows
      : [...memory.users.values()].filter(u => {
          const lastActive = new Date(u.lastActiveAt || now);
          const daysInactive = (now - lastActive) / (1000 * 60 * 60 * 24);
          return daysInactive > 30;
        });

    const decayResults = [];
    for (const userRow of users) {
      const user = pg ? normalizeUser(userRow) : userRow;
      const lastActive = new Date(user.lastActiveAt || now);
      const daysInactive = Math.floor((now - lastActive) / (1000 * 60 * 60 * 24));
      
      const decayResult = calculateEloDecay(user.elo, daysInactive);
      if (decayResult.shouldDecay) {
        user.elo = decayResult.newElo;
        user.rank = getRankName(user.elo);
        await storage.updateUser(user);
        decayResults.push({
          userId: user.userId,
          username: user.username,
          previousElo: userRow.elo || user.seasonalEloStart,
          newElo: decayResult.newElo,
          decayAmount: decayResult.decayAmount,
          daysInactive
        });
      }
    }

    res.json({
      success: true,
      data: {
        processedCount: users.length,
        decayedCount: decayResults.length,
        results: decayResults.slice(0, 50) // Limit response size
      }
    });
  });

  app.post("/api/admin/seasonal-reset", async (req, res) => {
    // Admin endpoint to perform seasonal ELO reset
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json(errorPayload("UNAUTHORIZED", "Yeu cau xac thuc"));
      return;
    }
    
    const token = authHeader.split(' ')[1];
    const userId = await storage.getUserIdByToken(token);
    if (!userId) {
      res.status(401).json(errorPayload("UNAUTHORIZED", "Token khong hop le"));
      return;
    }
    
    const adminUser = await storage.getUserById(userId);
    if (!adminUser || adminUser.role !== 'admin') {
      res.status(403).json(errorPayload("FORBIDDEN", "Khong co quyen truy cap"));
      return;
    }

    const { seasonId } = req.body;
    if (!seasonId) {
      res.status(400).json(errorPayload("BAD_REQUEST", "Thieu season_id"));
      return;
    }

    const users = pg 
      ? (await pg.query("select * from users")).rows
      : [...memory.users.values()];

    const resetResults = [];
    for (const userRow of users) {
      const user = pg ? normalizeUser(userRow) : userRow;
      
      const resetResult = performSeasonalReset(user.elo, seasonId);
      user.elo = resetResult.newElo;
      user.seasonalEloStart = resetResult.seasonalEloStart;
      user.seasonId = resetResult.seasonId;
      user.rank = getRankName(user.elo);
      user.placementMatchesPlayed = 0;
      user.isPlacementActive = true;
      
      await storage.updateUser(user);
      resetResults.push({
        userId: user.userId,
        username: user.username,
        previousElo: userRow.elo || user.seasonalEloStart,
        newElo: resetResult.newElo,
        previousSeasonElo: resetResult.previousSeasonElo
      });
    }

    res.json({
      success: true,
      data: {
        seasonId,
        processedCount: users.length,
        results: resetResults.slice(0, 50) // Limit response size
      }
    });
  });

  app.get("/api/live-matches", async (req, res) => {
    const limit = clampLimit(req.query?.limit, 20, 100);
    const liveMatches = await storage.listLiveRooms(limit);
    res.json({ success: true, data: liveMatches });
  });

  app.get("/api/matches", async (req, res) => {
    const limit = clampLimit(req.query?.limit, 20, 100);
    const matches = await storage.listRecentMatches(limit);
    res.json({ success: true, data: matches });
  });

  app.get("/api/matches/:matchId", async (req, res) => {
    const match = await storage.getMatchById(String(req.params.matchId || "").trim());
    if (!match) {
      res.status(404).json(errorPayload("MATCH_NOT_FOUND", "Khong tim thay tran dau"));
      return;
    }

    res.json({
      success: true,
      data: {
        ...match,
        replayFrames: buildReplayFrames(match)
      }
    });
  });

  app.get("/api/users/:username", async (req, res) => {
    const user = await storage.getUserByUsername(String(req.params.username || "").trim());
    if (!user) {
      res.status(404).json(errorPayload("USER_NOT_FOUND", "Khong tim thay nguoi choi"));
      return;
    }

    const recentMatches = await storage.listMatchesByUser(user.userId, clampLimit(req.query?.limit, 10, 50));
    res.json({ success: true, data: { ...sanitizeUser(user), recentMatches } });
  });

  app.post("/api/logout", async (req, res) => {
    const token = extractBearerToken(req);
    const result = await logoutUser(storage, config, token);
    if (!result.ok) {
      res.status(401).json({ success: false, error: result.error });
      return;
    }
    res.json({ success: true, data: { revoked: true } });
  });

  app.get("/api/profile", async (req, res) => {
    const user = await resolveUser(req, config, storage);
    if (!user) {
      res.status(401).json(errorPayload("UNAUTHORIZED", "Token khong hop le"));
      return;
    }

    const [recentMatches, transactions] = await Promise.all([
      storage.listMatchesByUser(user.userId, 10),
      storage.listTransactionsByUser ? storage.listTransactionsByUser(user.userId, 20) : []
    ]);
    res.json({ success: true, data: { ...sanitizeUser(user), recentMatches, transactions } });
  });

  app.get("/api/shop/catalog", async (req, res) => {
    const user = await resolveUser(req, config, storage);
    if (!user) {
      res.status(401).json(errorPayload("UNAUTHORIZED", "Token khong hop le"));
      return;
    }
    const catalog = (storage.getShopCatalog?.() || []).map((item) => ({
      ...item,
      owned: (user.ownedSkins || []).includes(item.itemId),
      equipped: user.selectedSkinId === item.itemId
    }));
    res.json({ success: true, data: catalog });
  });

  app.get("/api/shop/transactions", async (req, res) => {
    const user = await resolveUser(req, config, storage);
    if (!user) {
      res.status(401).json(errorPayload("UNAUTHORIZED", "Token khong hop le"));
      return;
    }
    const transactions = await storage.listTransactionsByUser(user.userId, clampLimit(req.query?.limit, 20, 100));
    res.json({ success: true, data: transactions });
  });

  app.post("/api/shop/purchase", createRateLimit("shop-purchase", 60 * 1000, 12), async (req, res) => {
    const user = await resolveUser(req, config, storage);
    if (!user) {
      res.status(401).json(errorPayload("UNAUTHORIZED", "Token khong hop le"));
      return;
    }
    const itemId = String(req.body?.itemId || "").trim();
    const result = await storage.purchaseCatalogItem?.(user.userId, itemId);
    if (!result?.ok) {
      res.status(400).json({ success: false, error: result?.error || { code: "PURCHASE_FAILED", message: "Khong mua duoc vat pham" } });
      return;
    }
    res.json({ success: true, data: result });
  });

  app.post("/api/shop/select", createRateLimit("shop-select", 60 * 1000, 20), async (req, res) => {
    const user = await resolveUser(req, config, storage);
    if (!user) {
      res.status(401).json(errorPayload("UNAUTHORIZED", "Token khong hop le"));
      return;
    }
    const itemId = String(req.body?.itemId || "").trim();
    const result = await storage.selectOwnedItem?.(user.userId, itemId);
    if (!result?.ok) {
      res.status(400).json({ success: false, error: result?.error || { code: "SELECT_FAILED", message: "Khong the trang bi vat pham" } });
      return;
    }
    res.json({ success: true, data: result });
  });

  app.post("/api/moderation/report", createRateLimit("report", 10 * 60 * 1000, 20), async (req, res) => {
    const user = await resolveUser(req, config, storage);
    if (!user) {
      res.status(401).json(errorPayload("UNAUTHORIZED", "Token khong hop le"));
      return;
    }
    const targetUserId = String(req.body?.targetUserId || "").trim();
    const reason = String(req.body?.reason || "").trim();
    if (!targetUserId || !reason) {
      res.status(400).json(errorPayload("BAD_REQUEST", "Can co doi tuong va ly do bao cao"));
      return;
    }
    const report = await storage.reportUser?.(user.userId, targetUserId, reason, {
      roomId: req.body?.roomId || null,
      source: req.body?.source || "ui"
    });
    res.status(201).json({ success: true, data: report });
  });

  app.post("/api/moderation/block", async (req, res) => {
    const user = await resolveUser(req, config, storage);
    if (!user) {
      res.status(401).json(errorPayload("UNAUTHORIZED", "Token khong hop le"));
      return;
    }
    const targetUserId = String(req.body?.targetUserId || "").trim();
    const result = await storage.setBlockUser?.(user.userId, targetUserId, true);
    if (!result?.ok) {
      res.status(400).json({ success: false, error: result?.error || { code: "BLOCK_FAILED", message: "Khong the chan nguoi choi" } });
      return;
    }
    res.json({ success: true, data: result.profile });
  });

  app.delete("/api/moderation/block/:userId", async (req, res) => {
    const user = await resolveUser(req, config, storage);
    if (!user) {
      res.status(401).json(errorPayload("UNAUTHORIZED", "Token khong hop le"));
      return;
    }
    const result = await storage.setBlockUser?.(user.userId, String(req.params.userId || "").trim(), false);
    if (!result?.ok) {
      res.status(400).json({ success: false, error: result?.error || { code: "UNBLOCK_FAILED", message: "Khong the bo chan nguoi choi" } });
      return;
    }
    res.json({ success: true, data: result.profile });
  });

  app.post("/api/moderation/mute", async (req, res) => {
    const user = await resolveUser(req, config, storage);
    if (!user) {
      res.status(401).json(errorPayload("UNAUTHORIZED", "Token khong hop le"));
      return;
    }
    const targetUserId = String(req.body?.targetUserId || "").trim();
    const result = await storage.setMuteUser?.(user.userId, targetUserId, true);
    if (!result?.ok) {
      res.status(400).json({ success: false, error: result?.error || { code: "MUTE_FAILED", message: "Khong the tat chat nguoi choi" } });
      return;
    }
    res.json({ success: true, data: result.profile });
  });

  app.delete("/api/moderation/mute/:userId", async (req, res) => {
    const user = await resolveUser(req, config, storage);
    if (!user) {
      res.status(401).json(errorPayload("UNAUTHORIZED", "Token khong hop le"));
      return;
    }
    const result = await storage.setMuteUser?.(user.userId, String(req.params.userId || "").trim(), false);
    if (!result?.ok) {
      res.status(400).json({ success: false, error: result?.error || { code: "UNMUTE_FAILED", message: "Khong the mo lai chat nguoi choi" } });
      return;
    }
    res.json({ success: true, data: result.profile });
  });

  app.get("/api/admin/reports", async (req, res) => {
    const adminUser = await resolveAdminUser(req, config, storage);
    if (!adminUser) {
      res.status(403).json(errorPayload("FORBIDDEN", "Ban khong co quyen truy cap"));
      return;
    }
    const reports = await storage.listReports?.(clampLimit(req.query?.limit, 50, 200));
    res.json({ success: true, data: reports || [] });
  });

  app.post("/api/admin/reports/:reportId/resolve", async (req, res) => {
    const adminUser = await resolveAdminUser(req, config, storage);
    if (!adminUser) {
      res.status(403).json(errorPayload("FORBIDDEN", "Ban khong co quyen truy cap"));
      return;
    }
    const result = await storage.resolveReport?.(adminUser.userId, String(req.params.reportId || "").trim(), String(req.body?.status || "resolved").trim(), String(req.body?.resolutionNote || "").trim());
    if (!result?.ok) {
      res.status(404).json({ success: false, error: result?.error || { code: "REPORT_NOT_FOUND", message: "Khong tim thay bao cao" } });
      return;
    }
    res.json({ success: true, data: result.report });
  });
  app.post("/api/admin/ban/:userId", async (req, res) => {
    const adminUser = await resolveAdminUser(req, config, storage);
    if (!adminUser) {
      res.status(403).json(errorPayload("FORBIDDEN", "Ban khong co quyen truy cap"));
      return;
    }
    const result = await storage.setBanStatus?.(adminUser.userId, String(req.params.userId || "").trim(), Boolean(req.body?.isBanned ?? true), String(req.body?.reason || "").trim());
    if (!result?.ok) {
      res.status(400).json({ success: false, error: result?.error || { code: "BAN_FAILED", message: "Khong cap nhat duoc trang thai khoa" } });
      return;
    }
    res.json({ success: true, data: result.profile });
  });

  app.get("/api/admin/audit", async (req, res) => {
    const adminUser = await resolveAdminUser(req, config, storage);
    if (!adminUser) {
      res.status(403).json(errorPayload("FORBIDDEN", "Ban khong co quyen truy cap"));
      return;
    }
    const rows = await storage.listModerationAudit?.(clampLimit(req.query?.limit, 50, 200));
    res.json({ success: true, data: rows || [] });
  });

  return app;
}

async function resolveUser(req, config, storage) {
  const token = extractBearerToken(req);
  if (!token) return null;
  return resolveUserByToken(storage, config, token);
}

function extractBearerToken(req) {
  const header = req.headers.authorization || "";
  return header.startsWith("Bearer ") ? header.slice(7) : "";
}

function errorPayload(code, message) {
  return { success: false, error: { code, message } };
}

function clampLimit(value, fallback, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(Math.floor(parsed), max);
}

function normalizePhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits || digits.length < 9 || digits.length > 15) return "";
  return digits;
}

function normalizeEmail(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (!normalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) return "";
  return normalized;
}

function normalizeProvider(provider) {
  const normalized = String(provider || "").trim().toLowerCase();
  return normalized === "google" || normalized === "facebook" ? normalized : "";
}

async function resolveAdminUser(req, config, storage) {
  const user = await resolveUser(req, config, storage);
  if (!user || user.role !== "admin") return null;
  return user;
}

function applySecurityHeaders(config) {
  const connectSrc = [
    "'self'",
    config.publicBaseUrl,
    config.clientOrigin,
    config.publicBaseUrl.replace(/^http/, "ws"),
    config.clientOrigin.replace(/^http/, "ws"),
    "http://127.0.0.1:3000",
    "ws://127.0.0.1:3000"
  ].filter(Boolean).join(" ");

  return (_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    res.setHeader("Cross-Origin-Resource-Policy", "same-site");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    res.setHeader("Content-Security-Policy", `default-src 'self'; img-src 'self' data: https://*.fbcdn.net https://*.googleusercontent.com; style-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://fonts.googleapis.com; font-src 'self' data: https://cdnjs.cloudflare.com https://fonts.gstatic.com; script-src 'self' 'unsafe-inline' https://cdn.socket.io https://cdnjs.cloudflare.com; connect-src ${connectSrc}`);
    next();
  };
}

function createRateLimit(scope, windowMs, max) {
  return (req, res, next) => {
    const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown");
    const key = `${scope}:${ip}`;
    const now = Date.now();
    const current = httpRateState.get(key) || { count: 0, resetAt: now + windowMs };
    if (current.resetAt <= now) {
      current.count = 0;
      current.resetAt = now + windowMs;
    }
    current.count += 1;
    httpRateState.set(key, current);
    if (current.count > max) {
      res.status(429).json(errorPayload("RATE_LIMITED", "Ban thao tac qua nhanh, vui long thu lai sau"));
      return;
    }
    next();
  };
}

function getOauthProviderConfig(config, provider) {
  if (provider === "google") {
    if (!config.googleClientId || !config.googleClientSecret) {
      return { ok: false, error: { code: "OAUTH_NOT_CONFIGURED", message: "Google OAuth chua duoc cau hinh" } };
    }
    return {
      ok: true,
      data: {
        provider,
        clientId: config.googleClientId,
        clientSecret: config.googleClientSecret,
        callbackUrl: `${config.publicBaseUrl}/api/auth/oauth/google/callback`,
        authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
        tokenUrl: "https://oauth2.googleapis.com/token"
      }
    };
  }

  if (provider === "facebook") {
    if (!config.facebookClientId || !config.facebookClientSecret) {
      return { ok: false, error: { code: "OAUTH_NOT_CONFIGURED", message: "Facebook OAuth chua duoc cau hinh" } };
    }
    return {
      ok: true,
      data: {
        provider,
        clientId: config.facebookClientId,
        clientSecret: config.facebookClientSecret,
        callbackUrl: `${config.publicBaseUrl}/api/auth/oauth/facebook/callback`,
        authorizeUrl: "https://www.facebook.com/v20.0/dialog/oauth",
        tokenUrl: "https://graph.facebook.com/v20.0/oauth/access_token"
      }
    };
  }

  return { ok: false, error: { code: "INVALID_PROVIDER", message: "Nha cung cap OAuth khong hop le" } };
}

function createOauthState(provider, returnTo, ttlSeconds) {
  const stateId = crypto.randomUUID();
  oauthStateStore.set(stateId, {
    provider,
    returnTo: String(returnTo || "").startsWith("http") ? String(returnTo) : "",
    expiresAt: Date.now() + ttlSeconds * 1000
  });
  return stateId;
}

function consumeOauthState(stateId) {
  const key = String(stateId || "");
  const entry = oauthStateStore.get(key);
  oauthStateStore.delete(key);
  if (!entry) return null;
  if (entry.expiresAt < Date.now()) return null;
  return { ...entry, returnTo: entry.returnTo || "http://localhost:8080" };
}

function buildOauthAuthorizationUrl(oauthConfig, stateId) {
  const params = new URLSearchParams({
    client_id: oauthConfig.clientId,
    redirect_uri: oauthConfig.callbackUrl,
    response_type: "code",
    state: stateId
  });

  if (oauthConfig.provider === "google") {
    params.set("scope", "openid email profile");
    params.set("access_type", "offline");
    params.set("prompt", "select_account");
  } else if (oauthConfig.provider === "facebook") {
    params.set("scope", "public_profile,email");
  }

  return `${oauthConfig.authorizeUrl}?${params.toString()}`;
}

async function fetchOauthProfile(provider, oauthConfig, code) {
  if (provider === "google") {
    const tokenResponse = await fetch(oauthConfig.tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: oauthConfig.clientId,
        client_secret: oauthConfig.clientSecret,
        redirect_uri: oauthConfig.callbackUrl,
        grant_type: "authorization_code"
      })
    });
    const tokenPayload = await tokenResponse.json();
    if (!tokenResponse.ok || !tokenPayload.access_token) {
      throw new Error(tokenPayload.error_description || tokenPayload.error || "Khong doi duoc Google access token");
    }
    const profileResponse = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: `Bearer ${tokenPayload.access_token}` }
    });
    const profile = await profileResponse.json();
    if (!profileResponse.ok || !profile.sub) {
      throw new Error(profile.error_description || profile.error || "Khong lay duoc Google profile");
    }
    return {
      externalId: profile.sub,
      username: buildSocialUsername(provider, profile.name, profile.email),
      email: profile.email || "",
      displayName: profile.name || profile.email || "Google User"
    };
  }

  const tokenUrl = new URL(oauthConfig.tokenUrl);
  tokenUrl.searchParams.set("client_id", oauthConfig.clientId);
  tokenUrl.searchParams.set("client_secret", oauthConfig.clientSecret);
  tokenUrl.searchParams.set("redirect_uri", oauthConfig.callbackUrl);
  tokenUrl.searchParams.set("code", code);
  const tokenResponse = await fetch(tokenUrl);
  const tokenPayload = await tokenResponse.json();
  if (!tokenResponse.ok || !tokenPayload.access_token) {
    throw new Error(tokenPayload.error?.message || "Khong doi duoc Facebook access token");
  }
  const profileUrl = new URL("https://graph.facebook.com/me");
  profileUrl.searchParams.set("fields", "id,name,email");
  profileUrl.searchParams.set("access_token", tokenPayload.access_token);
  const profileResponse = await fetch(profileUrl);
  const profile = await profileResponse.json();
  if (!profileResponse.ok || !profile.id) {
    throw new Error(profile.error?.message || "Khong lay duoc Facebook profile");
  }
  return {
    externalId: profile.id,
    username: buildSocialUsername(provider, profile.name, profile.email),
    email: profile.email || "",
    displayName: profile.name || profile.email || "Facebook User"
  };
}

function buildSocialUsername(provider, name, email) {
  const base = String(email || name || `${provider}_user`)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 18) || `${provider}_user`;
  return `${provider}_${base}`;
}

function buildOauthResultPage(origin, result) {
  const safeOrigin = JSON.stringify(origin || "http://localhost:8080");
  const payload = JSON.stringify(result || { ok: false, error: "OAuth failed" });
  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<title>ï¿½ang nh?p m?ng xï¿½ h?i</title>
<style>
  body { font-family: system-ui, sans-serif; background:#20110b; color:#f6e2ce; display:grid; place-items:center; min-height:100vh; margin:0; }
  .card { width:min(92vw, 420px); padding:28px; border:1px solid rgba(243,178,105,.18); background:rgba(63,27,14,.92); border-radius:18px; box-shadow:0 24px 60px rgba(0,0,0,.24); }
  h1 { margin:0 0 10px; font-size:28px; }
  p { margin:0; color:#d2b196; line-height:1.55; }
</style>
</head>
<body>
  <div class="card">
    <h1>${result?.ok ? "ï¿½ang nh?p thï¿½nh cï¿½ng" : "Khï¿½ng th? dang nh?p"}</h1>
    <p>${result?.ok ? "B?n cï¿½ th? dï¿½ng c?a s? nï¿½y. H? th?ng s? t? quay l?i trï¿½ choi." : (result?.error || "ï¿½ang nh?p m?ng xï¿½ h?i th?t b?i.")}</p>
  </div>
  <script>
    (function () {
      var payload = ${payload};
      try {
        if (window.opener) {
          window.opener.postMessage({ type: 'cotuong-oauth-result', payload: payload }, ${safeOrigin});
        }
      } catch (error) {}
      setTimeout(function () { window.close(); }, 300);
    }());
  </script>
</body>
</html>`;
}


