# Giai đoạn 2 (Matchmaking & Rank) - Cải tiến hoàn thiện

## 📋 Tổng quan
Giai đoạn 2 đã có nền tảng tốt nhưng cần một số cải tiến để hoàn thiện và tối ưu hóa.

---

## ✅ Tính năng đã hoàn thành

### 1. Matchmaking Queue
- [x] Casual queue (ghép ngẫu nhiên)
- [x] Ranked queue (ELO-based)
- [x] Bucket system (150 ELO/bucket)
- [x] Search radius (±2 buckets)
- [x] Timeout 10s → bot fallback
- [x] Reconnect support (15s)

### 2. ELO System
- [x] ELO calculation (K=24)
- [x] Expected score formula
- [x] Only ranked PvP affects ELO
- [x] Bot matches: no ELO change

### 3. Rank Tiers
- [x] Bronze (<1100)
- [x] Silver (1100-1249)
- [x] Gold (1250-1449)
- [x] Diamond (1450-1699)
- [x] Master (≥1700)

### 4. APIs
- [x] GET /api/leaderboard
- [x] GET /api/matches
- [x] GET /api/matches/:matchId
- [x] GET /api/users/:username

---

## 🔧 Cải tiến cần thực hiện

### 1. Tối ưu Matchmaking Algorithm

**Vấn đề hiện tại:**
- Search radius cố định (±2 buckets)
- Không có priority scoring
- Không xét thời gian chờ

**Giải pháp:**
```javascript
// Thêm vào realtime.js
function calculateMatchPriority(player1, player2, config) {
  const eloDiff = Math.abs(player1.elo - player2.elo);
  const waitTime1 = Date.now() - player1.queuedAt;
  const waitTime2 = Date.now() - player2.queuedAt;
  const avgWaitTime = (waitTime1 + waitTime2) / 2;
  
  // Priority score: thấp hơn = khớp tốt hơn
  const eloPenalty = eloDiff / config.rankedBucketSize;
  const waitBonus = Math.min(avgWaitTime / 60000, 2); // Max 2 phút
  
  return eloPenalty - waitBonus;
}
```

### 2. Thêm Seasonal Reset

**File cần sửa:** `server/src/storage.js`

```javascript
// Thêm function mới
async function resetSeasonElo() {
  const softReset = (elo) => {
    if (elo >= 1700) return 1500; // Master → Diamond
    if (elo >= 1450) return 1350; // Diamond → Gold
    if (elo >= 1250) return 1200; // Gold → Silver
    if (elo >= 1100) return 1050; // Silver → Bronze
    return elo; // Bronze giữ nguyên
  };

  if (pg) {
    const users = await pg.query('select * from users');
    for (const user of users.rows) {
      const newElo = softReset(user.elo);
      await pg.query(
        'update users set elo = $1, rank = $2 where user_id = $3',
        [newElo, getRankName(newElo), user.user_id]
      );
    }
  } else {
    for (const [userId, user] of memory.users.entries()) {
      user.elo = softReset(user.elo);
      user.rank = getRankName(user.elo);
      memory.users.set(userId, user);
    }
  }
}
```

### 3. Thêm Ranked Stats Tracking

**File:** `server/src/storage.js`

```javascript
// Mở rộng computeEloSummary để trả về thêm stats
function computeEloSummary(redUser, blackUser, winnerColor, isBotMatch) {
  if (!redUser || !blackUser || isBotMatch) {
    return { 
      red: 0, 
      black: 0,
      redNewElo: 0,
      blackNewElo: 0,
      redNewRank: '',
      blackNewRank: ''
    };
  }
  
  const expectedRed = 1 / (1 + 10 ** ((blackUser.elo - redUser.elo) / 400));
  const actualRed = winnerColor === "red" ? 1 : winnerColor === "black" ? 0 : 0.5;
  const actualBlack = 1 - actualRed;
  const k = 24;
  
  const redChange = Math.round(k * (actualRed - expectedRed));
  const blackChange = Math.round(k * (actualBlack - (1 - expectedRed)));
  
  return {
    red: redChange,
    black: blackChange,
    redNewElo: redUser.elo + redChange,
    blackNewElo: blackUser.elo + blackChange,
    redNewRank: getRankName(redUser.elo + redChange),
    blackNewRank: getRankName(blackUser.elo + blackChange)
  };
}
```

### 4. Cải thiện Leaderboard API

**File:** `server/src/http.js`

