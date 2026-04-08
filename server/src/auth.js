import crypto from "node:crypto";
import nodemailer from "nodemailer";
import { config } from "./config.js";

const PASSWORD_PREFIX = "scrypt";
const TOKEN_PREFIX = "ct1";
const phoneAliasByNumber = new Map();
const socialAliasByKey = new Map();
let mailTransporter = null;

export async function seedDemoUser(storage) {
  const existing = await storage.getUserByUsername("guest_player");
  if (existing) {
    if (existing.phone) phoneAliasByNumber.set(existing.phone, existing.username);
  } else {
    const user = createUser({
      username: "guest_player",
      email: "guest@thienhakyvuong.local",
      phone: "0900000001",
      password: hashPassword("demo"),
      authProvider: "password"
    });
    await storage.createUser(user);
    phoneAliasByNumber.set("0900000001", user.username);
  }

  const adminExisting = await storage.getUserByUsername(config.adminSeedUsername);
  if (!adminExisting) {
    const adminUser = createUser({
      username: config.adminSeedUsername,
      email: "admin@thienhakyvuong.local",
      password: hashPassword(config.adminSeedPassword),
      authProvider: "password",
      role: "admin"
    });
    adminUser.rank = "Administrator";
    adminUser.elo = 2400;
    adminUser.coins = 999999;
    await storage.createUser(adminUser);
  }
}

export function createUser({ username, password, email = null, phone = null, authProvider = "password", role = "player" }) {
  return {
    userId: crypto.randomUUID(),
    username,
    password,
    email,
    phone,
    authProvider,
    role,
    elo: 1000,
    rank: "Bronze",
    coins: 1000,
    selectedSkinId: "skin_classic",
    ownedSkins: ["skin_classic"],
    stats: { wins: 0, losses: 0, draws: 0 },
    isBanned: false,
    banReason: "",
    blockedUserIds: [],
    mutedUserIds: [],
    // Placement matches tracking
    placementMatchesPlayed: 0,
    isPlacementActive: true,
    // Seasonal data
    seasonalEloStart: 1000,
    lastActiveAt: new Date().toISOString()
  };
}

export async function registerUser(storage, usernameOrPayload, passwordArg = "", phoneArg = null) {
  const payload = typeof usernameOrPayload === "object" && usernameOrPayload !== null
    ? usernameOrPayload
    : { username: usernameOrPayload, password: passwordArg, phone: phoneArg };

  const username = String(payload.username || "").trim();
  const password = String(payload.password || "").trim();
  const email = normalizeEmail(payload.email);
  const phone = normalizePhone(payload.phone);

  if (!username || !password) {
    return { ok: false, error: { code: "BAD_REQUEST", message: "Tên tài khoản và mật khẩu là bắt buộc" } };
  }
  if (password.length < 4) {
    return { ok: false, error: { code: "WEAK_PASSWORD", message: "Mật khẩu phải có ít nhất 4 ký tự" } };
  }
  if (!email && !phone) {
    return { ok: false, error: { code: "BAD_REQUEST", message: "Cần ít nhất email hoặc số điện thoại" } };
  }
  if (await storage.getUserByUsername(username)) {
    return { ok: false, error: { code: "USERNAME_ALREADY_EXISTS", message: "Tên tài khoản đã tồn tại" } };
  }
  if (email && await storage.getUserByEmail?.(email)) {
    return { ok: false, error: { code: "EMAIL_ALREADY_EXISTS", message: "Email đã được sử dụng" } };
  }
  if (phone) {
    const existingPhone = (await storage.getUserByPhone?.(phone)) || (phoneAliasByNumber.has(phone) ? await storage.getUserByUsername(phoneAliasByNumber.get(phone)) : null);
    if (existingPhone) {
      return { ok: false, error: { code: "PHONE_ALREADY_EXISTS", message: "Số điện thoại đã được sử dụng" } };
    }
  }

  const user = createUser({ username, password: hashPassword(password), email, phone, authProvider: "password" });
  await storage.createUser(user);
  if (phone) phoneAliasByNumber.set(phone, user.username);
  return { ok: true, user };
}

