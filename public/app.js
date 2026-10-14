// FreshStock front-end demo: một SPA thuần JavaScript tiêu thụ RESTful API.
// Điểm nhấn để trình bày:
//  - apiFetch(): gắn "Authorization: Bearer <JWT>", tự refresh token khi nhận 401 token-expired rồi gửi lại request.
//  - Nút bấm được hiện/ẩn dựa trên "_actions" mà server trả về (HATEOAS) thay vì hard-code theo vai trò.
//  - Sửa sản phẩm gửi kèm If-Match (ETag) => phát hiện xung đột khi 2 người sửa cùng lúc (412).
//  - HTTP Inspector ghi lại mọi request/response để minh hoạ method, status code, header.
"use strict";

const API = "/api/v1";
const ROLE_RANK = { viewer: 1, staff: 2, admin: 3 };
const QUICK = {
  admin: ["admin@freshstock.local", "Admin@123"],
  staff: ["staff@freshstock.local", "Staff@123"],
  viewer: ["viewer@freshstock.local", "Viewer@123"],
};

const state = {
  accessToken: null,
  refreshToken: sessionStorage.getItem("refreshToken"),
  user: null,
  page: 1,
  totalPages: 1,
  categories: [],
  current: null, // sản phẩm đang mở trong drawer
  currentEtag: null,
};

// ---------- Tiện ích ----------
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const money = (n) => Number(n).toLocaleString("vi-VN") + " ₫";
const decodeJwt = (t) => {
  const [h, p] = t.split(".");
  const dec = (s) => JSON.parse(decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/")))));
  return { header: dec(h), payload: dec(p) };
};

function toast(msg, isError = false) {
  const el = $("#toast");
  el.textContent = msg;
  el.className = "toast" + (isError ? " err" : "");
  el.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.hidden = true), 3500);
}

// ---------- HTTP Inspector ----------
function logHttp({ method, url, status, ms, reqHeaders, reqBody, resHeaders, resBody, note }) {
  const li = document.createElement("li");
  const cls = status >= 400 ? "err" : status >= 300 ? "redirect" : "ok";
  const showHeaders = (h) =>
    Object.entries(h)
      .map(([k, v]) => `${k}: ${k.toLowerCase() === "authorization" ? v.slice(0, 32) + "…" : v}`)
      .join("\n");
  li.innerHTML = `
    <details>
      <summary>
        <span class="method ${esc(method)}">${esc(method)}</span>
        <span class="url">${esc(url)}</span>
        <span class="status ${cls}">${status}</span>
        <span class="muted">${ms}ms</span>
      </summary>
      ${note ? `<p class="muted">${esc(note)}</p>` : ""}
      <strong>Request headers</strong><pre class="code">${esc(showHeaders(reqHeaders))}</pre>
      ${reqBody ? `<strong>Request body</strong><pre class="code">${esc(reqBody)}</pre>` : ""}
      <strong>Response headers</strong><pre class="code">${esc(showHeaders(resHeaders))}</pre>
      <strong>Response body</strong><pre class="code">${esc(resBody || "(empty)")}</pre>
    </details>`;
  $("#http-log").prepend(li);
}

// ---------- Lõi gọi API ----------
async function rawFetch(path, { method = "GET", body, headers = {}, auth = true, note } = {}) {
  const reqHeaders = { Accept: "application/json", ...headers };
  if (body !== undefined) reqHeaders["Content-Type"] = "application/json";
  if (auth && state.accessToken) reqHeaders.Authorization = `Bearer ${state.accessToken}`;
  const reqBody = body !== undefined ? JSON.stringify(body, null, 2) : undefined;

  const started = performance.now();
  const res = await fetch(path, { method, headers: reqHeaders, body: reqBody });
  const ms = Math.round(performance.now() - started);
  const text = await res.text();
  const resHeaders = Object.fromEntries(res.headers.entries());
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  logHttp({
    method, url: path, status: res.status, ms, reqHeaders, reqBody, resHeaders,
    resBody: typeof data === "string" ? data : JSON.stringify(data, null, 2), note,
  });
  return { res, data };
}

class ApiError extends Error {
  constructor(res, data) {
    super((data && (data.detail || data.title)) || `HTTP ${res.status}`);
    this.status = res.status;
    this.problem = data;
  }
}

