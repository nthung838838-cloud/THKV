import crypto from "node:crypto";
import { Client as PgClient } from "pg";
import { createClient as createRedisClient } from "redis";

const WIN_COINS = 50;
const DRAW_COINS = 20;
const LOSS_COINS = 0;
const BOT_WIN_MULTIPLIER = 0.5;
const REALTIME_CHANNEL = "cotuong:realtime";
const LIVE_ROOMS_KEY = "live-rooms";
const MATCHMAKING_LOCK_KEY = "matchmaking:lock";

const SHOP_CATALOG = [
  {
    itemId: "skin_phoenix",
    title: "Goi Phuong Hoang",
    description: "Trang phuc hoang kim cho ban co va quan co do.",
    price: 1200,
    category: "skin",
    rarity: "Huyen thoai",
    artClass: "royal-shop-card--phoenix"
  },
  {
    itemId: "skin_jade",
    title: "Ban Co Ngoc",
    description: "Mat ban moi voi khung ngoc va hieu ung nuoc di.",
    price: 850,
    category: "skin",
    rarity: "Suu tam",
    artClass: "royal-shop-card--jade"
  },
  {
    itemId: "sigil_honor",
    title: "An Danh Du",
    description: "Mo khoa bieu trung ho so va vien rank dac biet.",
    price: 450,
    category: "profile",
    rarity: "Tien ich",
    artClass: "royal-shop-card--sigil"
  },
  {
    itemId: "effect_ember",
    title: "Hieu Ung Hoa Ky",
    description: "Bo hieu ung nuoc di va chieu tuong chu de lua.",
    price: 620,
    category: "effect",
    rarity: "Hieu ung",
    artClass: "royal-shop-card--ember"
  }
];

