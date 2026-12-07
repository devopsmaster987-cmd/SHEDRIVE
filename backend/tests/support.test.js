const request = require("supertest");
const app = require("../src/app");
const userRepository = require("../src/repositories/userRepository");
const { signAccessToken } = require("../src/services/tokenService");

jest.mock("../src/repositories/userRepository", () => ({
  findById: jest.fn(),
}));

function makeUser(overrides = {}) {
  return {
    _id: "support-user-1",
    name: "Ayesha Khan",
    role: "rider",
    verificationStatus: "approved",
    phoneVerified: true,
    isBanned: false,
    ...overrides,
  };
}

describe("support assistant", () => {
  beforeEach(() => {
    userRepository.findById.mockReset();
  });

  test("GET /api/support/topics returns starter topics", async () => {
    const res = await request(app).get("/api/support/topics").expect(200);

    expect(res.body.success).toBe(true);
    expect(typeof res.body.data.greeting).toBe("string");
    expect(res.body.data.topics.length).toBeGreaterThan(5);
    expect(res.body.data.topics[0]).toEqual(
      expect.objectContaining({ id: expect.any(String), label: expect.any(String) })
    );
  });

  test("POST /api/support/chat answers an account question locally", async () => {
    const res = await request(app)
      .post("/api/support/chat")
      .send({ message: "How do I create a new account?" })
      .expect(200);

    expect(res.body.success).toBe(true);
    expect(res.body.data.source).toBe("local");
    expect(res.body.data.topic).toBe("account-create");
    expect(res.body.data.reply.toLowerCase()).toContain("selfie");
    expect(Array.isArray(res.body.data.suggestions)).toBe(true);
  });

  test("POST /api/support/chat rejects an empty message", async () => {
    const res = await request(app).post("/api/support/chat").send({}).expect(422);

    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  test("POST /api/support/chat falls back helpfully for unknown questions", async () => {
    const res = await request(app)
      .post("/api/support/chat")
      .send({ message: "what is the weather in karachi" })
      .expect(200);

    expect(res.body.data.topic).toBe("fallback");
    expect(res.body.data.reply).toContain("human safety team");
  });

  test("signed-in users get account-aware guidance", async () => {
    userRepository.findById.mockResolvedValue(makeUser({ verificationStatus: "pending_review" }));
    const token = signAccessToken({ _id: "support-user-1", role: "rider" });

    const res = await request(app)
      .post("/api/support/chat")
      .set("Authorization", `Bearer ${token}`)
      .send({ message: "Can I book a ride while my account is under review?" })
      .expect(200);

    expect(res.body.data.reply).toContain("under human review");
  });

  test("a follow-up topic keeps the previous subject", async () => {
    const res = await request(app)
      .post("/api/support/chat")
      .send({ message: "what about fees?", topic: "cancel" })
      .expect(200);

    expect(res.body.data.topic).toBe("cancel");
  });
});
