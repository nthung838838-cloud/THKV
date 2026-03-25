import fs from "node:fs";
import path from "node:path";

loadEnvFile();

export const config = {
  port: Number(process.env.PORT || 3000),
  publicBaseUrl: process.env.PUBLIC_BASE_URL || `http://localhost:${Number(process.env.PORT || 3000)}`,
  clientOrigin: process.env.CLIENT_ORIGIN || "http://localhost:8080",
  jwtSecret: process.env.JWT_SECRET || "dev-only-secret",
  adminApiKey: process.env.ADMIN_API_KEY || "dev-admin-key",
  adminSeedUsername: process.env.ADMIN_SEED_USERNAME || "admin_master",
  adminSeedPassword: process.env.ADMIN_SEED_PASSWORD || "admin123",
  sessionTtlSeconds: Number(process.env.SESSION_TTL_SECONDS || 60 * 60 * 24 * 7),
  otpTtlSeconds: Number(process.env.OTP_TTL_SECONDS || 60 * 5),
  emailOtpDevMode: process.env.EMAIL_OTP_DEV_MODE !== "false",
  emailFrom: process.env.EMAIL_FROM || process.env.OUTLOOK_EMAIL || "noreply@thienhakyvuong.local",
  outlookEmail: process.env.OUTLOOK_EMAIL || "",
  outlookAppPassword: process.env.OUTLOOK_APP_PASSWORD || "",
  smtpHost: process.env.SMTP_HOST || "",
  smtpPort: Number(process.env.SMTP_PORT || 587),
  smtpSecure: process.env.SMTP_SECURE === "true",
  smtpUser: process.env.SMTP_USER || "",
  smtpPass: process.env.SMTP_PASS || "",
  roomTtlSeconds: Number(process.env.ROOM_TTL_SECONDS || 60 * 60 * 6),
  matchmakingTtlSeconds: Number(process.env.MATCHMAKING_TTL_SECONDS || 30),
  rankedBucketSize: Number(process.env.RANKED_BUCKET_SIZE || 150),
  rankedSearchRadius: Number(process.env.RANKED_SEARCH_RADIUS || 2),
  oauthStateTtlSeconds: Number(process.env.OAUTH_STATE_TTL_SECONDS || 60 * 10),
  googleClientId: process.env.GOOGLE_CLIENT_ID || "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
  facebookClientId: process.env.FACEBOOK_CLIENT_ID || "",
  facebookClientSecret: process.env.FACEBOOK_CLIENT_SECRET || "",
  databaseUrl: process.env.DATABASE_URL || "",
  redisUrl: process.env.REDIS_URL || ""
};

function loadEnvFile() {
  const envPath = path.join(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    const [, key, rawValue] = match;
    if (process.env[key] !== undefined) continue;
    process.env[key] = stripEnvQuotes(rawValue);
  }
}

function stripEnvQuotes(value) {
  const trimmed = String(value || "").trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}
