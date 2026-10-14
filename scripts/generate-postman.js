// Sinh lại postman/FreshStock.postman_collection.json: `npm run postman:generate`
const fs = require("fs");
const out = process.argv[2] || require("path").join(__dirname, "..", "postman", "FreshStock.postman_collection.json");

const url = (path, query) => {
  const [p, qs] = path.split("?");
  const u = { raw: `{{baseUrl}}${path}`, host: ["{{baseUrl}}"], path: p.split("/").filter(Boolean) };
  if (qs) u.query = qs.split("&").map((kv) => { const [key, value] = kv.split("="); return { key, value }; });
  return u;
};
const tests = (lines) => [{ listen: "test", script: { type: "text/javascript", exec: lines } }];
const json = (obj) => ({ mode: "raw", raw: JSON.stringify(obj, null, 2), options: { raw: { language: "json" } } });
const bearer = (tokenVar) => ({ type: "bearer", bearer: [{ key: "token", value: `{{${tokenVar}}}`, type: "string" }] });

function req(name, method, path, { body, auth = "staffToken", headers = [], test = [], description } = {}) {
  const r = {
    name,
    request: {
      method,
      header: [...(body && typeof body === "object" ? [{ key: "Content-Type", value: "application/json" }] : []), ...headers],
      url: url(path),
      ...(description ? { description } : {}),
    },
    event: tests(test),
  };
  r.request.auth = auth ? bearer(auth) : { type: "noauth" };
  if (body !== undefined) r.request.body = typeof body === "string" ? { mode: "raw", raw: body } : json(body);
  return r;
}
const status = (code) => `pm.test("Status ${code}", () => pm.response.to.have.status(${code}));`;
const problem = `pm.test("RFC 9457 problem+json", () => pm.expect(pm.response.headers.get("Content-Type")).to.include("application/problem+json"));`;

const login = (role, email, password) =>
  req(`Login as ${role}`, "POST", "/api/v1/auth/login", {
    auth: null,
    body: { email, password },
    test: [
      status(200),
      "const body = pm.response.json();",
      `pm.collectionVariables.set("${role}Token", body.accessToken);`,
      `pm.collectionVariables.set("${role}Refresh", body.refreshToken);`,
      `pm.test("JWT has 3 parts", () => pm.expect(body.accessToken.split(".").length).to.eql(3));`,
      `pm.test("role = ${role}", () => pm.expect(body.user.role).to.eql("${role}"));`,
    ],
  });