// Gọi API; nếu access token hết hạn thì dùng refresh token lấy token mới và thử lại đúng 1 lần.
async function apiFetch(path, opts = {}) {
  let { res, data } = await rawFetch(path, opts);
  const expired = res.status === 401 && data && /token-expired|invalid-token/.test(data.type || "");
  if (expired && state.refreshToken && opts.auth !== false) {
    if (await refreshTokens("Access token hết hạn → tự động refresh")) {
      ({ res, data } = await rawFetch(path, { ...opts, note: "Gửi lại request sau khi refresh token" }));
    }
  }
  if (res.status === 401 && opts.auth !== false) {
    toast("Phiên đăng nhập đã hết, vui lòng đăng nhập lại", true);
    logout(false);
  }
  if (!res.ok && res.status !== 304) throw new ApiError(res, data);
  return { data, res };
}

async function refreshTokens(note) {
  const { res, data } = await rawFetch(`${API}/auth/refresh`, {
    method: "POST", auth: false, body: { refreshToken: state.refreshToken }, note,
  });
  if (!res.ok) return false;
  setSession(data);
  return true;
}

function setSession(tokens) {
  state.accessToken = tokens.accessToken;
  state.refreshToken = tokens.refreshToken;
  state.user = tokens.user;
  // Demo lưu refresh token ở sessionStorage cho tiện; thực tế nên dùng cookie HttpOnly + Secure + SameSite.
  sessionStorage.setItem("refreshToken", tokens.refreshToken);
  renderSession();
}

// ---------- Đăng nhập / đăng xuất ----------
async function login(email, password) {
  $("#login-error").hidden = true;
  const { res, data } = await rawFetch(`${API}/auth/login`, { method: "POST", auth: false, body: { email, password } });
  if (!res.ok) {
    $("#login-error").textContent = data?.detail || "Đăng nhập thất bại";
    $("#login-error").hidden = false;
    return;
  }
  setSession(data);
  await enterApp();
}

async function logout(callApi = true) {
  if (callApi && state.refreshToken) {
    await rawFetch(`${API}/auth/logout`, { method: "POST", auth: false, body: { refreshToken: state.refreshToken } });
  }
  Object.assign(state, { accessToken: null, refreshToken: null, user: null, current: null, page: 1 });
  // Xoá dữ liệu của phiên trước để người đăng nhập sau không thấy/thao tác trên dữ liệu cũ.
  ["#product-rows", "#movement-rows", "#category-rows", "#user-rows", "#rest-result", "#gql-result", "#jwt-test"].forEach(
    (s) => ($(s).innerHTML = "")
  );
  sessionStorage.removeItem("refreshToken");
  $("#app-view").hidden = true;
  $("#login-view").hidden = false;
  $("#drawer").hidden = true;
}

function renderSession() {
  const u = state.user;
  $("#who").innerHTML = `${esc(u.name)} <span class="badge role-${esc(u.role)}">${esc(u.role)}</span>`;
  // Ẩn phần tử yêu cầu vai trò cao hơn (chỉ là UX; server mới là nơi thực sự kiểm tra quyền).
  $$("[data-role]").forEach((el) => (el.hidden = ROLE_RANK[u.role] < ROLE_RANK[el.dataset.role]));
  renderJwt();
  renderTokenTimer();
}

