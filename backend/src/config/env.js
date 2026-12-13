// Central place for reading configuration from the environment.
// Nothing secret is ever hard-coded; .env.example documents the keys.
const path = require("node:path");
const dotenv = require("dotenv");

dotenv.config({ path: path.resolve(__dirname, "../../.env") });

function asNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

const nodeEnv = process.env.NODE_ENV || "development";

const config = {
  nodeEnv,
  port: asNumber(process.env.PORT, 5000),
  mongoUri: process.env.MONGODB_URI || "mongodb://localhost:27017/shedrive",
  corsOrigins: (process.env.CORS_ORIGINS || "http://localhost:5173,http://localhost:8080")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
  jwt: {
    secret: process.env.JWT_SECRET || "",
    expiresIn: process.env.JWT_EXPIRES_IN || "7d",
  },
  faceServiceUrl: process.env.FACE_SERVICE_URL || "http://localhost:8000",
  // Optional Redis pub/sub for Socket.IO when the API runs as multiple replicas.
  redisUrl: process.env.REDIS_URL || "",
  faceConfidenceThreshold: asNumber(process.env.FACE_CONFIDENCE_THRESHOLD, 0.85),
  // A male prediction is refused outright only when it is this confident.
  // Borderline "male" guesses (common for women wearing a scarf, shawl or
  // hijab) are sent to human review instead of locking a real woman out.
  faceMaleRejectThreshold: asNumber(process.env.FACE_MALE_REJECT_THRESHOLD, 0.95),
  faceTimeoutMs: asNumber(process.env.FACE_TIMEOUT_MS, 20000),
  // Address + map search. The backend proxies OpenStreetMap Nominatim so the
  // browser never hits a third party directly and responses can be cached.
  geocode: {
    baseUrl: (process.env.GEOCODE_BASE_URL || "https://nominatim.openstreetmap.org").replace(
      /\/+$/,
      ""
    ),
    userAgent: process.env.GEOCODE_USER_AGENT || "SheDrive/1.0 (support@shedrive.local)",
    timeoutMs: asNumber(process.env.GEOCODE_TIMEOUT_MS, 8000),
    cacheTtlMs: asNumber(process.env.GEOCODE_CACHE_TTL_MS, 5 * 60 * 1000),
    cacheMax: asNumber(process.env.GEOCODE_CACHE_MAX, 500),
  },
  otpProvider: (process.env.OTP_PROVIDER || "mock").toLowerCase(),
  otpExpiryMinutes: asNumber(process.env.OTP_EXPIRY_MINUTES, 10),
  otpMaxAttempts: asNumber(process.env.OTP_MAX_ATTEMPTS, 5),
  // Transactional email used to deliver OTP codes. Works with any SMTP relay
  // (Brevo, Resend, Gmail, Mailjet, Mailtrap, ...); see .env.example.
  email: {
    from: process.env.EMAIL_FROM || "SheDrive <no-reply@shedrive.local>",
    fromName: process.env.EMAIL_FROM_NAME || "SheDrive",
    replyTo: process.env.EMAIL_REPLY_TO || "",
    timeoutMs: asNumber(process.env.SMTP_TIMEOUT_MS, 15000),
    smtp: {
      host: process.env.SMTP_HOST || "",
      port: asNumber(process.env.SMTP_PORT, 587),
      secure:
        String(process.env.SMTP_SECURE || "").toLowerCase() === "true" ||
        asNumber(process.env.SMTP_PORT, 587) === 465,
      user: process.env.SMTP_USER || "",
      pass: process.env.SMTP_PASS || "",
    },
  },
  // Real card / mobile-wallet payments through the JazzCash hosted checkout.
  // Credentials come from the JazzCash business portal (Merchant ID, Password
  // and Integrity Salt). Amounts are charged in PKR (JazzCash only supports PKR).
  jazzcash: {
    enabled: String(process.env.JAZZCASH_ENABLED || "").toLowerCase() === "true",
    environment: (process.env.JAZZCASH_ENV || "sandbox").toLowerCase(),
    merchantId: process.env.JAZZCASH_MERCHANT_ID || "",
    password: process.env.JAZZCASH_PASSWORD || "",
    integritySalt: process.env.JAZZCASH_INTEGRITY_SALT || "",
    currency: process.env.JAZZCASH_CURRENCY || "PKR",
    txnType: process.env.JAZZCASH_TXN_TYPE || "MWALLET",
    baseUrl:
      process.env.JAZZCASH_BASE_URL ||
      ((process.env.JAZZCASH_ENV || "sandbox").toLowerCase() === "production"
        ? "https://payments.jazzcash.com.pk"
        : "https://sandbox.jazzcash.com.pk"),
    checkoutPath:
      process.env.JAZZCASH_CHECKOUT_PATH || "/ApplicationAPI/API/Payment/DoTransaction",
    // Absolute URL JazzCash posts the result back to (this backend).
    returnUrl: process.env.JAZZCASH_RETURN_URL || "",
    // Where the browser is sent after the backend verifies the result.
    frontendReturnUrl: process.env.JAZZCASH_FRONTEND_RETURN_URL || "/summary.html",
    expiryMinutes: asNumber(process.env.JAZZCASH_TXN_EXPIRY_MINUTES, 30),
  },
  // Manual mobile-wallet / bank transfer that needs no merchant account.
  // The rider sends the fare to this personal account and submits the
  // transaction ID; the driver confirms receipt. Leave the account number
  // empty to hide the option entirely.
  manualTransfer: {
    enabled: String(process.env.MANUAL_TRANSFER_ENABLED || "true").toLowerCase() === "true",
    provider: process.env.MANUAL_TRANSFER_PROVIDER || "Easypaisa",
    accountName: process.env.MANUAL_TRANSFER_ACCOUNT_NAME || "SheDrive",
    accountNumber: process.env.MANUAL_TRANSFER_ACCOUNT_NUMBER || "",
    note: process.env.MANUAL_TRANSFER_NOTE || "",
    currency: process.env.MANUAL_TRANSFER_CURRENCY || "PKR",
  },
  bcryptRounds: asNumber(process.env.BCRYPT_ROUNDS, nodeEnv === "test" ? 4 : 12),
  storageDir: process.env.STORAGE_DIR || path.resolve(__dirname, "../../storage"),
  fare: {
    base: asNumber(process.env.FARE_BASE, 40),
    perKm: asNumber(process.env.FARE_PER_KM, 14),
    roadFactor: asNumber(process.env.FARE_ROAD_FACTOR, 1.25),
    minimum: asNumber(process.env.FARE_MINIMUM, 50),
  },
  ride: {
    searchRadiusKm: asNumber(process.env.RIDE_SEARCH_RADIUS_KM, 5),
    offerTtlSeconds: asNumber(process.env.RIDE_OFFER_TTL_SECONDS, 45),
    requestTtlMinutes: asNumber(process.env.RIDE_REQUEST_TTL_MINUTES, 10),
  },
  // Optional AI support assistant. "local" uses the built-in policy engine;
  // set an OpenAI-compatible provider plus a key to enable LLM answers.
  support: {
    provider: (process.env.SUPPORT_AI_PROVIDER || "local").toLowerCase(),
    apiKey: process.env.SUPPORT_AI_API_KEY || process.env.OPENAI_API_KEY || "",
    model: process.env.SUPPORT_AI_MODEL || "gpt-4o-mini",
    baseUrl: (process.env.SUPPORT_AI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, ""),
    timeoutMs: asNumber(process.env.SUPPORT_AI_TIMEOUT_MS, 15000),
  },
};

config.isProduction = config.nodeEnv === "production";

if (!config.jwt.secret) {
  throw new Error(
    "JWT_SECRET is required. Copy backend/.env.example to backend/.env and set a long random value."
  );
}

module.exports = config;
