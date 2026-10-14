const crypto = require("node:crypto");
const express = require("express");
const bcrypt = require("bcryptjs");
const rateLimit = require("express-rate-limit");
const { z } = require("zod");
const config = require("../config");
const { ApiError } = require("../middleware/errors");
const { authenticate, signAccessToken } = require("../middleware/auth");
const { validate } = require("../middleware/validate");
const { toUser } = require("../utils/mappers");

const credentialsSchema = z.object({
  email: z.email().max(120),
  password: z.string().min(1).max(100),
});
const registerSchema = z.object({
  email: z.email().max(120),
  name: z.string().trim().min(2).max(80),
  // Mật khẩu tối thiểu 8 ký tự, có chữ hoa, chữ thường và chữ số.
  password: z
    .string()
    .min(8)
    .max(100)
    .regex(/[a-z]/, "must contain a lowercase letter")
    .regex(/[A-Z]/, "must contain an uppercase letter")
    .regex(/[0-9]/, "must contain a digit"),
});
const refreshSchema = z.object({ refreshToken: z.string().min(10) });

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

module.exports = function authRoutes(db) {
  const router = express.Router();

  const insertRefresh = db.prepare("INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)");
  const findRefresh = db.prepare("SELECT * FROM refresh_tokens WHERE token_hash = ?");
  const revokeRefresh = db.prepare(
    "UPDATE refresh_tokens SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND revoked_at IS NULL"
  );
  const revokeAllForUser = db.prepare(
    "UPDATE refresh_tokens SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE user_id = ? AND revoked_at IS NULL"
  );
  const findUserByEmail = db.prepare("SELECT * FROM users WHERE email = ?");
  const findUserById = db.prepare("SELECT * FROM users WHERE id = ?");

  // Refresh token là chuỗi ngẫu nhiên "opaque"; DB chỉ lưu hash SHA-256 của nó.
  function issueTokens(user) {
    const refreshToken = crypto.randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + config.refreshTokenTtlDays * 86400 * 1000).toISOString();
    insertRefresh.run(user.id, hashToken(refreshToken), expiresAt);
    const accessToken = signAccessToken(user);
    const { exp, iat } = JSON.parse(Buffer.from(accessToken.split(".")[1], "base64url").toString());
    return { tokenType: "Bearer", accessToken, expiresIn: exp - iat, refreshToken, user: toUser(user) };
  }

  // Token response không được cache (RFC 6749 §5.1).
  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  const loginLimiter = rateLimit({
    windowMs: config.rateLimit.loginWindowMs,
    limit: config.rateLimit.loginMax,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (req, res, next) =>
      next(new ApiError(429, "Too many login attempts, please try again later", { code: "rate-limited" })),
  });

  router.post("/register", validate(registerSchema), (req, res) => {
    const { email, name, password } = req.valid.body;
    if (findUserByEmail.get(email)) {
      throw new ApiError(409, "Email is already registered", { code: "email-taken" });
    }
    // Người tự đăng ký luôn là 'viewer'; chỉ admin mới nâng quyền được.
    const { lastInsertRowid } = db
      .prepare("INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, 'viewer')")
      .run(email, name, bcrypt.hashSync(password, 10));
    const user = findUserById.get(lastInsertRowid);
    res.status(201).location("/api/v1/auth/me").json(issueTokens(user));
  });

  router.post("/login", loginLimiter, validate(credentialsSchema), (req, res) => {
    const { email, password } = req.valid.body;
    const user = findUserByEmail.get(email);
    // Cùng một thông báo cho "sai email" và "sai mật khẩu" để không lộ email nào tồn tại.
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      throw new ApiError(401, "Invalid email or password", { code: "invalid-credentials" });
    }
    res.json(issueTokens(user));
  });

  // Refresh token rotation: mỗi lần refresh, token cũ bị thu hồi và cấp token mới.
  // Nếu một token ĐÃ thu hồi bị dùng lại => có dấu hiệu bị đánh cắp => thu hồi toàn bộ phiên của user.
  router.post("/refresh", validate(refreshSchema), (req, res) => {
    const row = findRefresh.get(hashToken(req.valid.body.refreshToken));
    if (!row) throw new ApiError(401, "Unknown refresh token", { code: "invalid-refresh-token" });
    if (row.revoked_at) {
      revokeAllForUser.run(row.user_id);
      throw new ApiError(401, "Refresh token reuse detected; all sessions revoked", { code: "refresh-token-reused" });
    }
    if (new Date(row.expires_at) < new Date()) {
      throw new ApiError(401, "Refresh token expired", { code: "refresh-token-expired" });
    }
    revokeRefresh.run(row.id);
    const user = findUserById.get(row.user_id);
    if (!user) throw new ApiError(401, "User no longer exists", { code: "invalid-refresh-token" });
    res.json(issueTokens(user));
  });

  router.post("/logout", validate(refreshSchema), (req, res) => {
    const row = findRefresh.get(hashToken(req.valid.body.refreshToken));
    if (row) revokeRefresh.run(row.id);
    res.status(204).end();
  });

  router.get("/me", authenticate, (req, res) => {
    const user = findUserById.get(req.user.id);
    if (!user) throw new ApiError(404, "User not found", { code: "user-not-found" });
    res.json({ ...toUser(user), _links: { self: "/api/v1/auth/me" } });
  });

  return router;
};
