const { test, describe, before } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const { setup } = require("./helpers");

describe("Authentication (JWT)", () => {
  let ctx;
  before(() => (ctx = setup()));

  test("login returns a signed JWT access token and a refresh token", async () => {
    const res = await ctx.agent
      .post("/api/v1/auth/login")
      .send({ email: "staff@freshstock.local", password: "Staff@123" })
      .expect(200);
    assert.equal(res.body.tokenType, "Bearer");
    assert.equal(res.headers["cache-control"], "no-store");
    const payload = jwt.decode(res.body.accessToken);
    assert.equal(payload.role, "staff");
    assert.equal(payload.sub, String(res.body.user.id));
    assert.ok(payload.exp > payload.iat);
    assert.ok(res.body.refreshToken.length > 20);
  });

  test("wrong password => 401 problem+json without revealing which field was wrong", async () => {
    const res = await ctx.agent
      .post("/api/v1/auth/login")
      .send({ email: "staff@freshstock.local", password: "nope" })
      .expect(401)
      .expect("Content-Type", /application\/problem\+json/);
    assert.equal(res.body.detail, "Invalid email or password");
  });

  test("protected endpoint without token => 401 + WWW-Authenticate", async () => {
    const res = await ctx.agent.get("/api/v1/products").expect(401);
    assert.match(res.headers["www-authenticate"], /^Bearer/);
  });

  test("token with tampered payload is rejected (signature check)", async () => {
    const { accessToken } = await ctx.login("viewer");
    const [h, , s] = accessToken.split(".");
    const forgedPayload = Buffer.from(JSON.stringify({ ...jwt.decode(accessToken), role: "admin" })).toString("base64url");
    await ctx.agent.get("/api/v1/users").set("Authorization", `Bearer ${h}.${forgedPayload}.${s}`).expect(401);
  });

  test("token signed with alg=none is rejected", async () => {
    const unsigned = jwt.sign({ role: "admin" }, null, { algorithm: "none", subject: "1" });
    await ctx.agent.get("/api/v1/products").set("Authorization", `Bearer ${unsigned}`).expect(401);
  });

  test("expired token => 401 token-expired", async () => {
    const config = require("../src/config");
    const expired = jwt.sign({ role: "admin" }, config.jwt.secret, {
      subject: "1", issuer: config.jwt.issuer, audience: config.jwt.audience, expiresIn: -10,
    });
    const res = await ctx.agent.get("/api/v1/products").set("Authorization", `Bearer ${expired}`).expect(401);
    assert.match(res.body.type, /token-expired/);
  });

  test("refresh rotates tokens and detects reuse of an old refresh token", async () => {
    const first = await ctx.login("staff");
    const second = await ctx.agent.post("/api/v1/auth/refresh").send({ refreshToken: first.refreshToken }).expect(200);
    assert.notEqual(second.body.refreshToken, first.refreshToken);

    // Dùng lại token cũ => bị coi là đánh cắp, thu hồi mọi phiên (kể cả token mới).
    const reuse = await ctx.agent.post("/api/v1/auth/refresh").send({ refreshToken: first.refreshToken }).expect(401);
    assert.match(reuse.body.type, /refresh-token-reused/);
    await ctx.agent.post("/api/v1/auth/refresh").send({ refreshToken: second.body.refreshToken }).expect(401);
  });

  test("logout revokes the refresh token", async () => {
    const s = await ctx.login("viewer");
    await ctx.agent.post("/api/v1/auth/logout").send({ refreshToken: s.refreshToken }).expect(204);
    await ctx.agent.post("/api/v1/auth/refresh").send({ refreshToken: s.refreshToken }).expect(401);
  });

  test("register creates a viewer, validates password strength and rejects duplicates", async () => {
    await ctx.agent
      .post("/api/v1/auth/register")
      .send({ email: "new@x.com", name: "New User", password: "weak" })
      .expect(422);
    const res = await ctx.agent
      .post("/api/v1/auth/register")
      .send({ email: "new@x.com", name: "New User", password: "Str0ngPass" })
      .expect(201);
    assert.equal(res.body.user.role, "viewer");
    await ctx.agent
      .post("/api/v1/auth/register")
      .send({ email: "NEW@x.com", name: "Dup", password: "Str0ngPass" })
      .expect(409);
  });

  test("GET /auth/me returns the current user", async () => {
    const { accessToken } = await ctx.login("admin");
    const res = await ctx.agent.get("/api/v1/auth/me").set("Authorization", `Bearer ${accessToken}`).expect(200);
    assert.equal(res.body.email, "admin@freshstock.local");
    assert.equal(res.body.password_hash, undefined);
  });
});