function renderTokenTimer() {
  if (!state.accessToken) return;
  const left = decodeJwt(state.accessToken).payload.exp - Math.floor(Date.now() / 1000);
  $("#token-timer").textContent = left > 0 ? `token: ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "token hết hạn";
}
setInterval(renderTokenTimer, 1000);

async function enterApp() {
  $("#login-view").hidden = true;
  $("#app-view").hidden = false;
  $('.tabs [data-tab="products"]').click();
  await loadCategories();
  await loadProducts();
}

// ---------- Tabs ----------
$$(".tabs button").forEach((btn) =>
  btn.addEventListener("click", () => {
    $$(".tabs button").forEach((b) => b.classList.toggle("active", b === btn));
    $$("[data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== btn.dataset.tab));
    if (btn.dataset.tab === "categories") loadCategories();
    if (btn.dataset.tab === "users") loadUsers();
    if (btn.dataset.tab === "token") renderJwt();
  })
);

// ---------- Products ----------
function productQuery() {
  const p = new URLSearchParams({ page: state.page, limit: 8 });
  if ($("#f-q").value.trim()) p.set("q", $("#f-q").value.trim());
  if ($("#f-category").value) p.set("categoryId", $("#f-category").value);
  if ($("#f-sort").value) p.set("sort", $("#f-sort").value);
  if ($("#f-low").checked) p.set("lowStock", "true");
  if ($("#f-expiring").checked) p.set("expiringInDays", "7");
  return p;
}

async function loadProducts() {
  try {
    const { data } = await apiFetch(`${API}/products?${productQuery()}`);
    state.totalPages = data.meta.totalPages;
    $("#page-info").textContent = `Trang ${data.meta.page}/${data.meta.totalPages} · ${data.meta.total} sản phẩm`;
    $("#prev-page").disabled = !data._links.prev;
    $("#next-page").disabled = !data._links.next;
    $("#product-rows").innerHTML =
      data.data
        .map(
          (p) => `
        <tr data-id="${p.id}">
          <td><code>${esc(p.sku)}</code></td>
          <td>${esc(p.name)}</td>
          <td>${esc(p.category.name)}</td>
          <td class="num">${money(p.price)}</td>
          <td class="num">${p.quantity} ${esc(p.unit)} ${p.lowStock ? '<span class="tag low">sắp hết</span>' : ""}</td>
          <td>${esc(p.expiryDate || "—")}</td>
          <td><button class="small">Chi tiết</button></td>
        </tr>`
        )
        .join("") || `<tr><td colspan="7" class="muted">Không có sản phẩm phù hợp</td></tr>`;
  } catch (e) {
    toast(e.message, true);
  }
}

let searchTimer;
$("#f-q").addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => ((state.page = 1), loadProducts()), 350);
});
["#f-category", "#f-sort", "#f-low", "#f-expiring"].forEach((s) =>
  $(s).addEventListener("change", () => ((state.page = 1), loadProducts()))
);
$("#prev-page").addEventListener("click", () => (state.page--, loadProducts()));
$("#next-page").addEventListener("click", () => (state.page++, loadProducts()));
$("#product-rows").addEventListener("click", (e) => {
  const tr = e.target.closest("tr[data-id]");
  if (tr) openProduct(tr.dataset.id);
});

// Content negotiation: cùng URL /products nhưng Accept: text/csv => server trả representation CSV.
$("#export-csv").addEventListener("click", async () => {
  const q = productQuery();
  q.delete("page");
  q.delete("limit");
  const started = performance.now();
  const res = await fetch(`${API}/products?${q}`, {
    headers: { Accept: "text/csv", Authorization: `Bearer ${state.accessToken}` },
  });
  const text = await res.text();
  logHttp({
    method: "GET", url: `${API}/products?${q}`, status: res.status, ms: Math.round(performance.now() - started),
    reqHeaders: { Accept: "text/csv", Authorization: `Bearer ${state.accessToken}` },
    resHeaders: Object.fromEntries(res.headers.entries()), resBody: text.slice(0, 600),
  });
  if (!res.ok) return toast("Xuất CSV thất bại", true);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv" }));
  a.download = "products.csv";
  a.click();
});

// ---------- Product drawer ----------
async function openProduct(id) {
  try {
    const { data, res } = await apiFetch(`${API}/products/${id}`);
    state.current = data;
    state.currentEtag = res.headers.get("ETag");
    renderDrawer();
    $("#drawer").hidden = false;
    loadMovements();
  } catch (e) {
    toast(e.message, true);
  }
}

function renderDrawer() {
  const p = state.current;
  const can = p._actions || {};
  $("#d-title").textContent = `${p.name} (${p.sku})`;
  $("#d-meta").innerHTML = `ETag hiện tại: <code>${esc(state.currentEtag)}</code> · version ${p.version} · cập nhật ${new Date(
    p.updatedAt
  ).toLocaleString("vi-VN")}`;

  const ro = can.patch ? "" : "disabled";
  const catOptions = state.categories
    .map((c) => `<option value="${c.id}" ${c.id === p.category.id ? "selected" : ""}>${esc(c.name)}</option>`)
    .join("");
  $("#edit-form").innerHTML = `
    <label>Tên <input name="name" value="${esc(p.name)}" ${ro} /></label>
    <label>Danh mục <select name="categoryId" ${ro}>${catOptions}</select></label>
    <label>Giá (VND) <input name="price" type="number" min="0" value="${p.price}" ${ro} /></label>
    <label>Đơn vị <input name="unit" value="${esc(p.unit)}" ${ro} /></label>
    <label>Mức đặt lại <input name="reorderLevel" type="number" min="0" value="${p.reorderLevel}" ${ro} /></label>
    <label>Hạn sử dụng <input name="expiryDate" type="date" value="${esc(p.expiryDate || "")}" ${ro} /></label>
    <label class="span2">Mô tả <input name="description" value="${esc(p.description)}" ${ro} /></label>
    <p class="span2"><strong>Tồn kho:</strong> ${p.quantity} ${esc(p.unit)} <span class="muted small">(chỉ thay đổi qua nhập/xuất kho)</span></p>`;

  // Nút hành động dựng từ _actions do server trả về (HATEOAS).
  const actions = [];
  if (can.patch) actions.push(`<button class="primary" data-act="patch">Lưu (PATCH + If-Match)</button>`);
  if (can.patch) actions.push(`<button data-act="conflict" title="Mô phỏng người khác đã sửa trước">Mô phỏng xung đột 412</button>`);
  if (can.delete) actions.push(`<button class="danger" data-act="delete">Xoá (DELETE)</button>`);
  if (!actions.length) actions.push(`<span class="muted">Vai trò của bạn chỉ có quyền xem (server không trả _actions).</span>`);
  $("#d-actions").innerHTML = actions.join("");
  $("#movement-form").hidden = !can.addStockMovement;
}

function readEditForm() {
  const f = new FormData($("#edit-form"));
  return {
    name: f.get("name"),
    categoryId: Number(f.get("categoryId")),
    price: Number(f.get("price")),
    unit: f.get("unit"),
    reorderLevel: Number(f.get("reorderLevel")),
    expiryDate: f.get("expiryDate") || null,
    description: f.get("description"),
  };
}

$("#d-actions").addEventListener("click", async (e) => {
  const act = e.target.dataset.act;
  if (!act) return;
  const p = state.current;
  try {
    if (act === "patch" || act === "conflict") {
      // Với "conflict": cố ý gửi ETag của phiên bản cũ (version - 1) để thấy server từ chối bằng 412.
      const etag =
        act === "conflict" ? state.currentEtag.replace(`-v${p.version}`, `-v${Math.max(0, p.version - 1)}`) : state.currentEtag;
      const { data, res } = await apiFetch(`${API}/products/${p.id}`, {
        method: "PATCH", body: readEditForm(), headers: { "If-Match": etag },
      });
      state.current = data;
      state.currentEtag = res.headers.get("ETag");
      renderDrawer();
      toast("Đã cập nhật");
      loadProducts();
    }
    if (act === "delete") {
      if (!confirm(`Xoá sản phẩm ${p.name}?`)) return;
      await apiFetch(`${API}/products/${p.id}`, { method: "DELETE", headers: { "If-Match": state.currentEtag } });
      $("#drawer").hidden = true;
      toast("Đã xoá");
      loadProducts();
    }
  } catch (err) {
    toast(`${err.status}: ${err.message}`, true);
  }
});

async function loadMovements() {
  const { data } = await apiFetch(`${API}/products/${state.current.id}/stock-movements?limit=20`);
  $("#movement-rows").innerHTML = data.data
    .map(
      (m) => `<tr>
        <td>${new Date(m.createdAt).toLocaleString("vi-VN")}</td>
        <td><span class="tag ${m.type}">${m.type}</span></td>
        <td class="num">${m.quantity}</td>
        <td class="num">${m.balance}</td>
        <td>${esc(m.createdBy?.name || "—")}</td>
        <td>${esc(m.note)}</td>
      </tr>`
    )
    .join("");
}

$("#movement-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    await apiFetch(`${API}/products/${state.current.id}/stock-movements`, {
      method: "POST",
      // Idempotency-Key: nếu mạng chập chờn và request bị gửi lại, server không ghi trùng.
      headers: { "Idempotency-Key": crypto.randomUUID() },
      body: { type: f.get("type"), quantity: Number(f.get("quantity")), note: f.get("note") },
    });
    toast("Đã ghi nhận");
    await openProduct(state.current.id);
    loadProducts();
  } catch (err) {
    toast(`${err.status}: ${err.message}`, true);
  }
});
$("#drawer-close").addEventListener("click", () => ($("#drawer").hidden = true));
$("#drawer").addEventListener("click", (e) => {
  if (e.target.id === "drawer") $("#drawer").hidden = true;
});

// ---------- Create product ----------
$("#new-product").addEventListener("click", () => {
  $("#create-form [name=categoryId]").innerHTML = state.categories
    .map((c) => `<option value="${c.id}">${esc(c.name)}</option>`)
    .join("");
  $("#create-error").hidden = true;
  $("#create-dialog").showModal();
});
$("#create-submit").addEventListener("click", async (e) => {
  e.preventDefault();
  const form = $("#create-form");
  if (!form.reportValidity()) return;
  const f = new FormData(form);
  const body = {
    sku: f.get("sku"),
    name: f.get("name"),
    categoryId: Number(f.get("categoryId")),
    unit: f.get("unit"),
    price: Number(f.get("price")),
    quantity: Number(f.get("quantity") || 0),
    reorderLevel: Number(f.get("reorderLevel") || 0),
    expiryDate: f.get("expiryDate") || null,
    description: f.get("description"),
  };
  try {
    const { res } = await apiFetch(`${API}/products`, { method: "POST", body });
    $("#create-dialog").close();
    form.reset();
    toast(`Đã tạo — Location: ${res.headers.get("Location")}`);
    loadProducts();
  } catch (err) {
    const detail = err.problem?.errors?.map((x) => `${x.field}: ${x.message}`).join("; ");
    $("#create-error").textContent = `${err.status} ${err.message}${detail ? " — " + detail : ""}`;
    $("#create-error").hidden = false;
  }
});

// ---------- Categories ----------
async function loadCategories() {
  const { data } = await apiFetch(`${API}/categories`);
  state.categories = data.data;
  const sel = $("#f-category");
  const keep = sel.value;
  sel.innerHTML =
    `<option value="">Tất cả danh mục</option>` +
    data.data.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("");
  sel.value = keep;
  const isAdmin = state.user.role === "admin";
  $("#category-rows").innerHTML = data.data
    .map(
      (c) => `<tr>
        <td>${c.id}</td><td>${esc(c.name)}</td><td>${esc(c.description)}</td><td class="num">${c.productCount}</td>
        <td>${isAdmin ? `<button class="small danger" data-del-cat="${c.id}">Xoá</button>` : ""}</td>
      </tr>`
    )
    .join("");
}
$("#category-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    await apiFetch(`${API}/categories`, { method: "POST", body: { name: f.get("name"), description: f.get("description") } });
    e.target.reset();
    toast("Đã thêm danh mục");
    loadCategories();
  } catch (err) {
    toast(`${err.status}: ${err.message}`, true);
  }
});
$("#category-rows").addEventListener("click", async (e) => {
  const id = e.target.dataset.delCat;
  if (!id) return;
  try {
    await apiFetch(`${API}/categories/${id}`, { method: "DELETE" });
    toast("Đã xoá danh mục");
    loadCategories();
  } catch (err) {
    toast(`${err.status}: ${err.message}`, true);
  }
});

// ---------- Users (admin) ----------
async function loadUsers() {
  try {
    const { data } = await apiFetch(`${API}/users?limit=50`);
    $("#user-rows").innerHTML = data.data
      .map(
        (u) => `<tr>
          <td>${u.id}</td><td>${esc(u.email)}</td><td>${esc(u.name)}</td>
          <td><select data-user="${u.id}" ${u.id === state.user.id ? "disabled" : ""}>
            ${["admin", "staff", "viewer"].map((r) => `<option ${r === u.role ? "selected" : ""}>${r}</option>`).join("")}
          </select></td>
          <td>${u.id === state.user.id ? '<span class="muted small">(bạn)</span>' : ""}</td>
        </tr>`
      )
      .join("");
  } catch (err) {
    toast(`${err.status}: ${err.message}`, true);
  }
}
$("#user-rows").addEventListener("change", async (e) => {
  const id = e.target.dataset.user;
  if (!id) return;
  try {
    await apiFetch(`${API}/users/${id}`, { method: "PATCH", body: { role: e.target.value } });
    toast("Đã đổi vai trò (có hiệu lực từ lần đăng nhập/refresh tiếp theo của user đó)");
  } catch (err) {
    toast(`${err.status}: ${err.message}`, true);
    loadUsers();
  }
});

// ---------- REST vs GraphQL ----------
$("#run-rest").addEventListener("click", async () => {
  const t0 = performance.now();
  let requests = 1;
  const { data } = await apiFetch(`${API}/products?lowStock=true&limit=100`);
  // REST: phải gọi thêm 1 request cho mỗi sản phẩm để lấy lần nhập/xuất gần nhất (vấn đề N+1 / under-fetching).
  const result = await Promise.all(
    data.data.map(async (p) => {
      requests++;
      const { data: mv } = await apiFetch(`${API}/products/${p.id}/stock-movements?limit=1`);
      return { name: p.name, quantity: p.quantity, category: p.category.name, lastMovement: mv.data[0] };
    })
  );
  const bytes = JSON.stringify(data).length;
  $("#rest-result").textContent =
    `${requests} HTTP requests · ${Math.round(performance.now() - t0)} ms · response đầu tiên ${bytes} bytes (nhiều trường không dùng → over-fetching)\n\n` +
    JSON.stringify(result, null, 2);
});
$("#run-gql").addEventListener("click", async () => {
  const t0 = performance.now();
  try {
    const { data } = await apiFetch("/graphql", { method: "POST", body: { query: $("#gql-query").value } });
    $("#gql-result").textContent =
      `1 HTTP request · ${Math.round(performance.now() - t0)} ms · ${JSON.stringify(data).length} bytes (chỉ đúng các trường đã hỏi)\n\n` +
      JSON.stringify(data, null, 2);
  } catch (err) {
    $("#gql-result").textContent = JSON.stringify(err.problem, null, 2);
  }
});

// ---------- JWT ----------
function renderJwt() {
  if (!state.accessToken) return;
  const { header, payload } = decodeJwt(state.accessToken);
  const fmt = (s) => new Date(s * 1000).toLocaleString("vi-VN");
  $("#jwt-header").textContent = JSON.stringify(header, null, 2);
  $("#jwt-payload").textContent =
    JSON.stringify(payload, null, 2) + `\n\n// iat = ${fmt(payload.iat)}\n// exp = ${fmt(payload.exp)}`;
  $("#jwt-raw").textContent = state.accessToken;
}
$("#refresh-now").addEventListener("click", async () => {
  const ok = await refreshTokens("Refresh thủ công (token rotation)");
  $("#jwt-test").textContent = ok
    ? "Đã nhận access token + refresh token MỚI. Refresh token cũ bị thu hồi — dùng lại nó sẽ khiến server thu hồi toàn bộ phiên."
    : "Refresh thất bại";
});
// Sửa payload (đổi role thành admin) nhưng giữ nguyên chữ ký => server phát hiện ngay vì chữ ký không khớp.
$("#tamper").addEventListener("click", async () => {
  const [h, , s] = state.accessToken.split(".");
  const payload = { ...decodeJwt(state.accessToken).payload, role: "admin" };
  const forged = `${h}.${btoa(unescape(encodeURIComponent(JSON.stringify(payload)))).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_")}.${s}`;
  const { res, data } = await rawFetch(`${API}/users`, {
    auth: false, headers: { Authorization: `Bearer ${forged}` }, note: "Token giả mạo: role=admin nhưng chữ ký cũ",
  });
  $("#jwt-test").textContent = `GET /api/v1/users với token đã sửa role → admin\n=> HTTP ${res.status}\n${JSON.stringify(data, null, 2)}`;
});

// ---------- Khởi động ----------
$("#login-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  login(f.get("email"), f.get("password"));
});
$$("[data-quick]").forEach((b) => b.addEventListener("click", () => login(...QUICK[b.dataset.quick])));
$("#logout-btn").addEventListener("click", () => logout());
$("#clear-log").addEventListener("click", () => ($("#http-log").innerHTML = ""));

// Nếu còn refresh token trong phiên trình duyệt => khôi phục phiên mà không cần đăng nhập lại.
(async () => {
  if (state.refreshToken && (await refreshTokens("Khôi phục phiên khi tải lại trang"))) await enterApp();
})();