export async function requestOtp(storage, config, phone) {
  const normalizedPhone = normalizePhone(phone);
  if (!normalizedPhone) {
    return { ok: false, error: { code: "INVALID_PHONE", message: "Số điện thoại không hợp lệ" } };
  }
  const otpCode = createOtpCode();
  await storage.saveOtpCode(normalizedPhone, otpCode, { purpose: "login", channel: "phone", phone: normalizedPhone });
  return { ok: true, data: { phone: normalizedPhone, expiresIn: config.otpTtlSeconds, devOtpCode: otpCode } };
}

export async function requestEmailOtp(storage, config, email, purpose = "reset_password") {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) {
    return { ok: false, error: { code: "INVALID_EMAIL", message: "Email không hợp lệ" } };
  }

  if (purpose === "reset_password") {
    const user = await storage.getUserByEmail?.(normalizedEmail);
    if (!user) {
      return { ok: false, error: { code: "EMAIL_NOT_FOUND", message: "Không tìm thấy tài khoản với email này" } };
    }
  }

  const otpCode = createOtpCode();
  const otpKey = buildEmailOtpKey(normalizedEmail, purpose);
  await storage.saveOtpCode(otpKey, otpCode, { purpose, channel: "email", email: normalizedEmail });
  const delivery = await deliverEmailOtp(config, { email: normalizedEmail, otpCode, purpose });
  return {
    ok: true,
    data: {
      email: normalizedEmail,
      expiresIn: config.otpTtlSeconds,
      delivery,
      ...(config.emailOtpDevMode || delivery.provider === "dev-console" ? { devOtpCode: otpCode } : {})
    }
  };
}

export async function resetPasswordWithEmailOtp(storage, config, email, otpCode, newPassword) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail || !String(otpCode || "").trim() || !String(newPassword || "").trim()) {
    return { ok: false, error: { code: "BAD_REQUEST", message: "Email, OTP và mật khẩu mới là bắt buộc" } };
  }
  if (String(newPassword).trim().length < 4) {
    return { ok: false, error: { code: "WEAK_PASSWORD", message: "Mật khẩu mới phải có ít nhất 4 ký tự" } };
  }

  const consumed = await storage.consumeOtpCode(buildEmailOtpKey(normalizedEmail, "reset_password"), String(otpCode).trim());
  if (!consumed) {
    return { ok: false, error: { code: "INVALID_OTP", message: "OTP không đúng hoặc đã hết hạn" } };
  }

  const user = await storage.getUserByEmail?.(normalizedEmail);
  if (!user) {
    return { ok: false, error: { code: "EMAIL_NOT_FOUND", message: "Không tìm thấy tài khoản với email này" } };
  }

  user.password = hashPassword(String(newPassword).trim());
  user.authProvider = user.authProvider || "password";
  await storage.updateUser(user);
  return { ok: true, user };
}

export async function loginWithOtp(storage, config, phone, otpCode) {
  const normalizedPhone = normalizePhone(phone);
  if (!normalizedPhone || !String(otpCode || "").trim()) {
    return { ok: false, error: { code: "BAD_REQUEST", message: "Số điện thoại và OTP là bắt buộc" } };
  }

  const consumed = await storage.consumeOtpCode(normalizedPhone, String(otpCode).trim());
  if (!consumed) {
    return { ok: false, error: { code: "INVALID_OTP", message: "OTP không đúng hoặc đã hết hạn" } };
  }

  let user = (await storage.getUserByPhone?.(normalizedPhone)) || (phoneAliasByNumber.has(normalizedPhone) ? await storage.getUserByUsername(phoneAliasByNumber.get(normalizedPhone)) : null);
  if (!user) {
    const username = await buildUniqueUsername(storage, `kythu_${normalizedPhone.slice(-4)}`);
    user = createUser({
      username,
      password: hashPassword(`${normalizedPhone}:${Date.now()}`),
      phone: normalizedPhone,
      authProvider: "otp"
    });
    await storage.createUser(user);
    phoneAliasByNumber.set(normalizedPhone, user.username);
  }

  if (user.isBanned) {
    return { ok: false, error: { code: "ACCOUNT_BANNED", message: user.banReason || "Tài khoản đang bị khóa" } };
  }

  const token = createSignedToken(config, user.userId);
  return { ok: true, user, token };
}