const collection = {
  info: {
    name: "FreshStock RESTful API",
    description:
      "Bộ request minh hoạ RESTful API của FreshStock. Chạy theo thứ tự từ trên xuống (Collection Runner) — các request đăng nhập sẽ tự lưu token vào biến collection.\n\nYêu cầu: server đang chạy ở {{baseUrl}} (mặc định http://localhost:4000) và dữ liệu mẫu vừa được nạp (`npm run seed`).",
    schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
  },
  variable: [
    { key: "baseUrl", value: "http://localhost:4000" },
    ...["admin", "staff", "viewer"].flatMap((r) => [{ key: `${r}Token`, value: "" }, { key: `${r}Refresh`, value: "" }]),
    { key: "productId", value: "" },
    { key: "etag", value: "" },
    { key: "categoryId", value: "" },
    { key: "idemKey", value: "" },
  ],
  item: [
    {
      name: "0. Discovery",
      item: [
        req("API root (HATEOAS links)", "GET", "/api/v1", { auth: null, test: [status(200), `pm.test("has _links", () => pm.expect(pm.response.json()._links.products).to.eql("/api/v1/products"));`] }),
        req("Health check", "GET", "/api/v1/health", { auth: null, test: [status(200)] }),
      ],
    },
    {
      name: "1. Auth (JWT)",
      item: [
        login("admin", "admin@freshstock.local", "Admin@123"),
        login("staff", "staff@freshstock.local", "Staff@123"),
        login("viewer", "viewer@freshstock.local", "Viewer@123"),
        req("Login - wrong password (401)", "POST", "/api/v1/auth/login", {
          auth: null, body: { email: "staff@freshstock.local", password: "wrong" }, test: [status(401), problem],
        }),
        req("Who am I", "GET", "/api/v1/auth/me", { auth: "viewerToken", test: [status(200), `pm.test("is viewer", () => pm.expect(pm.response.json().role).to.eql("viewer"));`] }),
        req("No token (401 + WWW-Authenticate)", "GET", "/api/v1/products", {
          auth: null, test: [status(401), `pm.test("WWW-Authenticate: Bearer", () => pm.expect(pm.response.headers.get("WWW-Authenticate")).to.include("Bearer"));`],
        }),
        req("Tampered token (401)", "GET", "/api/v1/users", {
          auth: null,
          headers: [{ key: "Authorization", value: "Bearer {{forgedToken}}" }],
          test: [status(401)],
          description: "Pre-request script sửa payload của token viewer thành role=admin nhưng giữ chữ ký cũ.",
        }),
        req("Register new viewer (201)", "POST", "/api/v1/auth/register", {
          auth: null,
          body: { email: "postman-{{$timestamp}}@example.com", name: "Postman User", password: "Postman123" },
          test: [status(201), `pm.test("self-registered users are viewers", () => pm.expect(pm.response.json().user.role).to.eql("viewer"));`],
        }),
        req("Refresh token (rotation)", "POST", "/api/v1/auth/refresh", {
          auth: null,
          body: { refreshToken: "{{viewerRefresh}}" },
          test: [
            status(200),
            `pm.collectionVariables.set("oldViewerRefresh", pm.collectionVariables.get("viewerRefresh"));`,
            `pm.collectionVariables.set("viewerToken", pm.response.json().accessToken);`,
            `pm.collectionVariables.set("viewerRefresh", pm.response.json().refreshToken);`,
          ],
        }),
        req("Reuse old refresh token (401 - theft detection)", "POST", "/api/v1/auth/refresh", {
          auth: null, body: { refreshToken: "{{oldViewerRefresh}}" },
          test: [status(401), `pm.test("reuse detected", () => pm.expect(pm.response.json().type).to.include("refresh-token-reused"));`],
        }),
      ],
    },
    {
      name: "2. Products CRUD",
      item: [
        req("List products (page 1, limit 5)", "GET", "/api/v1/products?page=1&limit=5", {
          auth: "viewerToken",
          test: [
            status(200),
            `pm.test("X-Total-Count header", () => pm.expect(pm.response.headers.has("X-Total-Count")).to.be.true);`,
            `pm.test("Link header has next", () => pm.expect(pm.response.headers.get("Link")).to.include('rel="next"'));`,
            `pm.test("5 items", () => pm.expect(pm.response.json().data.length).to.eql(5));`,
          ],
        }),
        req("Filter + sort + sparse fields", "GET", "/api/v1/products?categoryId=3&sort=-price&fields=name,price", {
          auth: "viewerToken",
          test: [status(200), `const d = pm.response.json().data; pm.test("sorted by price desc", () => pm.expect(d[0].price >= d[d.length-1].price).to.be.true);`],
        }),
        req("Low stock products", "GET", "/api/v1/products?lowStock=true", { auth: "viewerToken", test: [status(200)] }),
        req("Create product (201 + Location)", "POST", "/api/v1/products", {
          body: { sku: "BEV-{{$randomInt}}", name: "Nước dừa Bến Tre", categoryId: 4, unit: "chai", price: 15000, quantity: 50, reorderLevel: 10, expiryDate: "2027-01-31" },
          test: [
            status(201),
            `pm.test("Location header", () => pm.expect(pm.response.headers.get("Location")).to.match(/\\/api\\/v1\\/products\\/\\d+$/));`,
            `pm.collectionVariables.set("productId", pm.response.json().id);`,
            `pm.collectionVariables.set("etag", pm.response.headers.get("ETag"));`,
          ],
        }),
        req("Get product (ETag)", "GET", "/api/v1/products/{{productId}}", {
          test: [status(200), `pm.collectionVariables.set("etag", pm.response.headers.get("ETag"));`, `pm.test("has ETag", () => pm.expect(pm.response.headers.get("ETag")).to.match(/^"\\d+-v\\d+-staff"$/));`],
        }),
        req("PATCH product price (If-Match)", "PATCH", "/api/v1/products/{{productId}}", {
          headers: [{ key: "If-Match", value: "{{etag}}" }],
          body: { price: 17000 },
          test: [status(200), `pm.test("price updated", () => pm.expect(pm.response.json().price).to.eql(17000));`, `pm.collectionVariables.set("oldEtag", pm.collectionVariables.get("etag"));`, `pm.collectionVariables.set("etag", pm.response.headers.get("ETag"));`],
        }),
        req("PUT product (full replace)", "PUT", "/api/v1/products/{{productId}}", {
          headers: [{ key: "If-Match", value: "{{etag}}" }],
          body: { sku: "BEV-PUT-{{productId}}", name: "Nước dừa xiêm", description: "Thay thế toàn bộ", categoryId: 4, unit: "chai", price: 18000, reorderLevel: 12, expiryDate: null },
          test: [status(200), `pm.collectionVariables.set("etag", pm.response.headers.get("ETag"));`],
        }),
        req("PUT with missing fields (422)", "PUT", "/api/v1/products/{{productId}}", { body: { name: "Only name" }, test: [status(422), problem] }),
        req("Delete product as staff (403)", "DELETE", "/api/v1/products/{{productId}}", { test: [status(403), problem] }),
      ],
    },
    {
      name: "3. HTTP semantics",
      item: [
        req("Conditional GET (304 Not Modified)", "GET", "/api/v1/products/{{productId}}", {
          headers: [{ key: "If-None-Match", value: "{{etag}}" }], test: [status(304)],
        }),
        req("Stale If-Match (412 Precondition Failed)", "PATCH", "/api/v1/products/{{productId}}", {
          headers: [{ key: "If-Match", value: "{{oldEtag}}" }], body: { price: 1 }, test: [status(412), problem],
        }),
        req("Content negotiation: CSV", "GET", "/api/v1/products?lowStock=true", {
          auth: "viewerToken", headers: [{ key: "Accept", value: "text/csv" }],
          test: [status(200), `pm.test("text/csv", () => pm.expect(pm.response.headers.get("Content-Type")).to.include("text/csv"));`],
        }),
        req("Unsupported Accept (406)", "GET", "/api/v1/products", {
          auth: "viewerToken", headers: [{ key: "Accept", value: "application/xml" }], test: [status(406)],
        }),
        req("Wrong Content-Type (415)", "POST", "/api/v1/products", {
          headers: [{ key: "Content-Type", value: "text/plain" }], body: "hello", test: [status(415), problem],
        }),
        req("Validation error (422 with field list)", "POST", "/api/v1/products", {
          body: { sku: "!", name: "", categoryId: "abc", price: -5 },
          test: [status(422), problem, `pm.test("errors[] present", () => pm.expect(pm.response.json().errors.length).to.be.above(2));`],
        }),
        req("Invalid sort field (400)", "GET", "/api/v1/products?sort=password", { auth: "viewerToken", test: [status(400)] }),
        req("Unknown resource (404)", "GET", "/api/v1/products/999999", { auth: "viewerToken", test: [status(404), problem] }),
      ],
    },
    {
      name: "4. Stock movements (sub-resource)",
      item: [
        req("Stock IN", "POST", "/api/v1/products/{{productId}}/stock-movements", {
          body: { type: "IN", quantity: 20, note: "Nhập từ nhà cung cấp" },
          test: [status(201), `pm.test("balance = 70", () => pm.expect(pm.response.json().balance).to.eql(70));`],
        }),
        req("Stock OUT with Idempotency-Key", "POST", "/api/v1/products/{{productId}}/stock-movements", {
          headers: [{ key: "Idempotency-Key", value: "{{idemKey}}" }],
          body: { type: "OUT", quantity: 5, note: "Xuất cho cửa hàng" },
          test: [status(201), `pm.collectionVariables.set("movementId", pm.response.json().id);`],
          description: "Pre-request script tạo idemKey mới.",
        }),
        req("Retry same Idempotency-Key (replayed, no duplicate)", "POST", "/api/v1/products/{{productId}}/stock-movements", {
          headers: [{ key: "Idempotency-Key", value: "{{idemKey}}" }],
          body: { type: "OUT", quantity: 5, note: "Xuất cho cửa hàng" },
          test: [
            status(201),
            `pm.test("Idempotent-Replayed header", () => pm.expect(pm.response.headers.get("Idempotent-Replayed")).to.eql("true"));`,
            `pm.test("same movement id", () => pm.expect(pm.response.json().id).to.eql(pm.collectionVariables.get("movementId")));`,
          ],
        }),
        req("OUT more than in stock (409)", "POST", "/api/v1/products/{{productId}}/stock-movements", {
          body: { type: "OUT", quantity: 100000 }, test: [status(409), problem],
        }),
        req("Viewer cannot move stock (403)", "POST", "/api/v1/products/{{productId}}/stock-movements", {
          auth: "viewerToken", body: { type: "IN", quantity: 1 }, test: [status(403)],
        }),
        req("Movement history", "GET", "/api/v1/products/{{productId}}/stock-movements", {
          auth: "viewerToken", test: [status(200), `pm.test("3 movements", () => pm.expect(pm.response.json().meta.total).to.eql(3));`],
        }),
      ],
    },
    {
      name: "5. Categories",
      item: [
        req("List categories", "GET", "/api/v1/categories", { auth: "viewerToken", test: [status(200)] }),
        req("Create category", "POST", "/api/v1/categories", {
          body: { name: "Đông lạnh {{$randomInt}}", description: "Hàng đông lạnh" },
          test: [status(201), `pm.collectionVariables.set("categoryId", pm.response.json().id);`],
        }),
        req("Delete category in use (409)", "DELETE", "/api/v1/categories/1", { auth: "adminToken", test: [status(409), problem] }),
        req("Delete empty category (204)", "DELETE", "/api/v1/categories/{{categoryId}}", { auth: "adminToken", test: [status(204)] }),
      ],
    },
    {
      name: "6. Users (admin only)",
      item: [
        req("List users as staff (403)", "GET", "/api/v1/users", { test: [status(403)] }),
        req("List users as admin", "GET", "/api/v1/users", { auth: "adminToken", test: [status(200)] }),
        req("Admin changes own role (409)", "PATCH", "/api/v1/users/1", { auth: "adminToken", body: { role: "viewer" }, test: [status(409)] }),
        req("Delete product as admin (204)", "DELETE", "/api/v1/products/{{productId}}", { auth: "adminToken", test: [status(204)] }),
        req("Deleted product is gone (404)", "GET", "/api/v1/products/{{productId}}", { auth: "adminToken", test: [status(404)] }),
      ],
    },
    {
      name: "7. GraphQL (comparison)",
      item: [
        req("GraphQL: low-stock products with nested data in 1 request", "POST", "/graphql", {
          auth: "viewerToken",
          body: { query: "{ products(lowStock: true) { name quantity category { name } stockMovements(last: 1) { type quantity } } }" },
          test: [status(200), `pm.test("no errors", () => pm.expect(pm.response.json().errors).to.be.undefined);`],
        }),
      ],
    },
  ],
};

// Pre-request scripts
const find = (name) => collection.item.flatMap((f) => f.item).find((i) => i.name === name);
find("Tampered token (401)").event.push({
  listen: "prerequest",
  script: {
    type: "text/javascript",
    exec: [
      'const [h, p, s] = pm.collectionVariables.get("viewerToken").split(".");',
      "const b64 = (str) => btoa(str).replace(/=+$/, '').replace(/\\+/g, '-').replace(/\\//g, '_');",
      "const payload = JSON.parse(atob(p.replace(/-/g, '+').replace(/_/g, '/')));",
      'payload.role = "admin";',
      'pm.collectionVariables.set("forgedToken", `${h}.${b64(JSON.stringify(payload))}.${s}`);',
    ],
  },
});
find("Stock OUT with Idempotency-Key").event.push({
  listen: "prerequest",
  script: { type: "text/javascript", exec: ['pm.collectionVariables.set("idemKey", pm.variables.replaceIn("{{$guid}}"));'] },
});

fs.writeFileSync(out, JSON.stringify(collection, null, 2) + "\n");
console.log("written", out, collection.item.reduce((n, f) => n + f.item.length, 0), "requests");
