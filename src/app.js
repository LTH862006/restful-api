// Khởi tạo ứng dụng Express. Tách khỏi server.js để test có thể tạo app với DB trong RAM.
const path = require("node:path");
const fs = require("node:fs");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const swaggerUi = require("swagger-ui-express");
const YAML = require("yaml");
const { createHandler } = require("graphql-http/lib/use/express");

const config = require("./config");
const { authenticate, authorize } = require("./middleware/auth");
const { errorHandler, notFound, ApiError } = require("./middleware/errors");
const { requireJson } = require("./middleware/validate");
const { schema, createRoot } = require("./graphql/schema");

function createApp(db) {
  const app = express();
  app.set("etag", false); // ETag do chúng ta tự quản lý theo version của tài nguyên
  app.set("trust proxy", "loopback");
  app.disable("x-powered-by");

  app.use(
    helmet({
      // Cho phép Swagger UI và trang demo dùng inline script/style của chính nó.
      contentSecurityPolicy: {
        directives: {
          "script-src": ["'self'", "'unsafe-inline'"],
          "img-src": ["'self'", "data:"],
          // Demo chạy bằng http://localhost nên không ép nâng cấp lên https.
          "upgrade-insecure-requests": config.env === "production" ? [] : null,
        },
      },
      strictTransportSecurity: config.env === "production",
    })
  );
  app.use(
    cors({
      origin: config.corsOrigin === "*" ? "*" : config.corsOrigin.split(","),
      exposedHeaders: ["ETag", "Location", "Link", "X-Total-Count", "Idempotent-Replayed", "RateLimit", "RateLimit-Policy"],
    })
  );
  app.use(express.json({ limit: "100kb" }));

  // Log ngắn gọn mỗi request (tắt khi test).
  if (config.env !== "test") {
    app.use((req, res, next) => {
      const start = process.hrtime.bigint();
      res.on("finish", () => {
        const ms = Number(process.hrtime.bigint() - start) / 1e6;
        console.log(`${req.method} ${req.originalUrl} -> ${res.statusCode} (${ms.toFixed(1)} ms)`);
      });
      next();
    });
  }

  // ---------- Tài liệu API ----------
  const openapi = YAML.parse(fs.readFileSync(path.join(__dirname, "docs", "openapi.yaml"), "utf8"));
  app.get("/api/openapi.json", (req, res) => res.json(openapi));
  app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(openapi, { customSiteTitle: "FreshStock API Docs" }));

  // ---------- REST API v1 ----------
  const api = express.Router();
  api.use(
    rateLimit({
      windowMs: config.rateLimit.windowMs,
      limit: config.rateLimit.max,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      handler: (req, res, next) => next(new ApiError(429, "Rate limit exceeded", { code: "rate-limited" })),
    })
  );
  api.use(requireJson);

  // Entry point: liệt kê các tài nguyên gốc (HATEOAS — client khám phá API từ một URL duy nhất).
  api.get("/", (req, res) =>
    res.json({
      name: "FreshStock RESTful API",
      version: "1.0.0",
      _links: {
        self: "/api/v1",
        login: { href: "/api/v1/auth/login", method: "POST" },
        register: { href: "/api/v1/auth/register", method: "POST" },
        me: "/api/v1/auth/me",
        products: "/api/v1/products",
        categories: "/api/v1/categories",
        users: "/api/v1/users",
        docs: "/api-docs",
        graphql: "/graphql",
      },
    })
  );
  api.get("/health", (req, res) => res.json({ status: "ok", uptime: process.uptime() }));

  api.use("/auth", require("./routes/auth.routes")(db));
  api.use("/categories", authenticate, require("./routes/categories.routes")(db));
  api.use("/products", authenticate, require("./routes/products.routes")(db));
  api.use("/users", authenticate, authorize("admin"), require("./routes/users.routes")(db));
  app.use("/api/v1", api);

  // ---------- GraphQL (để so sánh) ----------
  const root = createRoot(db);
  app.post(
    "/graphql",
    authenticate,
    createHandler({ schema, rootValue: root, context: (req) => ({ user: req.raw.user }) })
  );

  // ---------- Front-end demo (tĩnh) ----------
  app.use(express.static(path.join(__dirname, "..", "public")));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
