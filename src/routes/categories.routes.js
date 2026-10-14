const express = require("express");
const { z } = require("zod");
const { ApiError } = require("../middleware/errors");
const { authorize } = require("../middleware/auth");
const { validate } = require("../middleware/validate");
const { toCategory } = require("../utils/mappers");

const categorySchema = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(300).default(""),
});

module.exports = function categoryRoutes(db) {
  const router = express.Router();

  const listAll = db.prepare(`
    SELECT c.*, COUNT(p.id) AS product_count
    FROM categories c LEFT JOIN products p ON p.category_id = c.id
    GROUP BY c.id ORDER BY c.name`);
  const findById = db.prepare(`
    SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count
    FROM categories c WHERE c.id = ?`);

  function getOr404(id) {
    const row = findById.get(Number(id));
    if (!row) throw new ApiError(404, `Category ${id} not found`, { code: "category-not-found" });
    return row;
  }

  router.get("/", (req, res) => {
    const data = listAll.all().map(toCategory);
    res.json({ data, meta: { total: data.length }, _links: { self: "/api/v1/categories" } });
  });

  router.get("/:id", (req, res) => {
    res.json(toCategory(getOr404(req.params.id)));
  });

  router.post("/", authorize("staff"), validate(categorySchema), (req, res) => {
    const { name, description } = req.valid.body;
    const { lastInsertRowid } = db.prepare("INSERT INTO categories (name, description) VALUES (?, ?)").run(name, description);
    const created = toCategory(getOr404(lastInsertRowid));
    res.status(201).location(created._links.self).json(created);
  });

  // PUT = thay thế toàn bộ representation; gửi PUT nhiều lần cho cùng kết quả (idempotent).
  router.put("/:id", authorize("staff"), validate(categorySchema), (req, res) => {
    getOr404(req.params.id);
    const { name, description } = req.valid.body;
    db.prepare("UPDATE categories SET name = ?, description = ? WHERE id = ?").run(name, description, Number(req.params.id));
    res.json(toCategory(getOr404(req.params.id)));
  });

  router.delete("/:id", authorize("admin"), (req, res) => {
    const row = getOr404(req.params.id);
    if (row.product_count > 0) {
      throw new ApiError(409, `Category still has ${row.product_count} product(s); move or delete them first`, {
        code: "category-in-use",
      });
    }
    db.prepare("DELETE FROM categories WHERE id = ?").run(row.id);
    res.status(204).end();
  });

  return router;
};