export async function createStorage(config) {
  const pg = config.databaseUrl ? new PgClient({ connectionString: config.databaseUrl }) : null;
  const redis = config.redisUrl ? createRedisClient({ url: config.redisUrl }) : null;
  const realtimeListeners = new Set();
  const instanceId = crypto.randomUUID();
  let redisPub = null;
  let redisSub = null;

  if (pg) {
    await pg.connect();
    await pg.query(`
      create table if not exists users (
        user_id text primary key,
        username text unique not null,
        password text not null,
        elo integer not null,
        rank text not null,
        coins integer not null,
        selected_skin_id text not null,
        owned_skins jsonb not null,
        stats jsonb not null,
        email text,
        phone text,
        auth_provider text default 'password',
        role text default 'player',
        is_banned boolean default false,
        ban_reason text default '',
        blocked_user_ids jsonb default '[]'::jsonb,
        muted_user_ids jsonb default '[]'::jsonb
      )
    `);
    await pg.query(`alter table users add column if not exists email text`);
    await pg.query(`alter table users add column if not exists phone text`);
    await pg.query(`alter table users add column if not exists auth_provider text default 'password'`);
    await pg.query(`alter table users add column if not exists role text default 'player'`);
    await pg.query(`alter table users add column if not exists is_banned boolean default false`);
    await pg.query(`alter table users add column if not exists ban_reason text default ''`);
    await pg.query(`alter table users add column if not exists blocked_user_ids jsonb default '[]'::jsonb`);
    await pg.query(`alter table users add column if not exists muted_user_ids jsonb default '[]'::jsonb`);
    // Placement matches & seasonal columns
    await pg.query(`alter table users add column if not exists placement_matches_played integer default 0`);
    await pg.query(`alter table users add column if not exists is_placement_active boolean default true`);
    await pg.query(`alter table users add column if not exists seasonal_elo_start integer default 1000`);
    await pg.query(`alter table users add column if not exists last_active_at timestamptz default now()`);
    await pg.query(`alter table users add column if not exists matchmaking_stats jsonb default '{"totalQueueTime":0,"queueCount":0,"avgQueueTime":0,"matchesFound":0,"noMatchCount":0}'::jsonb`);
    await pg.query(`alter table users add column if not exists smurf_score numeric default 0`);
    await pg.query(`alter table users add column if not exists season_id text default 'season_1'`);
    await pg.query(`create unique index if not exists users_email_unique on users(email) where email is not null`);
    await pg.query(`create unique index if not exists users_phone_unique on users(phone) where phone is not null`);
    await pg.query(`
      create table if not exists match_results (
        match_id text primary key,
        room_id text not null,
        red_user_id text,
        black_user_id text,
        red_username text,
        black_username text,
        winner_color text,
        result_type text not null,
        is_bot_match boolean not null,
        mode text not null default 'casual',
        summary text not null default '',
        move_history jsonb not null,
        elo_summary jsonb not null,
        started_at timestamptz,
        ended_at timestamptz,
        duration_seconds integer,
        created_at timestamptz default now()
      )
    `);
    await pg.query(`alter table match_results add column if not exists red_username text`);
    await pg.query(`alter table match_results add column if not exists black_username text`);
    await pg.query(`alter table match_results add column if not exists mode text not null default 'casual'`);
    await pg.query(`alter table match_results add column if not exists summary text not null default ''`);
    await pg.query(`alter table match_results add column if not exists started_at timestamptz`);
    await pg.query(`alter table match_results add column if not exists ended_at timestamptz`);
    await pg.query(`alter table match_results add column if not exists duration_seconds integer`);
    await pg.query(`
      create table if not exists shop_transactions (
        transaction_id text primary key,
        user_id text not null,
        item_id text not null,
        price integer not null,
        transaction_type text not null,
        created_at timestamptz default now()
      )
    `);
    await pg.query(`
      create table if not exists moderation_reports (
        report_id text primary key,
        reporter_user_id text not null,
        target_user_id text not null,
        reason text not null,
        context jsonb not null,
        status text default 'open',
        resolution_note text default '',
        resolved_by_user_id text,
        resolved_at timestamptz,
        created_at timestamptz default now()
      )
    `);
    await pg.query(`alter table moderation_reports add column if not exists status text default 'open'`);
    await pg.query(`alter table moderation_reports add column if not exists resolution_note text default ''`);
    await pg.query(`alter table moderation_reports add column if not exists resolved_by_user_id text`);
    await pg.query(`alter table moderation_reports add column if not exists resolved_at timestamptz`);
    await pg.query(`
      create table if not exists moderation_audit (
        audit_id text primary key,
        actor_user_id text,
        action text not null,
        target_user_id text,
        detail jsonb not null,
        created_at timestamptz default now()
      )
    `);
  }
  if (redis) {
    redis.on("error", () => {});
    await redis.connect();

    redisPub = redis.duplicate();
    redisSub = redis.duplicate();
    redisPub.on("error", () => {});
    redisSub.on("error", () => {});
    await redisPub.connect();
    await redisSub.connect();
    await redisSub.subscribe(REALTIME_CHANNEL, (rawMessage) => {
      try {
        const message = JSON.parse(rawMessage);
        realtimeListeners.forEach((listener) => listener(message));
      } catch {
        // Ignore malformed pub/sub payloads to keep realtime healthy.
      }
    });
  }

  const memory = {
    users: new Map(),
    tokens: new Map(),
    otpCodes: new Map(),
    revokedTokens: new Map(),
    waitingQueues: new Map(),
    waitingUsers: new Map(),
    rooms: new Map(),
    userRooms: new Map(),
    liveRooms: new Set(),
    matches: [],
    transactions: [],
    reports: [],
    audit: []
  };

  return {
    mode: {
      postgres: Boolean(pg),
      redis: Boolean(redis)
    },
    instanceId,
    async getUserById(userId) {
      if (pg) {
        const result = await pg.query("select * from users where user_id = $1 limit 1", [userId]);
        return result.rows[0] ? normalizeUser(result.rows[0]) : null;
      }
      return memory.users.get(userId) || null;
    },
    async getUserByUsername(username) {
      if (pg) {
        const result = await pg.query("select * from users where username = $1 limit 1", [username]);
        return result.rows[0] ? normalizeUser(result.rows[0]) : null;
      }
      return [...memory.users.values()].find((user) => user.username === username) || null;
    },
    async getUserByEmail(email) {
      if (!email) return null;
      if (pg) {
        const result = await pg.query("select * from users where email = $1 limit 1", [email]);
        return result.rows[0] ? normalizeUser(result.rows[0]) : null;
      }
      return [...memory.users.values()].find((user) => user.email === email) || null;
    },
    async getUserByPhone(phone) {
      if (!phone) return null;
      if (pg) {
        const result = await pg.query("select * from users where phone = $1 limit 1", [phone]);
        return result.rows[0] ? normalizeUser(result.rows[0]) : null;
      }
      return [...memory.users.values()].find((user) => user.phone === phone) || null;
    },
    async createUser(user) {
      if (pg) {
        await pg.query(
          `insert into users (user_id, username, password, elo, rank, coins, selected_skin_id, owned_skins, stats, email, phone, auth_provider, role, is_banned, ban_reason, blocked_user_ids, muted_user_ids, placement_matches_played, is_placement_active, seasonal_elo_start, last_active_at, matchmaking_stats, smurf_score, season_id)
           values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10,$11,$12,$13,$14,$15,$16::jsonb,$17::jsonb,$18,$19,$20,$21,$22::jsonb,$23,$24)`,
          [
            user.userId,
            user.username,
            user.password,
            user.elo,
            user.rank,
            user.coins,
            user.selectedSkinId,
            JSON.stringify(user.ownedSkins),
            JSON.stringify(user.stats),
            user.email || null,
            user.phone || null,
            user.authProvider || "password",
            user.role || "player",
            Boolean(user.isBanned),
            user.banReason || "",
            JSON.stringify(user.blockedUserIds || []),
            JSON.stringify(user.mutedUserIds || []),
            user.placementMatchesPlayed ?? 0,
            user.isPlacementActive ?? true,
            user.seasonalEloStart ?? 1000,
            user.lastActiveAt || new Date().toISOString(),
            JSON.stringify(user.matchmakingStats || { totalQueueTime: 0, queueCount: 0, avgQueueTime: 0, matchesFound: 0, noMatchCount: 0 }),
            user.smurfScore ?? 0,
            user.seasonId || 'season_1'
          ]
        );
        return;
      }
      memory.users.set(user.userId, user);
    },
    async updateUser(user) {
      if (pg) {
        await pg.query(
          `update users
           set password = $2, elo = $3, rank = $4, coins = $5, selected_skin_id = $6, owned_skins = $7::jsonb, stats = $8::jsonb,
               email = $9, phone = $10, auth_provider = $11, role = $12, is_banned = $13, ban_reason = $14, blocked_user_ids = $15::jsonb, muted_user_ids = $16::jsonb,
               placement_matches_played = $17, is_placement_active = $18, seasonal_elo_start = $19, last_active_at = $20, matchmaking_stats = $21::jsonb, smurf_score = $22, season_id = $23
           where user_id = $1`,
          [
            user.userId,
            user.password,
            user.elo,
            user.rank,
            user.coins,
            user.selectedSkinId,
            JSON.stringify(user.ownedSkins),
            JSON.stringify(user.stats),
            user.email || null,
            user.phone || null,
            user.authProvider || "password",
            user.role || "player",
            Boolean(user.isBanned),
            user.banReason || "",
            JSON.stringify(user.blockedUserIds || []),
            JSON.stringify(user.mutedUserIds || []),
            user.placementMatchesPlayed ?? 0,
            user.isPlacementActive ?? true,
            user.seasonalEloStart ?? 1000,
            user.lastActiveAt || new Date().toISOString(),
            JSON.stringify(user.matchmakingStats || { totalQueueTime: 0, queueCount: 0, avgQueueTime: 0, matchesFound: 0, noMatchCount: 0 }),
            user.smurfScore ?? 0,
            user.seasonId || 'season_1'
          ]
        );
        return;
      }
      memory.users.set(user.userId, user);
    },
    async saveOtpCode(phone, code, metadata = {}) {
      if (redis) {
        await redis.set(`otp:${phone}`, JSON.stringify({ code, metadata }), { EX: config.otpTtlSeconds });
        return;
      }
      memory.otpCodes.set(phone, {
        code,
        metadata,
        exp: Date.now() + config.otpTtlSeconds * 1000
      });
    },
    async consumeOtpCode(phone, code) {
      if (redis) {
        const raw = await redis.get(`otp:${phone}`);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (parsed.code !== code) return null;
        await redis.del(`otp:${phone}`);
        return parsed.metadata || {};
      }
      const entry = memory.otpCodes.get(phone);
      if (!entry) return null;
      if (entry.exp < Date.now()) {
        memory.otpCodes.delete(phone);
        return null;
      }
      if (entry.code !== code) return null;
      memory.otpCodes.delete(phone);
      return entry.metadata || {};
    },
    async saveToken(token, userId) {
      if (redis) {
        await redis.set(`token:${token}`, userId, { EX: config.sessionTtlSeconds });
        return;
      }
      memory.tokens.set(token, {
        userId,
        exp: Date.now() + config.sessionTtlSeconds * 1000
      });
    },
    async getUserIdByToken(token) {
      if (redis) {
        return redis.get(`token:${token}`);
      }
      const entry = memory.tokens.get(token);
      if (!entry) return null;
      if (entry.exp < Date.now()) {
        memory.tokens.delete(token);
        return null;
      }
      return entry.userId;
    },
    async deleteToken(token) {
      if (redis) {
        await redis.del(`token:${token}`);
        return;
      }
      memory.tokens.delete(token);
    },
    async revokeToken(token, exp) {
      const ttlSeconds = secondsUntil(exp);
      if (ttlSeconds <= 0) return;
      if (redis) {
        await redis.set(`revoked-token:${token}`, "1", { EX: ttlSeconds });
        return;
      }
      memory.revokedTokens.set(token, Date.now() + ttlSeconds * 1000);
    },
    async isTokenRevoked(token) {
      if (redis) {
        return Boolean(await redis.exists(`revoked-token:${token}`));
      }
      const expiry = memory.revokedTokens.get(token);
      if (!expiry) return false;
      if (expiry < Date.now()) {
        memory.revokedTokens.delete(token);
        return false;
      }
      return true;
    },
    async clearWaitingPlayerId(userId = null) {
      await this.clearWaitingPlayer(userId);
    },
    async getWaitingPlayer(userId) {
      if (!userId) return null;
      if (redis) {
        const queueKey = await redis.get(`matchmaking:user:${userId}`);
        if (!queueKey) return null;
        const queue = deserializeQueue(await redis.get(`matchmaking:queue:${queueKey}`));
        return queue.find((entry) => entry.userId === userId) || null;
      }
      const queueKey = memory.waitingUsers.get(userId);
      if (!queueKey) return null;
      const queue = memory.waitingQueues.get(queueKey) || [];
      return queue.find((entry) => entry.userId === userId) || null;
    },
    async clearWaitingPlayer(userId = null) {
      if (!userId) {
        if (redis) {
          const keys = await redis.keys("matchmaking:user:*");
          if (keys.length) await redis.del(keys);
          const queueKeys = await redis.keys("matchmaking:queue:*");
          if (queueKeys.length) await redis.del(queueKeys);
          return;
        }
        memory.waitingQueues.clear();
        memory.waitingUsers.clear();
        return;
      }

      if (redis) {
        await withMatchmakingLock(redis, instanceId, async () => {
          const queueKey = await redis.get(`matchmaking:user:${userId}`);
          if (!queueKey) return;
          const key = `matchmaking:queue:${queueKey}`;
          const queue = deserializeQueue(await redis.get(key)).filter((entry) => entry.userId !== userId);
          await saveQueue(redis, key, queue, config.matchmakingTtlSeconds);
          await redis.del(`matchmaking:user:${userId}`);
        });
        return;
      }

      const queueKey = memory.waitingUsers.get(userId);
      if (!queueKey) return;
      const queue = (memory.waitingQueues.get(queueKey) || []).filter((entry) => entry.userId !== userId);
      saveMemoryQueue(memory, queueKey, queue);
      memory.waitingUsers.delete(userId);
    },
    async tryClaimWaitingPlayer(candidate, searchQueueKeys) {
      if (redis) {
        return withMatchmakingLock(redis, instanceId, async () => {
          await removeWaitingUserRedis(redis, candidate.userId, config.matchmakingTtlSeconds);
          for (const queueKey of searchQueueKeys) {
            const redisQueueKey = `matchmaking:queue:${queueKey}`;
            const queue = deserializeQueue(await redis.get(redisQueueKey)).filter((entry) => entry.userId !== candidate.userId);
            const opponent = queue.shift();
            await saveQueue(redis, redisQueueKey, queue, config.matchmakingTtlSeconds);
            if (opponent) {
              await redis.del(`matchmaking:user:${opponent.userId}`);
              return opponent;
            }
          }

          const enqueueKey = `matchmaking:queue:${candidate.queueKey}`;
          const queue = deserializeQueue(await redis.get(enqueueKey)).filter((entry) => entry.userId !== candidate.userId);
          queue.push(candidate);
          await saveQueue(redis, enqueueKey, queue, config.matchmakingTtlSeconds);
          await redis.set(`matchmaking:user:${candidate.userId}`, candidate.queueKey, { EX: config.matchmakingTtlSeconds });
          return null;
        });
      }

      removeWaitingUserMemory(memory, candidate.userId);
      for (const queueKey of searchQueueKeys) {
        const queue = (memory.waitingQueues.get(queueKey) || []).filter((entry) => entry.userId !== candidate.userId);
        const opponent = queue.shift() || null;
        saveMemoryQueue(memory, queueKey, queue);
        if (opponent) {
          memory.waitingUsers.delete(opponent.userId);
          return opponent;
        }
      }

      const queue = (memory.waitingQueues.get(candidate.queueKey) || []).filter((entry) => entry.userId !== candidate.userId);
      queue.push(candidate);
      saveMemoryQueue(memory, candidate.queueKey, queue);
      memory.waitingUsers.set(candidate.userId, candidate.queueKey);
      return null;
    },
    async saveRoom(room) {
      if (redis) {
        await redis.set(`room:${room.roomId}`, JSON.stringify(room), { EX: config.roomTtlSeconds });
        await redis.sAdd(LIVE_ROOMS_KEY, room.roomId);
        for (const player of room.players) {
          await redis.set(`user-room:${player.userId}`, room.roomId, { EX: config.roomTtlSeconds });
        }
        return;
      }
      memory.rooms.set(room.roomId, room);
      memory.liveRooms.add(room.roomId);
      for (const player of room.players) {
        memory.userRooms.set(player.userId, room.roomId);
      }
    },
    async getRoom(roomId) {
      if (redis) {
        const raw = await redis.get(`room:${roomId}`);
        return raw ? JSON.parse(raw) : null;
      }
      return memory.rooms.get(roomId) || null;
    },
    async getRoomByUserId(userId) {
      if (redis) {
        const roomId = await redis.get(`user-room:${userId}`);
        if (!roomId) return null;
        const raw = await redis.get(`room:${roomId}`);
        if (!raw) {
          await redis.del(`user-room:${userId}`);
          return null;
        }
        await redis.expire(`room:${roomId}`, config.roomTtlSeconds);
        await redis.expire(`user-room:${userId}`, config.roomTtlSeconds);
        return JSON.parse(raw);
      }
      const roomId = memory.userRooms.get(userId);
      return roomId ? memory.rooms.get(roomId) || null : null;
    },
    async deleteRoom(roomId) {
      const room = await this.getRoom(roomId);
      if (!room) return;
      if (redis) {
        await redis.del(`room:${roomId}`);
        await redis.sRem(LIVE_ROOMS_KEY, roomId);
        for (const player of room.players) {
          await redis.del(`user-room:${player.userId}`);
        }
        return;
      }
      memory.rooms.delete(roomId);
      memory.liveRooms.delete(roomId);
      for (const player of room.players) {
        memory.userRooms.delete(player.userId);
      }
    },
    async listLiveRooms(limit = 20) {
      if (redis) {
        const roomIds = await redis.sMembers(LIVE_ROOMS_KEY);
        const rooms = [];
        for (const roomId of roomIds) {
          const room = await this.getRoom(roomId);
          if (room && room.state.status === "playing") {
            rooms.push(summarizeLiveRoom(room));
          }
        }
        return rooms.slice(0, limit);
      }
      return [...memory.liveRooms]
        .map((roomId) => memory.rooms.get(roomId))
        .filter((room) => room && room.state.status === "playing")
        .slice(0, limit)
        .map(summarizeLiveRoom);
    },
    onRealtimeEvent(listener) {
      realtimeListeners.add(listener);
      return () => realtimeListeners.delete(listener);
    },
    async publishRealtimeEvent(event) {
      if (!redisPub) return false;
      await redisPub.publish(
        REALTIME_CHANNEL,
        JSON.stringify({
          ...event,
          sourceInstanceId: instanceId,
          emittedAt: Date.now()
        })
      );
      return true;
    },
    getShopCatalog() {
      return SHOP_CATALOG.map((item) => ({ ...item }));
    },
    async listTransactionsByUser(userId, limit = 20) {
      if (pg) {
        const result = await pg.query(`select * from shop_transactions where user_id = $1 order by created_at desc limit $2`, [userId, limit]);
        return result.rows.map(normalizeTransaction);
      }
      return memory.transactions.filter((entry) => entry.userId === userId).slice(0, limit);
    },
    async purchaseCatalogItem(userId, itemId) {
      const user = await this.getUserById(userId);
      if (!user) {
        return { ok: false, error: { code: "USER_NOT_FOUND", message: "Khong tim thay nguoi choi" } };
      }
      const item = SHOP_CATALOG.find((entry) => entry.itemId === itemId);
      if (!item) {
        return { ok: false, error: { code: "ITEM_NOT_FOUND", message: "Vat pham khong ton tai" } };
      }
      if ((user.ownedSkins || []).includes(itemId)) {
        return { ok: false, error: { code: "ITEM_ALREADY_OWNED", message: "Ban da so huu vat pham nay" } };
      }
      if (user.coins < item.price) {
        return { ok: false, error: { code: "INSUFFICIENT_COINS", message: "Khong du vang de mua vat pham" } };
      }
      user.coins -= item.price;
      user.ownedSkins = [...(user.ownedSkins || []), itemId];
      if (item.category === "skin") {
        user.selectedSkinId = itemId;
      }
      await this.updateUser(user);
      const transaction = createTransaction(userId, item, "purchase");
      await saveTransaction(pg, memory, transaction);
      await appendAudit(pg, memory, { auditId: crypto.randomUUID(), actorUserId: userId, action: "shop.purchase", targetUserId: userId, detail: { itemId, price: item.price }, createdAt: new Date().toISOString() });
      return { ok: true, item, profile: summarizeProfile(user), transaction };
    },
    async selectOwnedItem(userId, itemId) {
      const user = await this.getUserById(userId);
      if (!user) {
        return { ok: false, error: { code: "USER_NOT_FOUND", message: "Khong tim thay nguoi choi" } };
      }
      if (!(user.ownedSkins || []).includes(itemId)) {
        return { ok: false, error: { code: "ITEM_NOT_OWNED", message: "Ban chua so huu vat pham nay" } };
      }
      user.selectedSkinId = itemId;
      await this.updateUser(user);
      const transaction = createTransaction(userId, { itemId, price: 0 }, "equip");
      await saveTransaction(pg, memory, transaction);
      return { ok: true, profile: summarizeProfile(user), transaction };
    },
    async reportUser(reporterUserId, targetUserId, reason, context = {}) {
      const report = {
        reportId: crypto.randomUUID(),
        reporterUserId,
        targetUserId,
        reason,
        context,
        status: "open",
        resolutionNote: "",
        resolvedByUserId: null,
        resolvedAt: null,
        createdAt: new Date().toISOString()
      };
      if (pg) {
        await pg.query(`insert into moderation_reports (report_id, reporter_user_id, target_user_id, reason, context, status, resolution_note, resolved_by_user_id, resolved_at) values ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9)`, [report.reportId, report.reporterUserId, report.targetUserId, report.reason, JSON.stringify(report.context), report.status, report.resolutionNote, report.resolvedByUserId, report.resolvedAt]);
      } else {
        memory.reports.unshift(report);
      }
      await appendAudit(pg, memory, { auditId: crypto.randomUUID(), actorUserId: reporterUserId, action: "moderation.report", targetUserId, detail: { reason, context }, createdAt: new Date().toISOString() });
      return report;
    },
    async listReports(limit = 50) {
      if (pg) {
        const result = await pg.query(`select * from moderation_reports order by created_at desc limit $1`, [limit]);
        return result.rows.map(normalizeReport);
      }
      return memory.reports.slice(0, limit);
    },
    async resolveReport(actorUserId, reportId, status = "resolved", resolutionNote = "") {
      const normalizedStatus = ["resolved", "dismissed"].includes(status) ? status : "resolved";
      const resolvedAt = new Date().toISOString();
      if (pg) {
        const result = await pg.query(`update moderation_reports set status = $2, resolution_note = $3, resolved_by_user_id = $4, resolved_at = $5 where report_id = $1 returning *`, [reportId, normalizedStatus, resolutionNote, actorUserId || null, resolvedAt]);
        if (!result.rows[0]) {
          return { ok: false, error: { code: "REPORT_NOT_FOUND", message: "Khong tim thay bao cao" } };
        }
        const report = normalizeReport(result.rows[0]);
        await appendAudit(pg, memory, { auditId: crypto.randomUUID(), actorUserId, action: `moderation.report.${normalizedStatus}`, targetUserId: report.targetUserId, detail: { reportId, resolutionNote }, createdAt: resolvedAt });
        return { ok: true, report };
      }
      const index = memory.reports.findIndex((entry) => entry.reportId === reportId);
      if (index < 0) {
        return { ok: false, error: { code: "REPORT_NOT_FOUND", message: "Khong tim thay bao cao" } };
      }
      memory.reports[index] = {
        ...memory.reports[index],
        status: normalizedStatus,
        resolutionNote,
        resolvedByUserId: actorUserId || null,
        resolvedAt
      };
      await appendAudit(pg, memory, { auditId: crypto.randomUUID(), actorUserId, action: `moderation.report.${normalizedStatus}`, targetUserId: memory.reports[index].targetUserId, detail: { reportId, resolutionNote }, createdAt: resolvedAt });
      return { ok: true, report: memory.reports[index] };
    },
    async setBlockUser(userId, targetUserId, blocked) {
      return updateRelationList(this, userId, targetUserId, blocked, "blockedUserIds", pg, memory, blocked ? "moderation.block" : "moderation.unblock");
    },
    async setMuteUser(userId, targetUserId, muted) {
      return updateRelationList(this, userId, targetUserId, muted, "mutedUserIds", pg, memory, muted ? "moderation.mute" : "moderation.unmute");
    },
    async setBanStatus(actorUserId, targetUserId, isBanned, reason = "") {
      const user = await this.getUserById(targetUserId);
      if (!user) {
        return { ok: false, error: { code: "USER_NOT_FOUND", message: "Khong tim thay nguoi choi" } };
      }
      user.isBanned = Boolean(isBanned);
      user.banReason = isBanned ? reason || "Vi pham quy tac cong dong" : "";
      await this.updateUser(user);
      await appendAudit(pg, memory, { auditId: crypto.randomUUID(), actorUserId, action: isBanned ? "moderation.ban" : "moderation.unban", targetUserId, detail: { reason: user.banReason }, createdAt: new Date().toISOString() });
      return { ok: true, profile: summarizeProfile(user) };
    },
    async listModerationAudit(limit = 50) {
      if (pg) {
        const result = await pg.query(`select * from moderation_audit order by created_at desc limit $1`, [limit]);
        return result.rows.map(normalizeAudit);
      }
      return memory.audit.slice(0, limit);
    },
    async listRecentMatches(limit = 20) {
      if (pg) {
        const result = await pg.query(`select * from match_results order by created_at desc limit $1`, [limit]);
        return result.rows.map(normalizeMatchRecord);
      }
      return memory.matches.slice(0, limit);
    },
    async getMatchById(matchId) {
      if (pg) {
        const result = await pg.query(`select * from match_results where match_id = $1 limit 1`, [matchId]);
        return result.rows[0] ? normalizeMatchRecord(result.rows[0]) : null;
      }
      return memory.matches.find((match) => match.matchId === matchId) || null;
    },
    async getLeaderboard(limit = 20, seasonId = null) {
      if (pg) {
        const seasonFilter = seasonId ? 'where season_id = $2' : '';
        const query = `
          select 
            user_id, username, elo, rank, coins, stats, 
            placement_matches_played, is_placement_active, seasonal_elo_start,
            placement_matches_played as placement_matches_played,
            row_number() over (order by elo desc, username asc) as rank_position,
            percentile_rank() over (order by elo asc) as percentile
          from users 
          ${seasonFilter}
          order by elo desc, username asc 
          limit $1
        `;
        const params = seasonId ? [limit, seasonId] : [limit];
        const result = await pg.query(query, params);
        return result.rows.map((row) => ({
          userId: row.user_id,
          username: row.username,
          elo: row.elo,
          rank: row.rank,
          coins: row.coins,
          stats: typeof row.stats === "object" ? row.stats : JSON.parse(row.stats),
          placementMatchesPlayed: row.placement_matches_played ?? 0,
          isPlacementActive: row.is_placement_active ?? true,
          rankPosition: parseInt(row.rank_position) || 0,
          percentile: parseFloat(row.percentile) || 0
        }));
      }
      const users = [...memory.users.values()].filter(u => !seasonId || u.seasonId === seasonId);
      return users
        .sort((a, b) => b.elo - a.elo || a.username.localeCompare(b.username))
        .slice(0, limit)
        .map((user, index, arr) => ({
          ...summarizeProfile(user),
          rankPosition: index + 1,
          percentile: (index / Math.max(1, arr.length - 1)).toFixed(4)
        }));
    },
    async listMatchesByUser(userId, limit = 20) {
      const matches = await this.listRecentMatches(Math.max(limit * 3, limit));
      return matches
        .filter((match) => match.redUserId === userId || match.blackUserId === userId)
        .slice(0, limit);
    },
    async recordMatchResult(room) {
      const redPlayer = room.players.find((player) => player.color === "red");
      const blackPlayer = room.players.find((player) => player.color === "black");
      const redUser = redPlayer?.isBot ? null : await this.getUserById(redPlayer.userId);
      const blackUser = blackPlayer?.isBot ? null : await this.getUserById(blackPlayer.userId);
      const isBotMatch = room.players.some((player) => player.isBot);
      const eloSummary = computeEloSummary(redUser, blackUser, room.state.winner, isBotMatch);

      if (redUser) {
        const isWinner = room.state.winner === "red";
        const isDraw = room.state.winner === null;
        let reward = isWinner ? WIN_COINS : isDraw ? DRAW_COINS : LOSS_COINS;
        if (isBotMatch) reward = Math.round(reward * BOT_WIN_MULTIPLIER);

        redUser.stats = nextStats(redUser.stats, isWinner, isDraw);
        redUser.elo += eloSummary.red;
        redUser.rank = getRankName(redUser.elo);
        redUser.coins += reward;
        await this.updateUser(redUser);
      }

      if (blackUser) {
        const isWinner = room.state.winner === "black";
        const isDraw = room.state.winner === null;
        let reward = isWinner ? WIN_COINS : isDraw ? DRAW_COINS : LOSS_COINS;
        if (isBotMatch) reward = Math.round(reward * BOT_WIN_MULTIPLIER);

        blackUser.stats = nextStats(blackUser.stats, isWinner, isDraw);
        blackUser.elo += eloSummary.black;
        blackUser.rank = getRankName(blackUser.elo);
        blackUser.coins += reward;
        await this.updateUser(blackUser);
      }

      const endedAt = new Date().toISOString();
      const startedAt = room.createdAt || endedAt;
      const durationSeconds = Math.max(0, Math.round((new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 1000));
      const record = {
        matchId: `match_${room.roomId}`,
        roomId: room.roomId,
        redUserId: redPlayer?.userId || null,
        blackUserId: blackPlayer?.userId || null,
        redUsername: redPlayer?.username || null,
        blackUsername: blackPlayer?.username || null,
        winnerColor: room.state.winner,
        resultType: room.state.finishReason || "finished",
        isBotMatch,
        mode: room.mode || "casual",
        summary: buildMatchSummary(room, redPlayer, blackPlayer),
        moveHistory: room.state.moveHistory,
        eloSummary,
        startedAt,
        endedAt,
        durationSeconds,
        createdAt: endedAt
      };

      if (pg) {
        await pg.query(
          `insert into match_results (match_id, room_id, red_user_id, black_user_id, red_username, black_username, winner_color, result_type, is_bot_match, mode, summary, move_history, elo_summary, started_at, ended_at, duration_seconds)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13::jsonb,$14,$15,$16)
           on conflict (match_id) do nothing`,
          [
            record.matchId,
            record.roomId,
            record.redUserId,
            record.blackUserId,
            record.redUsername,
            record.blackUsername,
            record.winnerColor,
            record.resultType,
            record.isBotMatch,
            record.mode,
            record.summary,
            JSON.stringify(record.moveHistory),
            JSON.stringify(record.eloSummary),
            record.startedAt,
            record.endedAt,
            record.durationSeconds
          ]
        );
      } else {
        memory.matches.unshift(record);
      }
      return {
        eloSummary,
        profiles: {
          red: redUser ? summarizeProfile(redUser) : null,
          black: blackUser ? summarizeProfile(blackUser) : null
        },
        record
      };
    }
  };
}

async function withMatchmakingLock(redis, instanceId, work) {
  const acquired = await redis.set(MATCHMAKING_LOCK_KEY, instanceId, { NX: true, EX: 5 });
  if (!acquired) return null;
  try {
    return await work();
  } finally {
    const owner = await redis.get(MATCHMAKING_LOCK_KEY);
    if (owner === instanceId) {
      await redis.del(MATCHMAKING_LOCK_KEY);
    }
  }
}

async function removeWaitingUserRedis(redis, userId, ttlSeconds) {
  const queueKey = await redis.get(`matchmaking:user:${userId}`);
  if (!queueKey) return;
  const key = `matchmaking:queue:${queueKey}`;
  const queue = deserializeQueue(await redis.get(key)).filter((entry) => entry.userId !== userId);
  await saveQueue(redis, key, queue, ttlSeconds);
  await redis.del(`matchmaking:user:${userId}`);
}

function removeWaitingUserMemory(memory, userId) {
  const queueKey = memory.waitingUsers.get(userId);
  if (!queueKey) return;
  const queue = (memory.waitingQueues.get(queueKey) || []).filter((entry) => entry.userId !== userId);
  saveMemoryQueue(memory, queueKey, queue);
  memory.waitingUsers.delete(userId);
}

async function saveQueue(redis, key, queue, ttlSeconds) {
  if (!queue.length) {
    await redis.del(key);
    return;
  }
  await redis.set(key, JSON.stringify(queue), { EX: ttlSeconds });
}

function saveMemoryQueue(memory, queueKey, queue) {
  if (!queue.length) {
    memory.waitingQueues.delete(queueKey);
    return;
  }
  memory.waitingQueues.set(queueKey, queue);
}

function deserializeQueue(raw) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function summarizeLiveRoom(room) {
  return {
    roomId: room.roomId,
    mode: room.mode || "casual",
    players: room.players.map((player) => ({
      userId: player.userId,
      username: player.username,
      color: player.color,
      isBot: Boolean(player.isBot)
    })),
    currentTurn: room.state.currentTurn,
    moveCount: room.state.moveHistory.length,
    status: room.state.status
  };
}

function secondsUntil(exp) {
  return Math.max(1, Math.ceil(exp - Date.now() / 1000));
}

function computeEloSummary(redUser, blackUser, winnerColor, isBotMatch) {
  if (!redUser || !blackUser || isBotMatch) {
    return { 
      red: 0, 
      black: 0,
      redNewElo: redUser?.elo || 0,
      blackNewElo: blackUser?.elo || 0,
      redNewRank: redUser?.rank || '',
      blackNewRank: blackUser?.rank || ''
    };
  }

  const expectedRed = 1 / (1 + 10 ** ((blackUser.elo - redUser.elo) / 400));
  const actualRed = winnerColor === "red" ? 1 : winnerColor === "black" ? 0 : 0.5;
  const actualBlack = 1 - actualRed;
  const k = 24;
  
  const redChange = Math.round(k * (actualRed - expectedRed));
  const blackChange = Math.round(k * (actualBlack - (1 - expectedRed)));
  const redNewElo = redUser.elo + redChange;
  const blackNewElo = blackUser.elo + blackChange;
  
  return {
    red: redChange,
    black: blackChange,
    redNewElo,
    blackNewElo,
    redNewRank: getRankName(redNewElo),
    blackNewRank: getRankName(blackNewElo)
  };
}

function nextStats(stats, didWin, isDraw) {
  return {
    wins: stats.wins + (didWin ? 1 : 0),
    losses: stats.losses + (!didWin && !isDraw ? 1 : 0),
    draws: stats.draws + (isDraw ? 1 : 0)
  };
}

function getRankName(elo) {
  if (elo >= 1700) return "Master";
  if (elo >= 1450) return "Diamond";
  if (elo >= 1250) return "Gold";
  if (elo >= 1100) return "Silver";
  return "Bronze";
}

function summarizeProfile(user) {
  return {
    userId: user.userId,
    username: user.username,
    email: user.email || null,
    phone: user.phone || null,
    authProvider: user.authProvider || "password",
    role: user.role || "player",
    elo: user.elo,
    rank: user.rank,
    coins: user.coins,
    selectedSkinId: user.selectedSkinId,
    ownedSkins: user.ownedSkins,
    stats: user.stats,
    isBanned: Boolean(user.isBanned),
    banReason: user.banReason || ""
  };
}

function normalizeUser(row) {
  return {
    userId: row.user_id,
    username: row.username,
    password: row.password,
    email: row.email || null,
    phone: row.phone || null,
    authProvider: row.auth_provider || "password",
    role: row.role || "player",
    elo: row.elo,
    rank: row.rank,
    coins: row.coins,
    selectedSkinId: row.selected_skin_id,
    ownedSkins: Array.isArray(row.owned_skins) ? row.owned_skins : JSON.parse(row.owned_skins || "[]"),
    stats: typeof row.stats === "object" ? row.stats : JSON.parse(row.stats),
    isBanned: Boolean(row.is_banned),
    banReason: row.ban_reason || "",
    blockedUserIds: Array.isArray(row.blocked_user_ids) ? row.blocked_user_ids : JSON.parse(row.blocked_user_ids || "[]"),
    mutedUserIds: Array.isArray(row.muted_user_ids) ? row.muted_user_ids : JSON.parse(row.muted_user_ids || "[]"),
    // Placement matches & seasonal fields
    placementMatchesPlayed: row.placement_matches_played ?? 0,
    isPlacementActive: row.is_placement_active ?? true,
    seasonalEloStart: row.seasonal_elo_start ?? 1000,
    lastActiveAt: row.last_active_at || row.created_at || new Date().toISOString(),
    matchmakingStats: typeof row.matchmaking_stats === "object" ? row.matchmaking_stats : JSON.parse(row.matchmaking_stats || "{}"),
    smurfScore: row.smurf_score ?? 0,
    seasonId: row.season_id || 'season_1'
  };
}

function normalizeMatchRecord(row) {
  return {
    matchId: row.match_id,
    roomId: row.room_id,
    redUserId: row.red_user_id,
    blackUserId: row.black_user_id,
    redUsername: row.red_username || null,
    blackUsername: row.black_username || null,
    winnerColor: row.winner_color,
    resultType: row.result_type,
    isBotMatch: row.is_bot_match,
    mode: row.mode || "casual",
    summary: row.summary || "",
    moveHistory: typeof row.move_history === "object" ? row.move_history : JSON.parse(row.move_history),
    eloSummary: typeof row.elo_summary === "object" ? row.elo_summary : JSON.parse(row.elo_summary),
    startedAt: row.started_at || null,
    endedAt: row.ended_at || null,
    durationSeconds: row.duration_seconds ?? null,
    createdAt: row.created_at
  };
}

function normalizeTransaction(row) {
  return {
    transactionId: row.transaction_id,
    userId: row.user_id,
    itemId: row.item_id,
    price: row.price,
    transactionType: row.transaction_type,
    createdAt: row.created_at
  };
}

function normalizeReport(row) {
  return {
    reportId: row.report_id,
    reporterUserId: row.reporter_user_id,
    targetUserId: row.target_user_id,
    reason: row.reason,
    context: typeof row.context === "object" ? row.context : JSON.parse(row.context || "{}"),
    status: row.status || "open",
    resolutionNote: row.resolution_note || "",
    resolvedByUserId: row.resolved_by_user_id || null,
    resolvedAt: row.resolved_at || null,
    createdAt: row.created_at
  };
}

function normalizeAudit(row) {
  return {
    auditId: row.audit_id,
    actorUserId: row.actor_user_id,
    action: row.action,
    targetUserId: row.target_user_id,
    detail: typeof row.detail === "object" ? row.detail : JSON.parse(row.detail || "{}"),
    createdAt: row.created_at
  };
}

function createTransaction(userId, item, transactionType) {
  return {
    transactionId: crypto.randomUUID(),
    userId,
    itemId: item.itemId,
    price: item.price || 0,
    transactionType,
    createdAt: new Date().toISOString()
  };
}

async function saveTransaction(pg, memory, transaction) {
  if (pg) {
    await pg.query(`insert into shop_transactions (transaction_id, user_id, item_id, price, transaction_type) values ($1,$2,$3,$4,$5)`, [transaction.transactionId, transaction.userId, transaction.itemId, transaction.price, transaction.transactionType]);
    return;
  }
  memory.transactions.unshift(transaction);
}

async function appendAudit(pg, memory, audit) {
  if (pg) {
    await pg.query(`insert into moderation_audit (audit_id, actor_user_id, action, target_user_id, detail) values ($1,$2,$3,$4,$5::jsonb)`, [audit.auditId, audit.actorUserId || null, audit.action, audit.targetUserId || null, JSON.stringify(audit.detail || {})]);
    return;
  }
  memory.audit.unshift(audit);
}

async function updateRelationList(storage, userId, targetUserId, enabled, field, pg, memory, action) {
  const user = await storage.getUserById(userId);
  if (!user) {
    return { ok: false, error: { code: "USER_NOT_FOUND", message: "Khong tim thay nguoi choi" } };
  }
  const current = new Set(user[field] || []);
  if (enabled) current.add(targetUserId);
  else current.delete(targetUserId);
  user[field] = [...current];
  await storage.updateUser(user);
  await appendAudit(pg, memory, { auditId: crypto.randomUUID(), actorUserId: userId, action, targetUserId, detail: { field, enabled }, createdAt: new Date().toISOString() });
  return { ok: true, profile: summarizeProfile(user) };
}

function buildMatchSummary(room, redPlayer, blackPlayer) {
  const winnerLabel = room.state.winner === "red"
    ? redPlayer?.username || "Ben do"
    : room.state.winner === "black"
      ? blackPlayer?.username || "Ben den"
      : "Hai ben";
  switch (room.state.finishReason) {
    case "checkmate":
      return `${winnerLabel} thang bang chieu bi`;
    case "resign":
      return `${winnerLabel} thang do doi thu xin thua`;
    case "draw_agreement":
      return "Hai ben dong y hoa";
    case "disconnect_forfeit":
      return `${winnerLabel} thang do doi thu mat ket noi`;
    default:
      return room.state.winner ? `${winnerLabel} gianh chien thang` : "Tran dau ket thuc";
  }
}

function getRankProgress(elo) {
  const ranks = [
    { name: 'Bronze', min: 0, max: 1100 },
    { name: 'Silver', min: 1100, max: 1250 },
    { name: 'Gold', min: 1250, max: 1450 },
    { name: 'Diamond', min: 1450, max: 1700 },
    { name: 'Master', min: 1700, max: 3000 }
  ];
  
  const currentRank = ranks.find(r => elo >= r.min && elo < r.max) || ranks[ranks.length - 1];
  const progress = (elo - currentRank.min) / (currentRank.max - currentRank.min);
  const nextRank = ranks[ranks.indexOf(currentRank) + 1];
  
  return {
    currentRank: currentRank.name,
    progress: Math.min(1, Math.max(0, progress)),
    eloNeededForNext: nextRank ? nextRank.min - elo : 0,
    nextRank: nextRank?.name || null
  };
}

/**
 * Calculate ELO decay for inactive players
 * @param {number} elo - Current ELO
 * @param {number} daysInactive - Days since last active
 * @returns {object} - { decayAmount, newElo, shouldDecay }
 */
function calculateEloDecay(elo, daysInactive) {
  const DECAY_THRESHOLD_DAYS = 30;
  const DECAY_PER_WEEK = 50; // ELO points lost per week after threshold
  
  if (daysInactive <= DECAY_THRESHOLD_DAYS) {
    return { decayAmount: 0, newElo: elo, shouldDecay: false };
  }
  
  const weeksInactive = Math.floor((daysInactive - DECAY_THRESHOLD_DAYS) / 7);
  const decayAmount = Math.min(weeksInactive * DECAY_PER_WEEK, elo - 100); // Don't go below 100
  const newElo = Math.max(100, elo - decayAmount);
  
  return { decayAmount, newElo, shouldDecay: true };
}

/**
 * Detect potential smurf accounts based on performance metrics
 * @param {object} user - User object with stats
 * @param {number} avgOpponentElo - Average ELO of opponents faced
 * @returns {object} - { smurfScore, isPotentialSmurf, reasons }
 */
function detectSmurf(user, avgOpponentElo) {
  const stats = user.stats || { wins: 0, losses: 0, draws: 0 };
  const totalGames = stats.wins + stats.losses + stats.draws;
  
  if (totalGames < 5) {
    return { smurfScore: 0, isPotentialSmurf: false, reasons: [] };
  }
  
  const winRate = stats.wins / totalGames;
  const eloDifference = avgOpponentElo - user.elo;
  let smurfScore = 0;
  const reasons = [];
  
  // High win rate against higher ELO opponents
  if (winRate > 0.8 && eloDifference > 100) {
    smurfScore += 40;
    reasons.push('Win rate >80% against higher ELO opponents');
  }
  
  // Rapid ELO gain
  if (user.placementMatchesPlayed && user.placementMatchesPlayed < 5 && winRate > 0.7) {
    smurfScore += 30;
    reasons.push('High win rate during placement matches');
  }
  
  // New account with high performance
  if (totalGames < 20 && winRate > 0.75) {
    smurfScore += 25;
    reasons.push('New account with >75% win rate');
  }
  
  // Dominating lower rank opponents
  if (eloDifference < -200 && winRate > 0.9) {
    smurfScore += 35;
    reasons.push('Dominating much lower ELO opponents');
  }
  
  return {
    smurfScore: Math.min(100, smurfScore),
    isPotentialSmurf: smurfScore >= 60,
    reasons
  };
}

/**
 * Get matchmaking statistics for a user
 * @param {object} user - User object
 * @returns {object} - Matchmaking stats
 */
function getMatchmakingStats(user) {
  const defaultStats = {
    totalQueueTime: 0,
    queueCount: 0,
    avgQueueTime: 0,
    matchesFound: 0,
    noMatchCount: 0
  };
  
  const stats = user.matchmakingStats || defaultStats;
  return {
    ...defaultStats,
    ...stats,
    avgQueueTime: stats.queueCount > 0 ? Math.round(stats.totalQueueTime / stats.queueCount) : 0
  };
}

/**
 * Update matchmaking stats after a queue attempt
 * @param {object} currentStats - Current matchmaking stats
 * @param {number} queueTimeMs - Time spent in queue (ms)
 * @param {boolean} foundMatch - Whether a match was found
 * @returns {object} - Updated stats
 */
function updateMatchmakingStats(currentStats, queueTimeMs, foundMatch) {
  const stats = { ...currentStats };
  stats.totalQueueTime += queueTimeMs;
  stats.queueCount += 1;
  
  if (foundMatch) {
    stats.matchesFound += 1;
  } else {
    stats.noMatchCount += 1;
  }
  
  stats.avgQueueTime = stats.queueCount > 0 
    ? Math.round(stats.totalQueueTime / stats.queueCount) 
    : 0;
  
  return stats;
}

/**
 * Record a placement match result
 * @param {object} user - User object
 * @param {boolean} didWin - Whether the user won
 * @returns {object} - Updated placement info
 */
function recordPlacementMatch(user, didWin) {
  const placementMatchesPlayed = (user.placementMatchesPlayed || 0) + 1;
  const isPlacementActive = placementMatchesPlayed < 5;
  
  // Placement matches use modified ELO calculation
  const placementBonus = didWin ? 20 : 0; // Bonus ELO for wins during placement
  
  return {
    placementMatchesPlayed,
    isPlacementActive,
    placementBonus
  };
}

/**
 * Perform seasonal ELO reset (soft reset)
 * @param {number} currentElo - Current ELO
 * @param {string} seasonId - New season ID
 * @returns {object} - { newElo, seasonalEloStart, seasonId }
 */
function performSeasonalReset(currentElo, seasonId) {
  const RESET_FACTOR = 0.5; // Reset to midpoint between 1000 and current ELO
  const MIN_ELO = 1000;
  const MAX_RESET_ELO = 1700; // Cap reset ELO for Master tier players
  
  const adjustedElo = Math.min(currentElo, MAX_RESET_ELO);
  const newElo = Math.round(MIN_ELO + (adjustedElo - MIN_ELO) * RESET_FACTOR);
  
  return {
    newElo,
    seasonalEloStart: newElo,
    seasonId,
    previousSeasonElo: currentElo
  };
}

// Export utility functions for use in other modules
export {
  calculateEloDecay,
  detectSmurf,
  getMatchmakingStats,
  updateMatchmakingStats,
  recordPlacementMatch,
  performSeasonalReset,
  getRankProgress,
  computeEloSummary
};










