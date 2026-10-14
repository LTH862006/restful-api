// Validate body/query bằng zod; dữ liệu sau khi parse được gán lại vào req.valid.
const { ApiError } = require("./errors");

function validate(schema, source = "body") {
  return (req, res, next) => {
    const result = schema.safeParse(req[source] ?? {});
    if (!result.success) {
      const errors = result.error.issues.map((i) => ({ field: i.path.join(".") || source, message: i.message }));
      return next(new ApiError(422, `Invalid ${source}`, { code: "validation-error", errors }));
    }
    req.valid = { ...(req.valid || {}), [source]: result.data };
    return next();
  };
}

function requireJson(req, res, next) {
  if (["POST", "PUT", "PATCH"].includes(req.method) && !req.is("application/json")) {
    return next(new ApiError(415, "Content-Type must be application/json", { code: "unsupported-media-type" }));
  }
  return next();
}

module.exports = { validate, requireJson };