export async function loginWithSocial(storage, config, provider, payload = {}) {
  const normalizedProvider = ["facebook", "google"].includes(provider) ? provider : null;
  if (!normalizedProvider) {
    return { ok: false, error: { code: "INVALID_PROVIDER", message: "Nhà cung cấp đăng nhập không hợp lệ" } };
  }

  const externalId = String(payload.externalId || payload.token || crypto.randomUUID()).slice(0, 48);
  const socialKey = `${normalizedProvider}:${externalId}`;
  const email = normalizeEmail(payload.email);
  const phone = normalizePhone(payload.phone);
  let user = null;
  if (email) user = await storage.getUserByEmail?.(email);
  if (!user && phone) user = await storage.getUserByPhone?.(phone);
  if (!user && socialAliasByKey.has(socialKey)) user = await storage.getUserByUsername(socialAliasByKey.get(socialKey));

  if (!user) {
    const username = await buildUniqueUsername(storage, payload.username || `${normalizedProvider}_${externalId.slice(-6)}`);
    user = createUser({
      username,
      password: hashPassword(`${normalizedProvider}:${externalId}`),
      email,
      phone,
      authProvider: normalizedProvider
    });
    await storage.createUser(user);
  } else {
    if (email && !user.email) user.email = email;
    if (phone && !user.phone) user.phone = phone;
    user.authProvider = normalizedProvider;
    await storage.updateUser(user);
  }

  if (phone) phoneAliasByNumber.set(phone, user.username);
  socialAliasByKey.set(socialKey, user.username);

  if (user.isBanned) {
    return { ok: false, error: { code: "ACCOUNT_BANNED", message: user.banReason || "Tài khoản đang bị khóa" } };
  }

  const token = createSignedToken(config, user.userId);
  return { ok: true, user, token };
}

export async function loginUser(storage, config, identifier, password) {
  const normalizedIdentifier = String(identifier || "").trim();
  const user = await findUserByIdentifier(storage, normalizedIdentifier);
  if (!user || !verifyPassword(password, user.password)) {
    return { ok: false, error: { code: "INVALID_CREDENTIALS", message: "Thông tin đăng nhập không đúng" } };
  }

  if (user.isBanned) {
    return { ok: false, error: { code: "ACCOUNT_BANNED", message: user.banReason || "Tài khoản đang bị khóa" } };
  }

  if (!isPasswordHashed(user.password)) {
    user.password = hashPassword(password);
    await storage.updateUser(user);
  }

  const token = createSignedToken(config, user.userId);
  return { ok: true, user, token };
}

export async function logoutUser(storage, config, token) {
  const tokenInfo = readToken(config, token);
  if (tokenInfo.kind === "signed") {
    await storage.revokeToken(token, tokenInfo.exp);
    return { ok: true };
  }
  if (tokenInfo.kind === "legacy") {
    await storage.deleteToken(token);
    return { ok: true };
  }
  return { ok: false, error: { code: "INVALID_TOKEN", message: "Token không hợp lệ" } };
}

export async function resolveUserByToken(storage, config, token) {
  if (!token || await storage.isTokenRevoked(token)) return null;
  const tokenInfo = readToken(config, token);
  if (tokenInfo.kind === "signed") {
    const user = await storage.getUserById(tokenInfo.userId);
    return user?.isBanned ? null : user;
  }
  if (tokenInfo.kind === "legacy") {
    const legacyUserId = await storage.getUserIdByToken(token);
    if (!legacyUserId) return null;
    const user = await storage.getUserById(legacyUserId);
    return user?.isBanned ? null : user;
  }
  return null;
}

export function sanitizeUser(user) {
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
    blockedUserIds: user.blockedUserIds || [],
    mutedUserIds: user.mutedUserIds || []
  };
}

