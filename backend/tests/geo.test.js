const request = require("supertest");
const app = require("../src/app");
const geocodeService = require("../src/services/geocodeService");

const originalFetch = global.fetch;

function mockFetch(payload) {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => payload,
  });
}

afterEach(() => {
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

describe("geocode service", () => {
  test("normalizes search results", async () => {
    mockFetch([
      {
        lat: "24.8607",
        lon: "67.0011",
        display_name: "Karachi, Sindh, Pakistan",
        type: "city",
      },
    ]);

    const results = await geocodeService.search("Karachi service-unique-1", { limit: 3 });

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      lat: 24.8607,
      lng: 67.0011,
      shortLabel: "Karachi, Sindh, Pakistan",
      type: "city",
    });
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(String(global.fetch.mock.calls[0][0])).toContain("q=Karachi+service-unique-1");
  });

  test("caches repeated lookups", async () => {
    mockFetch([{ lat: "31.5", lon: "74.3", display_name: "Lahore, Punjab, Pakistan" }]);

    await geocodeService.search("CacheCity-service-unique");
    await geocodeService.search("CacheCity-service-unique");

    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  test("normalizes reverse geocoding", async () => {
    mockFetch({
      lat: "30.1978",
      lon: "71.4697",
      display_name: "Multan Road, Lahore, Punjab, Pakistan",
      type: "road",
    });

    const result = await geocodeService.reverse(30.1978, 71.4697);

    expect(result).toMatchObject({ lat: 30.1978, lng: 71.4697, type: "road" });
    expect(result.shortLabel).toBe("Multan Road, Lahore, Punjab");
  });
});

describe("geo routes", () => {
  test("rejects a too-short query", async () => {
    const res = await request(app).get("/api/geo/search?q=a").expect(422);
    expect(res.body.error.code).toBe("GEOCODE_QUERY_TOO_SHORT");
  });

  test("returns search results", async () => {
    mockFetch([
      {
        lat: "31.5204",
        lon: "74.3587",
        display_name: "Lahore, Punjab, Pakistan",
        type: "city",
      },
    ]);

    const res = await request(app)
      .get("/api/geo/search?q=Lahore+route-unique")
      .expect(200);

    expect(res.body.data.results).toHaveLength(1);
    expect(res.body.data.results[0]).toMatchObject({ lat: 31.5204, lng: 74.3587 });
  });

  test("rejects invalid coordinates", async () => {
    const res = await request(app).get("/api/geo/reverse?lat=999&lng=0").expect(422);
    expect(res.body.error.code).toBe("GEOCODE_COORDS_INVALID");
  });

  test("returns a reverse result", async () => {
    mockFetch({
      lat: "24.8607",
      lon: "67.0011",
      display_name: "Karachi, Sindh, Pakistan",
      type: "city",
    });

    const res = await request(app)
      .get("/api/geo/reverse?lat=24.8607&lng=67.0011")
      .expect(200);

    expect(res.body.data.result).toMatchObject({ lat: 24.8607, lng: 67.0011 });
  });
});
