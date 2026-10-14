require("dotenv").config({ quiet: true });

const env = process.env.NODE_ENV || "development";

const config = {
  env,
  port: Number(process.env.PORT) || 4000,
  dbFile: process.env.DB_FILE || (env === "test" ? ":memory:" : "./data/freshstock.db"),
  jwt: {
    secret: process.env.JWT_SECRET || "dev-only-secret-change-me-please-0123456789",
    issuer: process.env.JWT_ISSUER || "freshstock-api",
    audience: process.env.JWT_AUDIENCE || "freshstock-clients",
    accessTtl: process.env.ACCESS_TOKEN_TTL || "15m",
  },
  refreshTokenTtlDays: Number(process.env.REFRESH_TOKEN_TTL_DAYS) || 7,
  corsOrigin: process.env.CORS_ORIGIN || "*",
  // Giới hạn tần suất gọi API; nới lỏng khi chạy test để test không bị 429.
  rateLimit: {
    windowMs: 60 * 1000,
    max: env === "test" ? 10000 : 300,
    loginWindowMs: 15 * 60 * 1000,
    loginMax: env === "test" ? 10000 : 10,
  },
};

if (env === "production" && !process.env.JWT_SECRET) {
  throw new Error("JWT_SECRET must be set in production");
}

module.exports = config;
