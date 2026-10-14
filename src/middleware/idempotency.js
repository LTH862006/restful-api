// Idempotency-Key cho các request POST (không idempotent theo bản chất):
// client gửi lại cùng một key (ví dụ do mất mạng, retry) sẽ nhận lại đúng response cũ
// thay vì tạo ra bản ghi trùng lặp. Ý tưởng giống API của Stripe / IETF draft "Idempotency-Key".
const crypto = require("node:crypto");
const { ApiError } = require("./errors");

function idempotency(db) {
  const find = db.prepare("SELECT * FROM idempotency_keys WHERE key = ? AND user_id = ?");
  const save = db.prepare(
    "INSERT OR IGNORE INTO idempotency_keys (key, user_id, request_sig, status, body, location) VALUES (?, ?, ?, ?, ?, ?)"
  );

  return (req, res, next) => {
    const key = req.get("Idempotency-Key");
    if (!key) return next();
    if (key.length > 100) return next(new ApiError(400, "Idempotency-Key too long", { code: "bad-idempotency-key" }));

    const sig = crypto
      .createHash("sha256")
      .update(`${req.method} ${req.originalUrl} ${JSON.stringify(req.body ?? {})}`)
      .digest("hex");
    const existing = find.get(key, req.user.id);
    if (existing) {
      if (existing.request_sig !== sig) {
        return next(
          new ApiError(422, "Idempotency-Key was already used with a different request", { code: "idempotency-key-reused" })
        );
      }
      res.set("Idempotent-Replayed", "true");
      if (existing.location) res.set("Location", existing.location);
      return res.status(existing.status).type("application/json").send(existing.body);
    }

    // Bọc res.json để lưu lại response thành công đầu tiên.
    const originalJson = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode < 400) {
        save.run(key, req.user.id, sig, res.statusCode, JSON.stringify(body), res.get("Location") || null);
      }
      return originalJson(body);
    };
    return next();
  };
}

module.exports = { idempotency };