function isPasswordHashed(passwordHash) {
  return String(passwordHash || "").startsWith(`${PASSWORD_PREFIX}$`);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derivedKey = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${PASSWORD_PREFIX}$${salt}$${derivedKey}`;
}

function verifyPassword(password, storedPassword) {
  if (!isPasswordHashed(storedPassword)) return password === storedPassword;
  const [, salt, expectedHex] = String(storedPassword).split("$");
  if (!salt || !expectedHex) return false;
  const actual = Buffer.from(crypto.scryptSync(password, salt, 64).toString("hex"), "hex");
  const expected = Buffer.from(expectedHex, "hex");
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function createSignedToken(config, userId) {
  const payload = { uid: userId, exp: Math.floor(Date.now() / 1000) + config.sessionTtlSeconds };
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = sign(config.jwtSecret, encodedPayload);
  return `${TOKEN_PREFIX}.${encodedPayload}.${signature}`;
}

function readToken(config, token) {
  const signed = verifySignedToken(config, token);
  if (signed) return { kind: "signed", userId: signed.uid, exp: signed.exp };
  if (String(token || "").trim()) return { kind: "legacy" };
  return { kind: "invalid" };
}

function verifySignedToken(config, token) {
  const [prefix, encodedPayload, signature] = String(token || "").split(".");
  if (prefix !== TOKEN_PREFIX || !encodedPayload || !signature) return null;
  const expectedSignature = sign(config.jwtSecret, encodedPayload);
  const actual = Buffer.from(signature);
  const expected = Buffer.from(expectedSignature);
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
    if (!payload?.uid || !payload?.exp) return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

function sign(secret, encodedPayload) {
  return crypto.createHmac("sha256", secret).update(encodedPayload).digest("base64url");
}

function createOtpCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function normalizePhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits || digits.length < 9 || digits.length > 15) return "";
  return digits;
}

function normalizeEmail(email) {
  const normalized = String(email || "").trim().toLowerCase();
  if (!normalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) return "";
  return normalized;
}

function buildEmailOtpKey(email, purpose) {
  return `email:${purpose}:${email}`;
}

async function findUserByIdentifier(storage, identifier) {
  if (!identifier) return null;
  const email = normalizeEmail(identifier);
  if (email && storage.getUserByEmail) {
    const byEmail = await storage.getUserByEmail(email);
    if (byEmail) return byEmail;
  }
  const phone = normalizePhone(identifier);
  if (phone) {
    const byPhone = await storage.getUserByPhone?.(phone);
    if (byPhone) return byPhone;
    if (phoneAliasByNumber.has(phone)) return storage.getUserByUsername(phoneAliasByNumber.get(phone));
  }
  return storage.getUserByUsername(identifier);
}

async function buildUniqueUsername(storage, base) {
  const normalized = String(base || "kythu").trim().replace(/[^a-zA-Z0-9_]/g, "_").toLowerCase();
  let candidate = normalized || `kythu_${crypto.randomUUID().slice(0, 6)}`;
  let suffix = 1;
  while (await storage.getUserByUsername(candidate)) {
    candidate = `${normalized}_${suffix}`;
    suffix += 1;
  }
  return candidate;
}

async function deliverEmailOtp(config, { email, otpCode, purpose }) {
  const subject = purpose === "reset_password" ? "Mã OTP đặt lại mật khẩu" : "Mã OTP đăng nhập";
  const textBody = `Mã OTP của bạn là ${otpCode}. Mã có hiệu lực trong ${config.otpTtlSeconds} giây.`;
  const html = buildOtpEmailHtml({ email, otpCode, purpose });

  if (config.outlookEmail && config.outlookAppPassword) {
    return await sendEmailWithDiagnostics(
      config,
      "outlook",
      {
        from: config.emailFrom || config.outlookEmail,
        to: email,
        subject,
        text: textBody,
        html
      }
    );
  }

  if (config.smtpHost && config.smtpUser && config.smtpPass) {
    return await sendEmailWithDiagnostics(
      config,
      "smtp",
      {
        from: config.emailFrom || config.smtpUser,
        to: email,
        subject,
        text: textBody,
        html
      }
    );
  }

  console.info(`[email-otp:${purpose}] ${email} <= ${otpCode}`);
  return { provider: "dev-console", subject, sent: Boolean(config.emailOtpDevMode) };
}

function getMailer(config, mode) {
  if (mailTransporter?.mode === mode) return mailTransporter.transport;
  const transport = mode === "outlook"
    ? nodemailer.createTransport({
        host: "smtp.office365.com",
        port: 587,
        secure: false,
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
        auth: { user: config.outlookEmail, pass: config.outlookAppPassword }
      })
    : nodemailer.createTransport({
        host: config.smtpHost,
        port: config.smtpPort,
        secure: Boolean(config.smtpSecure),
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
        auth: { user: config.smtpUser, pass: config.smtpPass }
      });
  mailTransporter = { mode, transport };
  return transport;
}

async function sendEmailWithDiagnostics(config, mode, message) {
  try {
    const transporter = getMailer(config, mode);
    await transporter.sendMail(message);
    return { provider: mode, subject: message.subject, sent: true };
  } catch (error) {
    const classified = classifySmtpError(error, mode);
    console.error(`[smtp:${mode}] ${classified.code}: ${classified.logMessage}`);
    const smtpError = new Error(classified.message);
    smtpError.code = classified.code;
    smtpError.statusCode = 502;
    smtpError.details = classified;
    throw smtpError;
  }
}

function classifySmtpError(error, mode) {
  const rawCode = String(error?.code || "").toUpperCase();
  const responseCode = Number(error?.responseCode || 0);
  const rawMessage = String(error?.message || "");
  const responseText = String(error?.response || "");
  const combined = `${rawCode} ${responseCode} ${rawMessage} ${responseText}`.toLowerCase();

  if (
    rawCode === "EAUTH" ||
    responseCode === 535 ||
    combined.includes("authentication failed") ||
    combined.includes("auth unsuccessful") ||
    combined.includes("invalid login")
  ) {
    return {
      code: "SMTP_AUTH_FAILED",
      message: "Gửi OTP thất bại: Outlook từ chối đăng nhập. Hãy kiểm tra lại email gửi hoặc app password.",
      adminHint: "Khả năng cao sai app password Outlook hoặc tài khoản chưa cho phép SMTP.",
      logMessage: rawMessage || responseText || "authentication failed"
    };
  }

  if (
    rawCode === "ETIMEDOUT" ||
    rawCode === "ESOCKET" ||
    combined.includes("timed out") ||
    combined.includes("greeting never received")
  ) {
    return {
      code: "SMTP_TIMEOUT",
      message: "Gửi OTP thất bại: kết nối tới máy chủ Outlook bị timeout. Có thể mạng hoặc firewall đang chặn SMTP.",
      adminHint: "Kết nối tới Outlook SMTP quá lâu không phản hồi; hãy kiểm tra mạng, firewall hoặc cổng 587.",
      logMessage: rawMessage || responseText || "smtp timeout"
    };
  }

  if (
    rawCode === "ECONNECTION" ||
    rawCode === "ECONNREFUSED" ||
    rawCode === "EHOSTUNREACH" ||
    rawCode === "ENOTFOUND" ||
    rawCode === "EAI_AGAIN" ||
    combined.includes("getaddrinfo") ||
    combined.includes("connect econnrefused")
  ) {
    return {
      code: "SMTP_CONNECT_FAILED",
      message: `Gửi OTP thất bại: không kết nối được tới máy chủ ${mode === "outlook" ? "Outlook" : "SMTP"}.`,
      adminHint: "Không thể mở kết nối SMTP; hãy kiểm tra DNS, mạng nội bộ hoặc cấu hình host/port.",
      logMessage: rawMessage || responseText || "smtp connect failed"
    };
  }

  return {
    code: "SMTP_SEND_FAILED",
    message: "Gửi OTP thất bại do lỗi máy chủ email. Hãy xem log admin để biết thêm chi tiết.",
    adminHint: "Lỗi SMTP chưa được phân loại; kiểm tra message gốc trong server log.",
    logMessage: rawMessage || responseText || "smtp send failed"
  };
}

function buildOtpEmailHtml({ email, otpCode, purpose }) {
  const title = purpose === "reset_password" ? "Đặt lại mật khẩu" : "Đăng nhập tài khoản";
  return [
    '<div style="font-family:Segoe UI,Arial,sans-serif;background:#f8f3ed;padding:24px;color:#2b1709">',
    '<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:18px;overflow:hidden;border:1px solid #ead8c2">',
    '<div style="background:#4b180d;color:#f5d2a4;padding:20px 24px;font-size:24px;font-weight:700">Thiên Hạ Kỳ Vương</div>',
    '<div style="padding:28px 24px">',
    `<p style="margin:0 0 8px;font-size:14px;color:#8d6b4f">${title}</p>`,
    '<h1 style="margin:0 0 16px;font-size:30px;color:#2b1709">Mã OTP của bạn</h1>',
    `<p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#5b4331">Xin chào ${email}, hãy dùng mã dưới đây để tiếp tục thao tác. Mã chỉ có hiệu lực trong vài phút.</p>`,
    `<div style="font-size:36px;letter-spacing:10px;font-weight:800;color:#a14d18;background:#fff4e7;border:1px solid #f2d0a5;border-radius:14px;padding:18px 20px;text-align:center">${otpCode}</div>`,
    '<p style="margin:20px 0 0;font-size:13px;color:#8d6b4f">Nếu bạn không yêu cầu mã này, hãy bỏ qua email.</p>',
    '</div></div></div>'
  ].join("");
}

