const express = require("express");
const { z } = require("zod");
const { transaction } = require("../db/database");
const { ApiError } = require("../middleware/errors");
const { authorize } = require("../middleware/auth");
const { validate } = require("../middleware/validate");
const { idempotency } = require("../middleware/idempotency");
const { parsePagination, paginate, etagFor } = require("../utils/http");
const { toProduct, toMovement } = require("../utils/mappers");

// ---------- Schemas ----------
const productFields = {
  sku: z.string().trim().regex(/^[A-Za-z0-9-]{3,20}$/, "3-20 letters, digits or '-'"),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000),
  categoryId: z.number().int().positive(),
  unit: z.string().trim().min(1).max(20),
  price: z.number().nonnegative().max(1e9),
  reorderLevel: z.number().int().nonnegative(),
  expiryDate: z.iso.date().nullable(),
};
// POST: tạo mới, có thể kèm số lượng tồn ban đầu.
const createSchema = z
  .object({
    ...productFields,
    description: productFields.description.default(""),
    unit: productFields.unit.default("kg"),
    reorderLevel: productFields.reorderLevel.default(0),
    expiryDate: productFields.expiryDate.default(null),
    quantity: z.number().int().nonnegative().default(0),
  })
  .strict();
// PUT: thay thế toàn bộ => mọi trường đều bắt buộc. quantity KHÔNG sửa trực tiếp được,
// mà phải đi qua tài nguyên con stock-movements để luôn có lịch sử nhập/xuất.
const replaceSchema = z.object(productFields).strict();
// PATCH: cập nhật một phần => mọi trường đều tuỳ chọn nhưng phải có ít nhất 1 trường.
const patchSchema = z
  .object(productFields)
  .partial()
  .strict()
  .refine((o) => Object.keys(o).length > 0, "Provide at least one field to update");
const movementSchema = z
  .object({
    type: z.enum(["IN", "OUT"]),
    quantity: z.number().int().positive().max(1e6),
    note: z.string().trim().max(300).default(""),
  })
  .strict();

const SORTABLE = {
  name: "p.name",
  sku: "p.sku",
  price: "p.price",
  quantity: "p.quantity",
  expiryDate: "p.expiry_date",
  createdAt: "p.created_at",
  updatedAt: "p.updated_at",
};
const SELECT_PRODUCT = `SELECT p.*, c.name AS category_name FROM products p JOIN categories c ON c.id = p.category_id`;

// ---------- Helpers ----------
// ?sort=-price,name  =>  ORDER BY p.price DESC, p.name ASC  (chỉ cho phép cột trong whitelist để chống SQL injection)
function buildOrderBy(sortParam) {
  if (!sortParam) return "p.id ASC";
  const parts = String(sortParam)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return parts
    .map((part) => {
      const desc = part.startsWith("-");
      const key = desc ? part.slice(1) : part;
      if (!SORTABLE[key]) {
        throw new ApiError(400, `Cannot sort by '${key}'. Allowed: ${Object.keys(SORTABLE).join(", ")}`, {
          code: "invalid-sort",
        });
      }
      return `${SORTABLE[key]} ${desc ? "DESC" : "ASC"}`;
    })
    .join(", ");
}

// ?q=&categoryId=&minPrice=&maxPrice=&lowStock=true&expiringInDays=7
function buildFilters(query) {
  const where = [];
  const params = [];
  if (query.q) {
    where.push("(p.name LIKE ? OR p.sku LIKE ? OR p.description LIKE ?)");
    const like = `%${query.q}%`;
    params.push(like, like, like);
  }
  const num = (name) => {
    if (query[name] === undefined) return undefined;
    const n = Number(query[name]);
    if (!Number.isFinite(n)) throw new ApiError(400, `Query parameter '${name}' must be a number`, { code: "invalid-query" });
    return n;
  };
  const categoryId = num("categoryId");
  if (categoryId !== undefined) {
    where.push("p.category_id = ?");
    params.push(categoryId);
  }
  const minPrice = num("minPrice");
  if (minPrice !== undefined) {
    where.push("p.price >= ?");
    params.push(minPrice);
  }
  const maxPrice = num("maxPrice");
  if (maxPrice !== undefined) {
    where.push("p.price <= ?");
    params.push(maxPrice);
  }
  if (query.lowStock === "true") where.push("p.quantity <= p.reorder_level");
  const expiring = num("expiringInDays");
  if (expiring !== undefined) {
    where.push("p.expiry_date IS NOT NULL AND p.expiry_date <= date('now', ?)");
    params.push(`+${Math.max(0, Math.floor(expiring))} days`);
  }
  return { sql: where.length ? `WHERE ${where.join(" AND ")}` : "", params };
}

// Sparse fieldsets: ?fields=id,name,price  => chỉ trả về các trường đó (giảm over-fetching).
function pickFields(obj, fields) {
  if (!fields) return obj;
  const wanted = new Set(String(fields).split(",").map((f) => f.trim()));
  wanted.add("id");
  return Object.fromEntries(Object.entries(obj).filter(([k]) => wanted.has(k) || k === "_links"));
}

