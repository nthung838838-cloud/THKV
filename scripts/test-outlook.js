import nodemailer from "nodemailer";
import { config } from "../server/src/config.js";

function maskEmail(email) {
  const value = String(email || "").trim();
  if (!value.includes("@")) return "(chưa cấu hình)";
  const [local, domain] = value.split("@");
  return `${local.slice(0, 1) || "*"}***@${domain}`;
}

function classify(error) {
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
      status: "auth_failed",
      message: "Outlook từ chối đăng nhập. Khả năng cao sai app password hoặc tài khoản chưa cho phép SMTP."
    };
  }

  if (
    rawCode === "ETIMEDOUT" ||
    rawCode === "ESOCKET" ||
    combined.includes("timed out") ||
    combined.includes("greeting never received")
  ) {
    return {
      status: "timeout",
      message: "Kết nối SMTP bị timeout. Có thể mạng hoặc firewall đang chặn cổng 587."
    };
  }

  if (
    rawCode === "ECONNECTION" ||
    rawCode === "ECONNREFUSED" ||
    rawCode === "EHOSTUNREACH" ||
    rawCode === "ENOTFOUND" ||
    rawCode === "EAI_AGAIN"
  ) {
    return {
      status: "connect_failed",
      message: "Không kết nối được tới máy chủ Outlook SMTP. Kiểm tra DNS, mạng hoặc firewall."
    };
  }

  return {
    status: "unknown_error",
    message: rawMessage || responseText || "Lỗi SMTP chưa xác định."
  };
}

async function verifyWithTimeout(transporter, timeoutMs = 12000) {
  return await Promise.race([
    transporter.verify(),
    new Promise((_, reject) => {
      setTimeout(() => reject(Object.assign(new Error("SMTP verify timed out"), { code: "ETIMEDOUT" })), timeoutMs);
    })
  ]);
}

async function main() {
  const summary = {
    configured: Boolean(config.outlookEmail && config.outlookAppPassword),
    devMode: Boolean(config.emailOtpDevMode),
    provider: config.outlookEmail && config.outlookAppPassword ? "outlook" : "dev-console",
    email: maskEmail(config.outlookEmail),
    result: "not_configured",
    message: "Chưa cấu hình Outlook SMTP trong .env"
  };

  if (!summary.configured) {
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  const transporter = nodemailer.createTransport({
    host: "smtp.office365.com",
    port: 587,
    secure: false,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    pool: false,
    auth: {
      user: config.outlookEmail,
      pass: config.outlookAppPassword
    }
  });

  try {
    await verifyWithTimeout(transporter, 12000);
    summary.result = "ok";
    summary.message = "Kết nối Outlook SMTP thành công. Có thể gửi OTP thật.";
  } catch (error) {
    const classified = classify(error);
    summary.result = classified.status;
    summary.message = classified.message;
    summary.errorCode = String(error?.code || "");
    summary.responseCode = Number(error?.responseCode || 0) || undefined;
  } finally {
    transporter.close();
  }

  console.log(JSON.stringify(summary, null, 2));
}

main()
  .catch((error) => {
    console.error(JSON.stringify({ result: "script_failed", message: error?.message || "Script test Outlook bị lỗi" }, null, 2));
    process.exitCode = 1;
  })
  .finally(() => {
    setTimeout(() => process.exit(process.exitCode || 0), 50);
  });
