const crypto = require("node:crypto");
const config = require("../config/env");

// JazzCash transactions run on Pakistan Standard Time (UTC+5, no daylight
// saving) and use the yyyyMMddHHmmss timestamp format.
function karachiStamp(date = new Date()) {
  const shifted = new Date(date.getTime() + 5 * 60 * 60 * 1000);
  const pad = (value) => String(value).padStart(2, "0");
  return [
    shifted.getUTCFullYear(),
    pad(shifted.getUTCMonth() + 1),
    pad(shifted.getUTCDate()),
    pad(shifted.getUTCHours()),
    pad(shifted.getUTCMinutes()),
    pad(shifted.getUTCSeconds()),
  ].join("");
}

// JazzCash secure hash:
//   1. keep every non-empty field whose name starts with "pp_" (except the hash)
//   2. sort them by ASCII field name
//   3. join the values with "&"
//   4. prepend the Integrity Salt followed by "&"
//   5. HMAC-SHA256 using the salt as the key, hex encoded (uppercase)
function computeSecureHash(fields) {
  const salt = config.jazzcash.integritySalt || "";
  const values = Object.entries(fields)
    .filter(
      ([key, value]) =>
        key.startsWith("pp_") &&
        key !== "pp_SecureHash" &&
        value !== undefined &&
        value !== null &&
        String(value) !== ""
    )
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, value]) => String(value));

  const message = [salt, ...values].join("&");
  return crypto.createHmac("sha256", salt).update(message, "utf8").digest("hex").toUpperCase();
}

function newTxnRefNo() {
  return `T${karachiStamp()}${crypto.randomInt(1000, 10000)}`;
}

function isConfigured() {
  const c = config.jazzcash;
  return Boolean(c.enabled && c.merchantId && c.password && c.integritySalt && c.returnUrl);
}

function buildCheckout({ ride, payment }) {
  const now = new Date();
  const expiry = new Date(now.getTime() + config.jazzcash.expiryMinutes * 60 * 1000);

  const fields = {
    pp_Version: "1.1",
    pp_TxnType: config.jazzcash.txnType || "MWALLET",
    pp_Language: "EN",
    pp_MerchantID: config.jazzcash.merchantId,
    pp_Password: config.jazzcash.password,
    pp_TxnRefNo: payment.reference,
    pp_Amount: String(Math.round(Number(payment.amount) * 100)),
    pp_TxnCurrency: config.jazzcash.currency,
    pp_TxnDateTime: karachiStamp(now),
    pp_TxnExpiryDateTime: karachiStamp(expiry),
    pp_BillReference: String(ride._id || ride.id || payment.reference).slice(-12),
    pp_Description: "SheDrive ride fare",
    pp_ReturnURL: config.jazzcash.returnUrl,
    pp_SecureHash: "",
  };
  fields.pp_SecureHash = computeSecureHash(fields);

  return {
    action: `${config.jazzcash.baseUrl}${config.jazzcash.checkoutPath}`,
    fields,
  };
}

function verifyResponse(payload) {
  const provided = String(payload.pp_SecureHash || "").toUpperCase();
  if (provided.length !== 64) return false;
  const expected = computeSecureHash(payload);
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(provided));
}

module.exports = {
  karachiStamp,
  computeSecureHash,
  newTxnRefNo,
  isConfigured,
  buildCheckout,
  verifyResponse,
};
