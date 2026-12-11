const config = require("../config/env");
const AppError = require("../utils/AppError");

// Tiny in-memory LRU-ish cache so repeated lookups (typing, re-centring the
// map) do not hammer the public Nominatim service.
const cache = new Map();

function cacheGet(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expires <= Date.now()) {
    cache.delete(key);
    return null;
  }
  // Refresh recency.
  cache.delete(key);
  cache.set(key, entry);
  return entry.value;
}

function cacheSet(key, value) {
  if (cache.size >= config.geocode.cacheMax) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { value, expires: Date.now() + config.geocode.cacheTtlMs });
}

function shorten(displayName) {
  return String(displayName || "")
    .split(",")
    .slice(0, 3)
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ");
}

function normalize(raw) {
  if (!raw) return null;
  const lat = Number(raw.lat);
  const lng = Number(raw.lon ?? raw.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const label = String(raw.display_name || raw.name || "").trim();
  if (!label) return null;

  return {
    lat,
    lng,
    label,
    shortLabel: shorten(label),
    type: raw.type || raw.category || "place",
  };
}

async function requestJson(path, params) {
  const url = new URL(`${config.geocode.baseUrl}${path}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  const cacheKey = url.toString();
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.geocode.timeoutMs);

  try {
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": config.geocode.userAgent,
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new AppError("Address search is unavailable right now.", {
        status: 502,
        code: "GEOCODE_UNAVAILABLE",
      });
    }

    const payload = await response.json();
    cacheSet(cacheKey, payload);
    return payload;
  } catch (error) {
    if (error.name === "AbortError") {
      throw new AppError("Address search timed out. Please try again.", {
        status: 504,
        code: "GEOCODE_TIMEOUT",
      });
    }
    if (error instanceof AppError) throw error;
    throw new AppError("Address search is unavailable right now.", {
      status: 502,
      code: "GEOCODE_UNAVAILABLE",
    });
  } finally {
    clearTimeout(timer);
  }
}

async function search(query, { limit = 5 } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 5, 1), 10);
  const data = await requestJson("/search", {
    format: "jsonv2",
    q: query,
    limit: safeLimit,
    addressdetails: 1,
    "accept-language": "en",
  });

  if (!Array.isArray(data)) return [];
  return data.map(normalize).filter(Boolean);
}

async function reverse(lat, lng) {
  const data = await requestJson("/reverse", {
    format: "jsonv2",
    lat,
    lon: lng,
    zoom: 17,
    addressdetails: 1,
    "accept-language": "en",
  });

  return normalize(data);
}

module.exports = { search, reverse };
