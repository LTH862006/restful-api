// Quản trị người dùng — chỉ admin.
const express = require("express");
const { z } = require("zod");
const { ApiError } = require("../middleware/errors");
const { validate } = require("../middleware/validate");
const { parsePagination, paginate } = require("../utils/http");
const { toUser } = require("../utils/mappers");

const roleSchema = z.object({ role: z.enum(["admin", "staff", "viewer"]) });

module.exports = function userRoutes(db) {
  const router = express.Router();
  const findById = db.prepare("SELECT * FROM users WHERE id = ?");

  function getOr404(id) {
    const row = findById.get(Number(id));
    if (!row) throw new ApiError(404, `User ${id} not found`, { code: "user-not-found" });
    return row;
  }
  const withLinks = (u) => ({ ...toUser(u), _links: { self: `/api/v1/users/${u.id}` } });

  router.get("/", (req, res) => {
    const { page, limit, offset } = parsePagination(req.query);
    const total = db.prepare("SELECT COUNT(*) AS n FROM users").get().n;
    const rows = db.prepare("SELECT * FROM users ORDER BY id LIMIT ? OFFSET ?").all(limit, offset);
    res.json({ data: rows.map(withLinks), ...paginate(req, res, { page, limit, total }) });
  });

  router.get("/:id", (req, res) => res.json(withLinks(getOr404(req.params.id))));

  router.patch("/:id", validate(roleSchema), (req, res) => {
    const user = getOr404(req.params.id);
    if (user.id === req.user.id) {
      throw new ApiError(409, "You cannot change your own role", { code: "self-role-change" });
    }
    db.prepare("UPDATE users SET role = ? WHERE id = ?").run(req.valid.body.role, user.id);
    // Lưu ý: access token cũ vẫn mang role cũ đến khi hết hạn — đánh đổi của JWT stateless.
    res.json(withLinks(getOr404(user.id)));
  });

  router.delete("/:id", (req, res) => {
    const user = getOr404(req.params.id);
    if (user.id === req.user.id) throw new ApiError(409, "You cannot delete yourself", { code: "self-delete" });
    db.prepare("DELETE FROM users WHERE id = ?").run(user.id);
    res.status(204).end();
  });

  return router;
};
