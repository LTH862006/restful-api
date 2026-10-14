const { test, describe, before } = require("node:test");
const assert = require("node:assert/strict");
const { setup } = require("./helpers");

describe("Stock movements, categories, users, GraphQL", () => {
  let ctx, admin, staff, viewer;
  const auth = (s) => ({ Authorization: `Bearer ${s.accessToken}` });

  before(async () => {
    ctx = setup();
    admin = await ctx.login("admin");
    staff = await ctx.login("staff");
    viewer = await ctx.login("viewer");
  });

  test("IN / OUT movements update quantity atomically; overdraw => 409 and nothing changes", async () => {
    const before = (await ctx.agent.get("/api/v1/products/1").set(auth(staff))).body.quantity;
    const inRes = await ctx.agent
      .post("/api/v1/products/1/stock-movements")
      .set(auth(staff))
      .send({ type: "IN", quantity: 10, note: "Nhập thêm" })
      .expect(201);
    assert.equal(inRes.body.balance, before + 10);
    assert.match(inRes.headers.location, /\/api\/v1\/products\/1\/stock-movements\/\d+$/);

    await ctx.agent
      .post("/api/v1/products/1/stock-movements")
      .set(auth(staff))
      .send({ type: "OUT", quantity: 100000 })
      .expect(409);
    const after = (await ctx.agent.get("/api/v1/products/1").set(auth(staff))).body.quantity;
    assert.equal(after, before + 10);

    const list = await ctx.agent.get("/api/v1/products/1/stock-movements").set(auth(viewer)).expect(200);
    assert.equal(list.body.data[0].id, inRes.body.id);
    await ctx.agent.get(inRes.headers.location).set(auth(viewer)).expect(200);
  });

  test("viewer cannot record stock movements", async () => {
    await ctx.agent.post("/api/v1/products/1/stock-movements").set(auth(viewer)).send({ type: "IN", quantity: 1 }).expect(403);
  });

  test("Idempotency-Key: retrying the same POST does not create a duplicate", async () => {
    const send = () =>
      ctx.agent
        .post("/api/v1/products/2/stock-movements")
        .set(auth(staff))
        .set("Idempotency-Key", "retry-123")
        .send({ type: "OUT", quantity: 1 });
    const a = await send().expect(201);
    const b = await send().expect(201);
    assert.equal(b.headers["idempotent-replayed"], "true");
    assert.equal(a.body.id, b.body.id);

    const count = ctx.db.prepare("SELECT COUNT(*) AS n FROM stock_movements WHERE product_id = 2 AND type = 'OUT'").get().n;
    assert.equal(count, 1);

    // Cùng key nhưng body khác => 422
    await ctx.agent
      .post("/api/v1/products/2/stock-movements")
      .set(auth(staff))
      .set("Idempotency-Key", "retry-123")
      .send({ type: "OUT", quantity: 2 })
      .expect(422);
  });

  test("categories: create (staff), cannot delete while in use (409), delete empty (admin 204)", async () => {
    const created = await ctx.agent
      .post("/api/v1/categories")
      .set(auth(staff))
      .send({ name: "Đồ uống" })
      .expect(201);
    await ctx.agent.delete("/api/v1/categories/1").set(auth(admin)).expect(409);
    await ctx.agent.delete(`/api/v1/categories/${created.body.id}`).set(auth(staff)).expect(403);
    await ctx.agent.delete(`/api/v1/categories/${created.body.id}`).set(auth(admin)).expect(204);
  });

  test("users endpoints are admin-only; admin cannot demote themself", async () => {
    await ctx.agent.get("/api/v1/users").set(auth(staff)).expect(403);
    const list = await ctx.agent.get("/api/v1/users").set(auth(admin)).expect(200);
    assert.equal(list.body.meta.total, 3);
    assert.ok(list.body.data.every((u) => u.password_hash === undefined));

    await ctx.agent.patch(`/api/v1/users/${admin.user.id}`).set(auth(admin)).send({ role: "viewer" }).expect(409);
    const res = await ctx.agent.patch(`/api/v1/users/${viewer.user.id}`).set(auth(admin)).send({ role: "staff" }).expect(200);
    assert.equal(res.body.role, "staff");
  });

  test("GraphQL: single request fetches nested data; requires JWT too", async () => {
    await ctx.agent.post("/graphql").send({ query: "{ categories { name } }" }).expect(401);
    const res = await ctx.agent
      .post("/graphql")
      .set(auth(viewer))
      .send({ query: "{ product(id: 1) { name category { name } stockMovements(last: 1) { type } } me { role } }" })
      .expect(200);
    assert.equal(res.body.data.product.category.name, "Rau củ");
    assert.equal(res.body.data.product.stockMovements.length, 1);
    assert.equal(res.body.data.me.role, "viewer");
  });

  test("API root exposes hypermedia links; OpenAPI document is served", async () => {
    const root = await ctx.agent.get("/api/v1").expect(200);
    assert.equal(root.body._links.products, "/api/v1/products");
    const spec = await ctx.agent.get("/api/openapi.json").expect(200);
    assert.equal(spec.body.openapi, "3.1.0");
  });
});
