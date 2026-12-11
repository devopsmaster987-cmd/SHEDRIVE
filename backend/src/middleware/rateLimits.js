const rateLimit = require("express-rate-limit");
const config = require("../config/env");

const skip = () => config.nodeEnv === "test";

function limiter(limit, code, message) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip,
    message: {
      success: false,
      data: null,
      error: { code, message },
    },
  });
}

const authLimiter = limiter(
  20,
  "AUTH_RATE_LIMITED",
  "Too many attempts. Please wait a few minutes and try again."
);

const loginLimiter = limiter(
  10,
  "LOGIN_RATE_LIMITED",
  "Too many login attempts. Please wait a few minutes and try again."
);

const otpLimiter = limiter(
  10,
  "OTP_RATE_LIMITED",
  "Too many verification attempts. Please wait a few minutes and try again."
);

const supportLimiter = limiter(
  60,
  "SUPPORT_RATE_LIMITED",
  "You are sending messages too quickly. Please wait a moment and try again."
);

const geoLimiter = limiter(
  120,
  "GEOCODE_RATE_LIMITED",
  "Too many address searches. Please wait a moment and try again."
);

module.exports = { authLimiter, loginLimiter, otpLimiter, supportLimiter, geoLimiter };
