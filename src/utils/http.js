// Tiện ích HTTP: phân trang + HATEOAS links + ETag.

// Đọc ?page & ?limit an toàn (giới hạn limit tối đa để tránh truy vấn quá nặng).
function parsePagination(query, { defaultLimit = 10, maxLimit = 100 } = {}) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, parseInt(query.limit, 10) || defaultLimit));
  return { page, limit, offset: (page - 1) * limit };
}

function baseUrl(req) {
  return `${req.protocol}://${req.get("host")}`;
}

// Tạo URL cho trang khác, giữ nguyên các tham số lọc/sắp xếp hiện tại.
function pageUrl(req, page) {
  const url = new URL(req.originalUrl, baseUrl(req));
  url.searchParams.set("page", page);
  return url.pathname + url.search;
}

// Trả về { meta, _links } và đặt header Link (RFC 8288) + X-Total-Count.
function paginate(req, res, { page, limit, total }) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const links = { self: pageUrl(req, page), first: pageUrl(req, 1), last: pageUrl(req, totalPages) };
  if (page > 1) links.prev = pageUrl(req, Math.min(page - 1, totalPages));
  if (page < totalPages) links.next = pageUrl(req, page + 1);

  res.set("X-Total-Count", String(total));
  res.set(
    "Link",
    Object.entries(links)
      .filter(([rel]) => rel !== "self")
      .map(([rel, href]) => `<${href}>; rel="${rel}"`)
      .join(", ")
  );
  return { meta: { page, limit, total, totalPages }, _links: links };
}

// ETag mạnh dựa trên id + version của tài nguyên (version tăng mỗi lần cập nhật).
// `variant` phân biệt các representation khác nhau của cùng một phiên bản (ví dụ theo vai trò người gọi).
const etagFor = (resource, variant) => `"${resource.id}-v${resource.version}${variant ? `-${variant}` : ""}"`;

module.exports = { parsePagination, paginate, etagFor };
