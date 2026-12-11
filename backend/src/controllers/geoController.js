const AppError = require("../utils/AppError");
const geocodeService = require("../services/geocodeService");

async function search(req, res) {
  const query = String(req.query.q || "").trim();
  if (query.length < 2) {
    throw new AppError("Type at least two characters to search.", {
      status: 422,
      code: "GEOCODE_QUERY_TOO_SHORT",
    });
  }

  const results = await geocodeService.search(query, { limit: req.query.limit });
  res.json({ success: true, data: { results }, error: null });
}

async function reverse(req, res) {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const valid =
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180;

  if (!valid) {
    throw new AppError("Valid coordinates are required.", {
      status: 422,
      code: "GEOCODE_COORDS_INVALID",
    });
  }

  const result = await geocodeService.reverse(lat, lng);
  res.json({ success: true, data: { result }, error: null });
}

module.exports = { search, reverse };
