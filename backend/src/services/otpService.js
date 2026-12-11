const crypto = require("node:crypto");
const nodemailer = require("nodemailer");
const config = require("../config/env");
const AppError = require("../utils/AppError");

function generateOtp() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
}

function hashOtp(code) {
  return crypto
    .createHmac("sha256", config.jwt.secret)
    .update(`otp:${String(code)}`)
    .digest("hex");
}

function otpMatches(code, expectedHash) {
  const actual = Buffer.from(hashOtp(code), "hex");
  const expected = Buffer.from(String(expectedHash || ""), "hex");
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function maskEmail(email) {
  const value = String(email || "");
  const [local, domain] = value.split("@");
  if (!domain) return "****";
  const visible = local.slice(0, 2);
  return `${visible}${"*".repeat(Math.max(1, local.length - 2))}@${domain}`;
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildMessage({ name, code }) {
  const safeName = escapeHtml(name || "there");
  const minutes = config.otpExpiryMinutes;

  const text = [
    `Hi ${name || "there"},`,
    "",
    `Your SheDrive verification code is: ${code}`,
    "",
    `This code expires in ${minutes} minutes. If you did not request it, you can ignore this email.`,
    "",
    "For your safety, never share this code with anyone.",
    "",
    "— The SheDrive team",
  ].join("\n");

  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#0f0f17;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0f0f17;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#1a1a24;border-radius:16px;padding:32px;color:#f5f5fa;">
            <tr><td style="font-size:20px;font-weight:700;padding-bottom:16px;">SheDrive</td></tr>
            <tr><td style="font-size:15px;line-height:22px;color:#c9c9d6;">Hi ${safeName},</td></tr>
            <tr><td style="font-size:15px;line-height:22px;color:#c9c9d6;padding-top:8px;">Use the code below to verify your email address.</td></tr>
            <tr>
              <td align="center" style="padding:24px 0;">
                <span style="display:inline-block;letter-spacing:8px;font-size:32px;font-weight:700;color:#ffffff;background:#2a2a3a;border-radius:12px;padding:14px 22px;">${code}</span>
              </td>
            </tr>
            <tr><td style="font-size:14px;line-height:21px;color:#c9c9d6;">This code expires in ${minutes} minutes. If you did not request it, you can safely ignore this email.</td></tr>
            <tr><td style="font-size:14px;line-height:21px;color:#8f8fa3;padding-top:16px;">For your safety, never share this code with anyone.</td></tr>
            <tr><td style="font-size:13px;line-height:20px;color:#6f6f85;padding-top:24px;border-top:1px solid #2a2a3a;">— The SheDrive team</td></tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject: `Your SheDrive verification code: ${code}`, text, html };
}

let smtpTransport = null;

function getSmtpTransport() {
  if (smtpTransport) return smtpTransport;
  const { host, port, secure, user, pass } = config.email.smtp;
  smtpTransport = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: user ? { user, pass } : undefined,
    connectionTimeout: config.email.timeoutMs,
    greetingTimeout: config.email.timeoutMs,
    socketTimeout: config.email.timeoutMs,
  });
  return smtpTransport;
}

const providers = {
  mock: {
    available: true,
    async send({ email, code }) {
      console.info(`[otp:mock] code=${code} email=${maskEmail(email)}`);
    },
  },
  smtp: {
    get available() {
      return Boolean(config.email.smtp.host);
    },
    async send({ email, name, code }) {
      const { subject, text, html } = buildMessage({ name, code });
      await getSmtpTransport().sendMail({
        from: config.email.from,
        to: email,
        replyTo: config.email.replyTo || undefined,
        subject,
        text,
        html,
        headers: {
          "X-Auto-Response-Suppress": "OOF, AutoReply",
        },
      });
    },
  },
  brevo: {
    get available() {
      return Boolean(config.email.smtp.host);
    },
    async send(payload) {
      return providers.smtp.send(payload);
    },
  },
};

function getProvider() {
  const provider = providers[config.otpProvider];
  if (!provider) {
    throw new AppError("The configured OTP provider is not supported.", {
      status: 500,
      code: "OTP_PROVIDER_INVALID",
    });
  }
  return provider;
}

function assertOtpProviderReady() {
  const provider = getProvider();
  if (!provider.available) {
    throw new AppError("Email OTP delivery is not configured in this build.", {
      status: 501,
      code: "OTP_PROVIDER_UNAVAILABLE",
    });
  }
}

async function sendOtp({ email, name, code }) {
  if (!email) {
    throw new AppError("An email address is required to deliver the code.", {
      status: 422,
      code: "OTP_EMAIL_REQUIRED",
    });
  }
  const provider = getProvider();
  await provider.send({ email, name, code });
}

module.exports = {
  generateOtp,
  hashOtp,
  otpMatches,
  sendOtp,
  assertOtpProviderReady,
};