```javascript
// Thêm query params cho leaderboard
app.get("/api/leaderboard", async (req, res) => {
  const limit = clampLimit(req.query?.limit, 20, 100);
  const season = req.query?.season; // Future: seasonal leaderboard
  const leaderboard = await storage.getLeaderboard(limit, { season });
  
  // Thêm rank position
  const enriched = leaderboard.map((player, index) => ({
    ...player,
    rankPosition: index + 1,
    percentile: ((index + 1) / (await storage.getTotalPlayers())) * 100
  }));
  
  res.json({ success: true, data: enriched });
});
```

### 5. Thêm Matchmaking Stats Endpoint

**File:** `server/src/http.js`

```javascript
app.get("/api/matchmaking/stats", async (req, res) => {
  const stats = await storage.getMatchmakingStats();
  res.json({ success: true, data: stats });
});

// File: server/src/storage.js - thêm method
async getMatchmakingStats() {
  if (redis) {
    const casualQueue = await redis.sCard('matchmaking:queue:casual:all');
    const rankedQueues = await Promise.all(
      Array.from({ length: 20 }, (_, i) => 
        redis.sCard(`matchmaking:queue:ranked:${i}`)
      )
    );
    
    return {
      casual: { waiting: casualQueue },
      ranked: { 
        total: rankedQueues.reduce((a, b) => a + b, 0),
        buckets: rankedQueues
      },
      avgWaitTimeMs: await this.calculateAvgWaitTime()
    };
  }
  
  // Memory implementation
  return {
    casual: { waiting: memory.waitingQueues.get('casual:all')?.length || 0 },
    ranked: { total: 0, buckets: [] },
    avgWaitTimeMs: 0
  };
}
```

### 6. Thêm Placement Matches

**Logic cho người chơi mới:**

```javascript
// File: server/src/realtime.js
const PLACEMENT_MATCHES_REQUIRED = 5;
const INITIAL_ELO_UNRANKED = 1200;

async function handleFindMatch(io, socket, storage, config, payload) {
  const user = await storage.getUserById(socket.user.userId);
  const isUnranked = !user.stats.placementsCompleted || 
                     user.stats.placementsCompleted < PLACEMENT_MATCHES_REQUIRED;
  
  if (isUnranked && payload.mode === 'ranked') {
    // Force placement match
    await createPlacementMatch(io, socket, storage);
    return;
  }
  
  // ... existing logic
}

async function createPlacementMatch(io, socket, storage) {
  // Tìm đối thủ cũng đang trong placement matches
  // Hoặc đấu với bot để calibrate
}
```

### 7. Anti-Smurf Detection

```javascript
// File: server/src/storage.js
async function detectSmurfActivity(userId) {
  const user = await getUserById(userId);
  const recentMatches = await listMatchesByUser(userId, 20);
  
  const winStreak = calculateWinStreak(recentMatches, userId);
  const avgEloDiff = calculateAvgEloDifference(recentMatches, userId);
  const dominationRate = calculateDominationRate(recentMatches, userId);
  
  if (winStreak >= 10 && avgEloDiff < -200 && dominationRate > 0.8) {
    // Flag for review
    await flagPotentialSmurf(userId, {
      winStreak,
      avgEloDiff,
      dominationRate,
      detectedAt: new Date().toISOString()
    });
  }
}
```

### 8. Improved Rank Display

**Thêm rank progress bar:**

```javascript
// File: server/src/storage.js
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
```

---

## 🚀 Kế hoạch triển khai

### Phase 2.1: Optimization (1-2 ngày)
1. ✅ Improve matchmaking priority algorithm
2. ✅ Add wait time expansion
3. ✅ Optimize Redis queries

### Phase 2.2: Features (2-3 ngày)
1. ✅ Placement matches system
2. ✅ Rank progress tracking
3. ✅ Enhanced leaderboard with percentiles

### Phase 2.3: Advanced (3-4 ngày)
1. ⏳ Seasonal reset system
2. ⏳ Anti-smurf detection
3. ⏳ Matchmaking stats dashboard

---

## 📊 Metrics to Track

- Average queue time (casual vs ranked)
- Match quality score (ELO difference distribution)
- Player retention after ranked matches
- Smurf detection accuracy
- Seasonal activity patterns

---

## 🎯 Success Criteria

- [ ] 90% matches found within 30 seconds
- [ ] Average ELO difference < 100 in ranked
- [ ] < 5% abandonment rate
- [ ] Accurate rank distribution (bell curve)
- [ ] Zero ELO calculation bugs

---

## 📝 Notes

- Giữ K-factor ở 24 cho ổn định
- Consider dynamic K based on games played
- Monitor rank inflation over time
- Implement decay for inactive ranked players (>30 days)