const csvEscape = (v) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
function toCsv(products) {
  const cols = ["id", "sku", "name", "category", "unit", "price", "quantity", "reorderLevel", "expiryDate"];
  const lines = products.map((p) =>
    cols.map((c) => csvEscape(c === "category" ? p.category.name : p[c])).join(",")
  );
  return [cols.join(","), ...lines].join("\n") + "\n";
}

// Optimistic concurrency control: nếu client gửi If-Match mà ETag hiện tại đã khác
// (có người khác sửa trước) => 412 Precondition Failed, tránh "lost update".
function checkIfMatch(req, product) {
  const ifMatch = req.get("If-Match");
  if (!ifMatch || ifMatch === "*") return;
  const current = etagFor(product, req.user.role);
  const candidates = ifMatch.split(",").map((s) => s.trim().replace(/^W\//, ""));
  if (!candidates.includes(current)) {
    throw new ApiError(412, `Resource has been modified (current ETag ${current}). Re-fetch and retry.`, {
      code: "etag-mismatch",
      headers: { ETag: current },
    });
  }
}

// ---------- Router ----------
module.exports = function productRoutes(db) {
  const router = express.Router();
  const findById = db.prepare(`${SELECT_PRODUCT} WHERE p.id = ?`);
  const categoryExists = db.prepare("SELECT 1 FROM categories WHERE id = ?");

  function getOr404(id) {
    const row = findById.get(Number(id));
    if (!row) throw new ApiError(404, `Product ${id} not found`, { code: "product-not-found" });
    return row;
  }
  function assertCategory(categoryId) {
    if (categoryId !== undefined && !categoryExists.get(categoryId)) {
      throw new ApiError(422, `Category ${categoryId} does not exist`, {
        code: "validation-error",
        errors: [{ field: "categoryId", message: "unknown category" }],
      });
    }
  }
  // Thêm các link "hành động" mà user hiện tại được phép làm (HATEOAS: client không cần hard-code quyền).
  function withActions(product, req) {
    const role = req.user.role;
    const actions = {};
    if (role !== "viewer") {
      actions.update = { href: product._links.self, method: "PUT" };
      actions.patch = { href: product._links.self, method: "PATCH" };
      actions.addStockMovement = { href: product._links.stockMovements, method: "POST" };
    }
    if (role === "admin") actions.delete = { href: product._links.self, method: "DELETE" };
    return { ...product, _actions: actions };
  }
  // Representation phụ thuộc vào người gọi (_actions khác nhau theo vai trò), nên ETag phải gắn với vai trò
  // và có "Vary: Authorization". Nếu không, sau khi đổi tài khoản trình duyệt có thể gửi If-None-Match của staff,
  // nhận 304 và hiển thị lại bản cache của staff (kèm nút sửa/xoá) cho viewer.
  function cacheHeaders(req, res, row) {
    res.set("ETag", etagFor(row, req.user.role)).set("Cache-Control", "private, no-cache").vary("Authorization");
  }
  function sendProduct(req, res, row, status = 200) {
    res.status(status);
    cacheHeaders(req, res, row);
    res.json(withActions(toProduct(row), req));
  }

  // GET /products — liệt kê có lọc, sắp xếp, phân trang, chọn trường, và content negotiation (JSON | CSV)
  router.get("/", (req, res) => {
    const format = req.accepts(["application/json", "text/csv"]);
    if (!format) {
      throw new ApiError(406, "Supported representations: application/json, text/csv", { code: "not-acceptable" });
    }
    const { sql: whereSql, params } = buildFilters(req.query);
    const orderBy = buildOrderBy(req.query.sort);
    res.vary("Accept");

    if (format === "text/csv") {
      const rows = db.prepare(`${SELECT_PRODUCT} ${whereSql} ORDER BY ${orderBy}`).all(...params);
      res.type("text/csv").attachment("products.csv");
      return res.send(toCsv(rows.map(toProduct)));
    }

    const { page, limit, offset } = parsePagination(req.query);
    const total = db.prepare(`SELECT COUNT(*) AS n FROM products p ${whereSql}`).get(...params).n;
    const rows = db
      .prepare(`${SELECT_PRODUCT} ${whereSql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`)
      .all(...params, limit, offset);
    const data = rows.map((r) => pickFields(toProduct(r), req.query.fields));
    return res.json({ data, ...paginate(req, res, { page, limit, total }) });
  });

  // GET /products/:id — hỗ trợ conditional GET: If-None-Match khớp ETag => 304 Not Modified (không gửi lại body)
  router.get("/:id", (req, res) => {
    const row = getOr404(req.params.id);
    const etag = etagFor(row, req.user.role);
    const inm = req.get("If-None-Match");
    if (inm && inm.split(",").map((s) => s.trim().replace(/^W\//, "")).includes(etag)) {
      cacheHeaders(req, res, row);
      return res.status(304).end();
    }
    return sendProduct(req, res, row);
  });

  router.post("/", authorize("staff"), idempotency(db), validate(createSchema), (req, res) => {
    const b = req.valid.body;
    assertCategory(b.categoryId);
    const id = transaction(db, () => {
      const { lastInsertRowid } = db
        .prepare(
          `INSERT INTO products (sku, name, description, category_id, unit, price, quantity, reorder_level, expiry_date, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(b.sku, b.name, b.description, b.categoryId, b.unit, b.price, b.quantity, b.reorderLevel, b.expiryDate, req.user.id);
      if (b.quantity > 0) {
        db.prepare(
          "INSERT INTO stock_movements (product_id, type, quantity, note, balance, created_by) VALUES (?, 'IN', ?, 'Initial stock', ?, ?)"
        ).run(lastInsertRowid, b.quantity, b.quantity, req.user.id);
      }
      return lastInsertRowid;
    });
    const row = getOr404(id);
    res.location(`/api/v1/products/${id}`);
    sendProduct(req, res, row, 201);
  });

  function update(req, res) {
    const current = getOr404(req.params.id);
    checkIfMatch(req, current);
    const b = req.valid.body;
    assertCategory(b.categoryId);
    const merged = {
      sku: b.sku ?? current.sku,
      name: b.name ?? current.name,
      description: b.description ?? current.description,
      category_id: b.categoryId ?? current.category_id,
      unit: b.unit ?? current.unit,
      price: b.price ?? current.price,
      reorder_level: b.reorderLevel ?? current.reorder_level,
      expiry_date: b.expiryDate !== undefined ? b.expiryDate : current.expiry_date,
    };
    // "AND version = ?" đảm bảo không ghi đè nếu có request khác vừa cập nhật xen giữa.
    const { changes } = db
      .prepare(
        `UPDATE products SET sku = ?, name = ?, description = ?, category_id = ?, unit = ?, price = ?, reorder_level = ?,
           expiry_date = ?, version = version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ? AND version = ?`
      )
      .run(
        merged.sku, merged.name, merged.description, merged.category_id, merged.unit, merged.price,
        merged.reorder_level, merged.expiry_date, current.id, current.version
      );
    if (changes === 0) throw new ApiError(412, "Resource was modified concurrently, re-fetch and retry", { code: "etag-mismatch" });
    sendProduct(req, res, getOr404(current.id));
  }

  router.put("/:id", authorize("staff"), validate(replaceSchema), update);
  router.patch("/:id", authorize("staff"), validate(patchSchema), update);

  router.delete("/:id", authorize("admin"), (req, res) => {
    const row = getOr404(req.params.id);
    checkIfMatch(req, row);
    db.prepare("DELETE FROM products WHERE id = ?").run(row.id);
    res.status(204).end();
  });

  // ---------- Tài nguyên con: /products/:id/stock-movements ----------
  const SELECT_MOVEMENT = `SELECT m.*, u.name AS created_by_name FROM stock_movements m LEFT JOIN users u ON u.id = m.created_by`;

  router.get("/:id/stock-movements", (req, res) => {
    const product = getOr404(req.params.id);
    const { page, limit, offset } = parsePagination(req.query);
    const total = db.prepare("SELECT COUNT(*) AS n FROM stock_movements WHERE product_id = ?").get(product.id).n;
    const rows = db
      .prepare(`${SELECT_MOVEMENT} WHERE m.product_id = ? ORDER BY m.id DESC LIMIT ? OFFSET ?`)
      .all(product.id, limit, offset);
    res.json({ data: rows.map(toMovement), ...paginate(req, res, { page, limit, total }) });
  });

  router.get("/:id/stock-movements/:movementId", (req, res) => {
    const row = db
      .prepare(`${SELECT_MOVEMENT} WHERE m.product_id = ? AND m.id = ?`)
      .get(Number(req.params.id), Number(req.params.movementId));
    if (!row) throw new ApiError(404, "Stock movement not found", { code: "movement-not-found" });
    res.json(toMovement(row));
  });

  // Nhập/xuất kho: cập nhật tồn kho và ghi lịch sử trong CÙNG một transaction.
  router.post("/:id/stock-movements", authorize("staff"), idempotency(db), validate(movementSchema), (req, res) => {
    const { type, quantity, note } = req.valid.body;
    const movementId = transaction(db, () => {
      const product = getOr404(req.params.id);
      const balance = type === "IN" ? product.quantity + quantity : product.quantity - quantity;
      if (balance < 0) {
        throw new ApiError(409, `Insufficient stock: requested ${quantity}, available ${product.quantity}`, {
          code: "insufficient-stock",
        });
      }
      db.prepare(
        `UPDATE products SET quantity = ?, version = version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`
      ).run(balance, product.id);
      return db
        .prepare("INSERT INTO stock_movements (product_id, type, quantity, note, balance, created_by) VALUES (?, ?, ?, ?, ?, ?)")
        .run(product.id, type, quantity, note, balance, req.user.id).lastInsertRowid;
    });
    const row = db.prepare(`${SELECT_MOVEMENT} WHERE m.id = ?`).get(movementId);
    const movement = toMovement(row);
    res.status(201).location(movement._links.self).json(movement);
  });

  return router;
};
