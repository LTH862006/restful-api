const { test, describe, before } = require("node:test");
const assert = require("node:assert/strict");
const { setup } = require("./helpers");

describe("Products resource (CRUD + HTTP semantics)", () => {
  let ctx, admin, staff, viewer;
  const auth = (s) => ({ Authorization: `Bearer ${s.accessToken}` });

  before(async () => {
    ctx = setup();
    admin = await ctx.login("admin");
    staff = await ctx.login("staff");
    viewer = await ctx.login("viewer");
  });

  const newProduct = (over = {}) => ({ sku: "BEV-001", name: "Nước dừa", categoryId: 1, price: 15000, quantity: 20, ...over });

  test("GET list is paginated with meta, _links, Link and X-Total-Count headers", async () => {
    const res = await ctx.agent.get("/api/v1/products?limit=5&page=2").set(auth(viewer)).expect(200);
    assert.equal(res.body.data.length, 5);
    assert.deepEqual(res.body.meta, { page: 2, limit: 5, total: 18, totalPages: 4 });
    assert.ok(res.body._links.next && res.body._links.prev);
    assert.equal(res.headers["x-total-count"], "18");
    assert.match(res.headers.link, /rel="next"/);
  });

  test("filtering, sorting and sparse fieldsets", async () => {
    const res = await ctx.agent
      .get("/api/v1/products?categoryId=3&sort=-price&fields=name,price")
      .set(auth(viewer))
      .expect(200);
    const prices = res.body.data.map((p) => p.price);
    assert.deepEqual(prices, [...prices].sort((a, b) => b - a));
    assert.deepEqual(Object.keys(res.body.data[0]).sort(), ["_links", "id", "name", "price"]);

    const low = await ctx.agent.get("/api/v1/products?lowStock=true").set(auth(viewer)).expect(200);
    assert.ok(low.body.data.every((p) => p.lowStock));
  });

  test("invalid sort field => 400 (whitelist prevents SQL injection)", async () => {
    await ctx.agent.get("/api/v1/products?sort=price;DROP TABLE products").set(auth(viewer)).expect(400);
  });

  test("content negotiation: Accept text/csv returns CSV, unsupported Accept => 406", async () => {
    const csv = await ctx.agent.get("/api/v1/products").set(auth(viewer)).set("Accept", "text/csv").expect(200);
    assert.match(csv.headers["content-type"], /text\/csv/);
    assert.match(csv.text.split("\n")[0], /^id,sku,name/);
    await ctx.agent.get("/api/v1/products").set(auth(viewer)).set("Accept", "application/xml").expect(406);
  });

  test("RBAC: viewer cannot create (403), staff can (201 + Location + ETag)", async () => {
    await ctx.agent.post("/api/v1/products").set(auth(viewer)).send(newProduct()).expect(403);
    const res = await ctx.agent.post("/api/v1/products").set(auth(staff)).send(newProduct()).expect(201);
    assert.equal(res.headers.location, `/api/v1/products/${res.body.id}`);
    assert.equal(res.headers.etag, `"${res.body.id}-v1-staff"`);
    assert.equal(res.body.quantity, 20);
    assert.ok(res.body._actions.update && !res.body._actions.delete, "staff gets update but not delete action");
  });

  test("validation errors => 422 with field list; duplicate SKU => 409; wrong content type => 415", async () => {
    const bad = await ctx.agent
      .post("/api/v1/products")
      .set(auth(staff))
      .send({ sku: "!", name: "", categoryId: "x", price: -1 })
      .expect(422);
    const fields = bad.body.errors.map((e) => e.field);
    for (const f of ["sku", "name", "categoryId", "price"]) assert.ok(fields.includes(f), `missing error for ${f}`);

    await ctx.agent.post("/api/v1/products").set(auth(staff)).send(newProduct()).expect(409);
    await ctx.agent.post("/api/v1/products").set(auth(staff)).send(newProduct({ sku: "X-99", categoryId: 999 })).expect(422);
    await ctx.agent.post("/api/v1/products").set(auth(staff)).set("Content-Type", "text/plain").send("hi").expect(415);
  });

  test("malformed JSON => 400 problem+json", async () => {
    await ctx.agent
      .post("/api/v1/products")
      .set(auth(staff))
      .set("Content-Type", "application/json")
      .send('{"sku": ')
      .expect(400)
      .expect("Content-Type", /problem\+json/);
  });

  test("conditional GET: If-None-Match with current ETag => 304", async () => {
    const first = await ctx.agent.get("/api/v1/products/1").set(auth(viewer)).expect(200);
    await ctx.agent.get("/api/v1/products/1").set(auth(viewer)).set("If-None-Match", first.headers.etag).expect(304);
    // Body chứa _actions theo vai trò => cache phải phân biệt theo Authorization, và ETag của
    // staff không được dùng để xác nhận lại bản của viewer.
    assert.match(first.headers.vary, /Authorization/);
    const staffView = await ctx.agent.get("/api/v1/products/1").set(auth(staff)).expect(200);
    assert.notEqual(staffView.headers.etag, first.headers.etag);
    await ctx.agent.get("/api/v1/products/1").set(auth(viewer)).set("If-None-Match", staffView.headers.etag).expect(200);
  });

  test("PUT requires the full representation; PATCH updates partially and bumps version/ETag", async () => {
    await ctx.agent.put("/api/v1/products/2").set(auth(staff)).send({ name: "Only name" }).expect(422);

    const patched = await ctx.agent.patch("/api/v1/products/2").set(auth(staff)).send({ price: 33000 }).expect(200);
    assert.equal(patched.body.price, 33000);
    assert.equal(patched.body.version, 2);
    assert.equal(patched.headers.etag, '"2-v2-staff"');

    const full = {
      sku: "VEG-002", name: "Cà rốt Đà Lạt", description: "", categoryId: 1, unit: "kg",
      price: 31000, reorderLevel: 25, expiryDate: null,
    };
    const put = await ctx.agent.put("/api/v1/products/2").set(auth(staff)).send(full).expect(200);
    assert.equal(put.body.name, "Cà rốt Đà Lạt");
    assert.equal(put.body.expiryDate, null);
    // PUT là idempotent: gửi lại cùng body cho cùng trạng thái dữ liệu.
    const again = await ctx.agent.put("/api/v1/products/2").set(auth(staff)).send(full).expect(200);
    assert.equal(again.body.name, put.body.name);
    assert.equal(again.body.price, put.body.price);
  });

  test("quantity cannot be changed directly via PATCH (unknown field => 422)", async () => {
    await ctx.agent.patch("/api/v1/products/3").set(auth(staff)).send({ quantity: 9999 }).expect(422);
  });

  test("optimistic concurrency: stale If-Match => 412 Precondition Failed", async () => {
    const { headers } = await ctx.agent.get("/api/v1/products/4").set(auth(staff));
    const etag = headers.etag;
    await ctx.agent.patch("/api/v1/products/4").set(auth(staff)).set("If-Match", etag).send({ price: 1 }).expect(200);
    // Người thứ hai vẫn cầm ETag cũ => bị từ chối, không ghi đè mất dữ liệu.
    const res = await ctx.agent.patch("/api/v1/products/4").set(auth(staff)).set("If-Match", etag).send({ price: 2 }).expect(412);
    assert.equal(res.headers.etag, '"4-v2-staff"');
  });

  test("DELETE: staff 403, admin 204, then 404", async () => {
    await ctx.agent.delete("/api/v1/products/5").set(auth(staff)).expect(403);
    await ctx.agent.delete("/api/v1/products/5").set(auth(admin)).expect(204);
    await ctx.agent.get("/api/v1/products/5").set(auth(admin)).expect(404);
    await ctx.agent.delete("/api/v1/products/5").set(auth(admin)).expect(404);
  });

  test("unknown route => 404 problem+json", async () => {
    await ctx.agent.get("/api/v1/nope").expect(404).expect("Content-Type", /problem\+json/);
  });
});
