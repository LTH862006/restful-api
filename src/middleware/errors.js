// Chuẩn hoá lỗi theo RFC 9457 "Problem Details for HTTP APIs"
// (Content-Type: application/problem+json) để client xử lý lỗi thống nhất.
const STATUS_TITLES = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  406: "Not Acceptable",
  409: "Conflict",
  412: "Precondition Failed",
  415: "Unsupported Media Type",
  422: "Unprocessable Content",
  428: "Precondition Required",
  429: "Too Many Requests",
  500: "Internal Server Error",
};

class ApiError extends Error {
  constructor(status, detail, { code, errors, headers } = {}) {
    super(detail);
    this.status = status;
    this.code = code;
    this.errors = errors;
    this.headers = headers;
  }
}

function sendProblem(res, req, status, detail, extra = {}) {
  res
    .status(status)
    .type("application/problem+json")
    .json({
      type: extra.code ? `https://freshstock.local/problems/${extra.code}` : "about:blank",
      title: STATUS_TITLES[status] || "Error",
      status,
      detail,
      instance: req.originalUrl,
      ...(extra.errors ? { errors: extra.errors } : {}),
    });
}

function notFound(req, res) {
  sendProblem(res, req, 404, `No route for ${req.method} ${req.path}`, { code: "route-not-found" });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (err instanceof ApiError) {
    if (err.headers) res.set(err.headers);
    return sendProblem(res, req, err.status, err.message, { code: err.code, errors: err.errors });
  }
  // Body JSON sai cú pháp (do express.json() ném ra)
  if (err.type === "entity.parse.failed") {
    return sendProblem(res, req, 400, "Request body is not valid JSON", { code: "malformed-json" });
  }
  if (err.code === "ERR_SQLITE_ERROR" && /UNIQUE constraint failed/.test(err.message)) {
    return sendProblem(res, req, 409, "Resource already exists (unique constraint)", { code: "duplicate" });
  }
  if (err.code === "ERR_SQLITE_ERROR" && /FOREIGN KEY constraint failed/.test(err.message)) {
    return sendProblem(res, req, 409, "Resource is referenced by other resources", { code: "in-use" });
  }
  console.error(err);
  return sendProblem(res, req, 500, "Unexpected server error");
}

module.exports = { ApiError, errorHandler, notFound, sendProblem };
