// Xác thực bằng JWT Bearer token (RFC 6750) và phân quyền theo vai trò (RBAC).
const jwt = require("jsonwebtoken");
const config = require("../config");
const { ApiError } = require("./errors");

// Thứ bậc vai trò: admin có mọi quyền của staff, staff có mọi quyền của viewer.
const ROLE_RANK = { viewer: 1, staff: 2, admin: 3 };

function signAccessToken(user) {
  return jwt.sign({ name: user.name, email: user.email, role: user.role }, config.jwt.secret, {
    algorithm: "HS256",
    subject: String(user.id),
    issuer: config.jwt.issuer,
    audience: config.jwt.audience,
    expiresIn: config.jwt.accessTtl,
  });
}

const unauthorized = (detail, code) =>
  new ApiError(401, detail, {
    code,
    // RFC 6750 §3: server phải trả header WWW-Authenticate khi từ chối Bearer token.
    headers: { "WWW-Authenticate": `Bearer realm="freshstock", error="invalid_token", error_description="${detail}"` },
  });

function authenticate(req, res, next) {
  const header = req.get("Authorization") || "";
  const [scheme, token] = header.split(" ");
  if (scheme !== "Bearer" || !token) {
    return next(
      new ApiError(401, "Missing Bearer token in Authorization header", {
        code: "missing-token",
        headers: { "WWW-Authenticate": 'Bearer realm="freshstock"' },
      })
    );
  }
  try {
    // Chỉ chấp nhận HS256 để tránh tấn công "alg: none" / đổi thuật toán.
    const payload = jwt.verify(token, config.jwt.secret, {
      algorithms: ["HS256"],
      issuer: config.jwt.issuer,
      audience: config.jwt.audience,
    });
    req.user = { id: Number(payload.sub), name: payload.name, email: payload.email, role: payload.role };
    return next();
  } catch (err) {
    if (err.name === "TokenExpiredError") return next(unauthorized("Access token expired", "token-expired"));
    return next(unauthorized("Access token is invalid", "invalid-token"));
  }
}

// authorize("staff") => cho phép staff và admin.
function authorize(minRole) {
  return (req, res, next) => {
    if (!req.user) return next(new ApiError(401, "Not authenticated", { code: "missing-token" }));
    if ((ROLE_RANK[req.user.role] || 0) < ROLE_RANK[minRole]) {
      return next(
        new ApiError(403, `This action requires role '${minRole}' or higher (you are '${req.user.role}')`, {
          code: "insufficient-role",
        })
      );
    }
    return next();
  };
}

module.exports = { authenticate, authorize, signAccessToken, ROLE_RANK };
