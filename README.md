# FreshStock — RESTful Web Service Demo

**[Mở bản demo](https://freshstock-lth862006.onrender.com/)** · [Thử API trên Swagger UI](https://freshstock-lth862006.onrender.com/api-docs/)

Chọn **viewer** để xem kho hoặc **staff** để thử nhập xuất. Bản demo dùng chung dữ liệu mẫu cho mọi người và khôi phục dữ liệu ban đầu mỗi khi máy chủ khởi động lại. Sau một thời gian không hoạt động, trang có thể mất khoảng một phút để mở.

Demo cho tiểu luận giữa kỳ, đề tài **RESTful Web Services**: một API quản lý kho thực phẩm (sản phẩm, danh mục, nhập/xuất kho, người dùng) được bảo mật bằng **JWT**, kèm front-end web, tài liệu **OpenAPI/Swagger**, bộ **Postman collection**, **test tự động** và một endpoint **GraphQL** để so sánh với REST.

## Tổng quan giao diện

![Bảng tồn kho với bộ lọc, cảnh báo sắp hết hàng và HTTP Inspector](docs/screenshots/inventory.png)

Chọn một sản phẩm để xem lịch sử nhập xuất. Khung **HTTP Inspector** bên phải ghi lại các yêu cầu API và mã trạng thái tương ứng.

<details>
<summary>Xem chi tiết nhập xuất kho, so sánh REST với GraphQL và tài liệu Swagger</summary>

### Nhập và xuất kho

Nhân viên có thể ghi nhận số lượng nhập hoặc xuất và đối chiếu số tồn sau mỗi giao dịch.

![Chi tiết cải thìa Đà Lạt, biểu mẫu nhập xuất và lịch sử tồn kho](docs/screenshots/stock.png)

### REST và GraphQL

Trong lần chạy mẫu này, để lấy các sản phẩm sắp hết cùng danh mục và giao dịch gần nhất, giao diện gửi 6 yêu cầu REST hoặc 1 truy vấn GraphQL.

![Kết quả REST và GraphQL đặt cạnh nhau cùng danh sách yêu cầu HTTP](docs/screenshots/comparison.png)

### Swagger UI

Mở `/api-docs` để xem các endpoint và thử gọi API với tài khoản mẫu.

![Tài liệu OpenAPI và thao tác đăng nhập trên Swagger UI](docs/screenshots/swagger.png)

</details>

## Giới thiệu

### Trang web làm gì?

FreshStock là phần mềm quản lý kho cho một cửa hàng hoặc kho thực phẩm nhỏ (rau củ, trái cây, thịt cá, đồ khô, sữa...). Người dùng có thể:

- Xem danh sách sản phẩm, tìm kiếm, lọc **hàng sắp hết** hoặc **sắp hết hạn**
- **Nhập kho / xuất kho**, mỗi lần đều được lưu lịch sử
- Thêm, sửa, xoá sản phẩm và danh mục
- Xuất danh sách ra file CSV (mở được bằng Excel)

### Ai dùng?

Có 3 vai trò với quyền khác nhau:

| Vai trò | Được làm gì |
|---|---|
| 👑 Admin | Toàn quyền: xoá dữ liệu, quản lý tài khoản |
| 🧑‍🔧 Staff (nhân viên kho) | Thêm/sửa sản phẩm, nhập/xuất kho |
| 👀 Viewer (người xem) | Chỉ xem |

### Liên quan gì đến đề tài RESTful?

Quản lý kho chỉ là "bối cảnh". Mục đích chính là **minh hoạ cách xây dựng và sử dụng một RESTful API**:

- Mọi thao tác trên web đều là một lời gọi API: **GET** để xem, **POST** để thêm, **PUT/PATCH** để sửa, **DELETE** để xoá.
- Đăng nhập nhận về **JWT token**, và mọi request sau đó phải gửi kèm token này. Không có token thì bị từ chối (401), không đủ quyền thì cũng bị từ chối (403).
- Khung **HTTP Inspector** bên phải màn hình hiện từng request/response, để người xem thấy API hoạt động thế nào.
- Có thêm tab so sánh **REST và GraphQL**, và tab **JWT** để xem bên trong token.
- API được test bằng **Postman**, **Swagger** (trang `/api-docs`) và **test tự động**.

## Mục lục

1. [Tính năng chính](#1-tính-năng-chính)
2. [Yêu cầu hệ thống](#2-yêu-cầu-hệ-thống)
3. [Cài đặt và chạy](#3-cài-đặt-và-chạy)
4. [Tài khoản mẫu](#4-tài-khoản-mẫu)
5. [Kiểm thử](#5-kiểm-thử)
6. [Dùng API bằng Postman / curl](#6-dùng-api-bằng-postman--curl)
7. [Danh sách endpoint](#7-danh-sách-endpoint)
8. [Kiến trúc và cấu trúc thư mục](#8-kiến-trúc-và-cấu-trúc-thư-mục)
9. [Kịch bản demo khi thuyết trình](#9-kịch-bản-demo-khi-thuyết-trình)
10. [Xử lý sự cố](#10-xử-lý-sự-cố)

## 1. Tính năng chính

| Nhóm | Thể hiện trong demo |
|---|---|
| Nguyên tắc REST | Tài nguyên định danh bằng URI (`/products/7`), tài nguyên con (`/products/7/stock-movements`), stateless (mọi request tự mang JWT), uniform interface, HATEOAS (`_links`, `_actions`), cacheable (ETag) |
| HTTP methods ↔ CRUD | `GET` đọc · `POST` tạo (201 + `Location`) · `PUT` thay thế toàn bộ · `PATCH` cập nhật một phần · `DELETE` xoá (204) |
| Status code | 200, 201, 204, 304, 400, 401, 403, 404, 406, 409, 412, 415, 422, 429 |
| Bảo mật | JWT HS256 (access token 15 phút), refresh token xoay vòng có phát hiện dùng lại, RBAC 3 vai trò, bcrypt, rate limit đăng nhập, Helmet, CORS, chống SQL injection, chặn `alg: none` |
| Tính năng API nâng cao | Phân trang (`Link`, `X-Total-Count`), lọc, sắp xếp, chọn trường (`?fields=`), content negotiation JSON/CSV, ETag + `If-None-Match` (304), `If-Match` chống lost update (412), `Idempotency-Key`, lỗi chuẩn RFC 9457 `application/problem+json`, versioning `/api/v1` |
| Tài liệu | OpenAPI 3.1 + Swagger UI tại `/api-docs` |
| So sánh | Endpoint `POST /graphql` trên cùng dữ liệu, và tab "REST vs GraphQL" trên giao diện |
| Front-end | SPA JavaScript thuần: đăng nhập, bảng sản phẩm, nhập/xuất kho, quản trị user, xem JWT, **HTTP Inspector** hiển thị mọi request/response |

## 2. Yêu cầu hệ thống

- **Node.js ≥ 22.13** (khuyến nghị Node 22 LTS hoặc 24 LTS). Kiểm tra bằng `node -v`.
  Demo dùng SQLite có sẵn trong Node (`node:sqlite`), nên **không cần cài thêm database** và không cần build module native.
- npm (đi kèm Node.js).
- Hệ điều hành: Windows 10/11, macOS hoặc Linux.
- Tuỳ chọn: [Postman](https://www.postman.com/downloads/) để chạy collection; Docker nếu muốn chạy bằng container.

## 3. Cài đặt và chạy

```bash
cd restful-demo
npm install
cp .env.example .env        # Windows (PowerShell): Copy-Item .env.example .env
npm start
```

Lần chạy đầu tiên server tự tạo file `data/freshstock.db` và nạp dữ liệu mẫu (3 tài khoản, 5 danh mục, 18 sản phẩm). Bước `cp .env.example .env` có thể bỏ qua, khi đó server dùng cấu hình mặc định ở `src/config.js`.

Khi thấy log sau là server đã sẵn sàng:

```
FreshStock API running at http://localhost:4000
  Demo UI     : http://localhost:4000/
  Swagger UI  : http://localhost:4000/api-docs
  API root    : http://localhost:4000/api/v1
  GraphQL     : POST http://localhost:4000/graphql
```

| Lệnh | Tác dụng |
|---|---|
| `npm start` | Chạy server |
| `npm run dev` | Chạy và tự khởi động lại khi sửa code (`node --watch`) |
| `npm run seed` | Xoá dữ liệu và nạp lại dữ liệu mẫu (dùng trước khi demo hoặc trước khi chạy Postman) |
| `npm test` | Chạy test tự động |
| `npm run postman:test` | Chạy Postman collection bằng Newman (server phải đang chạy) |

Chạy bằng Docker (tuỳ chọn):

```bash
docker build -t freshstock-api .
docker run -p 4000:4000 -e JWT_SECRET=$(openssl rand -hex 32) freshstock-api
```

Image chạy ở chế độ production nên bắt buộc phải truyền `JWT_SECRET`.

## 4. Tài khoản mẫu

| Vai trò | Email | Mật khẩu | Quyền |
|---|---|---|---|
| admin | `admin@freshstock.local` | `Admin@123` | Toàn quyền: xoá sản phẩm/danh mục, quản lý người dùng |
| staff | `staff@freshstock.local` | `Staff@123` | Tạo/sửa sản phẩm, tạo danh mục, nhập/xuất kho |
| viewer | `viewer@freshstock.local` | `Viewer@123` | Chỉ đọc |

Tài khoản tự đăng ký qua `POST /api/v1/auth/register` luôn có vai trò `viewer`; chỉ admin mới nâng quyền được.

## 5. Kiểm thử

```bash
npm test
```

30 test (Node.js test runner + Supertest) chạy trên SQLite trong RAM, không đụng tới dữ liệu thật. Các test bao phủ:

- `tests/auth.test.js`: đăng nhập, sai mật khẩu, thiếu token, token bị sửa payload, `alg: none`, token hết hạn, refresh rotation và phát hiện dùng lại, logout, đăng ký, `/auth/me`.
- `tests/products.test.js`: phân trang, lọc/sắp xếp/chọn trường, chặn SQL injection qua `sort`, CSV/406, RBAC, 422/409/415/400, ETag/304, `Vary`, PUT vs PATCH, 412, DELETE.
- `tests/stock-and-more.test.js`: nhập/xuất kho trong transaction, 409 khi xuất quá tồn, `Idempotency-Key`, danh mục, quản trị user, GraphQL, API root.

Kết quả mong đợi:

```
# tests 30
# pass 30
# fail 0
```

## 6. Dùng API bằng Postman / curl

### Postman

1. `npm run seed` rồi `npm start`.
2. Postman → **Import** → chọn `postman/FreshStock.postman_collection.json`.
3. Mở collection → **Run** (Collection Runner) để chạy toàn bộ 45 request theo thứ tự. Các request *Login* tự lưu token vào biến collection (`adminToken`, `staffToken`, `viewerToken`), các request sau dùng lại các biến này.
4. Đổi biến `baseUrl` nếu server chạy ở cổng khác.

Hoặc chạy bằng dòng lệnh: `npm run postman:test` (kết quả mong đợi: 45 request, 79 assertion, 0 lỗi).

Collection chia thành 8 thư mục: Discovery → Auth (JWT) → Products CRUD → HTTP semantics (304/412/406/415/422) → Stock movements (idempotency) → Categories → Users → GraphQL.

### curl

```bash
# 1. Đăng nhập, lấy access token
TOKEN=$(curl -s -X POST http://localhost:4000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"staff@freshstock.local","password":"Staff@123"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).accessToken')

# 2. Đọc danh sách (xem header Link / X-Total-Count với -i)
curl -i "http://localhost:4000/api/v1/products?lowStock=true&sort=-price&limit=3" -H "Authorization: Bearer $TOKEN"

# 3. Tạo sản phẩm
curl -i -X POST http://localhost:4000/api/v1/products -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"sku":"BEV-001","name":"Nước dừa","categoryId":4,"price":15000,"quantity":20}'

# 4. Xuất kho
curl -i -X POST http://localhost:4000/api/v1/products/1/stock-movements -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -H "Idempotency-Key: demo-1" -d '{"type":"OUT","quantity":5}'

# 5. Xuất CSV
curl http://localhost:4000/api/v1/products -H "Authorization: Bearer $TOKEN" -H "Accept: text/csv"
```

## 7. Danh sách endpoint

Base URL: `http://localhost:4000/api/v1`. Tài liệu đầy đủ (có thể bấm thử) ở `/api-docs`.

| Method | Endpoint | Quyền tối thiểu | Ghi chú |
|---|---|---|---|
| GET | `/` | public | Entry point, liệt kê `_links` |
| POST | `/auth/register` | public | Tạo viewer, trả token |
| POST | `/auth/login` | public | Rate limit 10 lần / 15 phút |
| POST | `/auth/refresh` | public (cần refresh token) | Xoay vòng refresh token |
| POST | `/auth/logout` | public (cần refresh token) | Thu hồi refresh token |
| GET | `/auth/me` | viewer | |
| GET | `/products` | viewer | `q, categoryId, minPrice, maxPrice, lowStock, expiringInDays, sort, fields, page, limit`; `Accept: text/csv` |
| POST | `/products` | staff | Hỗ trợ `Idempotency-Key` |
| GET | `/products/{id}` | viewer | `ETag`, `If-None-Match` |
| PUT | `/products/{id}` | staff | Thay thế toàn bộ, `If-Match` |
| PATCH | `/products/{id}` | staff | Cập nhật một phần, `If-Match` |
| DELETE | `/products/{id}` | admin | |
| GET | `/products/{id}/stock-movements` | viewer | Lịch sử nhập/xuất |
| POST | `/products/{id}/stock-movements` | staff | `{type: IN/OUT, quantity, note}`, hỗ trợ `Idempotency-Key` |
| GET | `/products/{id}/stock-movements/{movementId}` | viewer | |
| GET | `/categories`, `/categories/{id}` | viewer | |
| POST / PUT | `/categories`, `/categories/{id}` | staff | |
| DELETE | `/categories/{id}` | admin | 409 nếu còn sản phẩm |
| GET | `/users`, `/users/{id}` | admin | |
| PATCH | `/users/{id}` | admin | Đổi vai trò |
| DELETE | `/users/{id}` | admin | |
| POST | `/graphql` (ngoài `/api/v1`) | viewer | Chỉ đọc, để so sánh |

`quantity` của sản phẩm không sửa trực tiếp được qua PUT/PATCH mà chỉ thay đổi qua `stock-movements`, để mọi thay đổi tồn kho đều có lịch sử.

## 8. Kiến trúc và cấu trúc thư mục

```
Trình duyệt (public/: SPA)  ──┐
Postman / curl / Newman     ──┼── HTTP + JSON, Authorization: Bearer <JWT>
                              ▼
Express app (src/app.js)
  helmet → cors → express.json → rate limit → requireJson
  → authenticate (JWT) → authorize (RBAC) → validate (zod) → route handler
  → errorHandler (RFC 9457)
                              ▼
SQLite (node:sqlite) — data/freshstock.db
```

```
restful-demo/
├── src/
│   ├── server.js              # Điểm khởi động: mở DB, seed, listen
│   ├── app.js                 # Tạo Express app, gắn middleware và router
│   ├── config.js              # Đọc biến môi trường (.env)
│   ├── db/database.js         # Schema SQLite và hàm transaction
│   ├── db/seed.js             # Dữ liệu mẫu (npm run seed)
│   ├── middleware/
│   │   ├── auth.js            # Ký/kiểm tra JWT, RBAC
│   │   ├── errors.js          # ApiError + problem+json
│   │   ├── validate.js        # Validate bằng zod, kiểm tra Content-Type
│   │   └── idempotency.js     # Idempotency-Key
│   ├── routes/                # auth, products (+ stock-movements), categories, users
│   ├── utils/                 # Phân trang, ETag, chuyển đổi representation
│   ├── graphql/schema.js      # Endpoint GraphQL để so sánh
│   └── docs/openapi.yaml      # Đặc tả OpenAPI 3.1
├── public/                    # Front-end (index.html, app.js, styles.css)
├── tests/                     # Test tự động
├── postman/                   # Postman collection
├── scripts/generate-postman.js
├── docs/
│   ├── essay-outline.md       # Dàn ý bài tiểu luận
│   └── screenshots/           # Ảnh chụp màn hình để đưa vào báo cáo
├── .env.example
├── Dockerfile
└── package.json
```

## 9. Kịch bản demo khi thuyết trình

1. `npm run seed && npm start`, mở `http://localhost:4000`.
2. **Đăng nhập staff**, mở một request trong *HTTP Inspector* để chỉ ra header `Authorization: Bearer ...`, `Link`, `X-Total-Count`.
3. Lọc "Sắp hết hàng", sắp xếp, bấm **CSV** (cùng URL nhưng `Accept: text/csv`).
4. Mở một sản phẩm → nhập/xuất kho → xuất quá số tồn để thấy **409**.
5. Bấm **Mô phỏng xung đột 412** để giải thích ETag / `If-Match`.
6. Tab **JWT**: xem header/payload, bấm *Thử gửi token đã bị sửa payload* → **401**.
7. Tab **REST vs GraphQL**: so sánh số request và kích thước response.
8. **Đăng xuất → đăng nhập viewer**: nút sửa/xoá biến mất vì server không trả `_actions` (HATEOAS + RBAC). Gọi thẳng API bằng Postman vẫn bị **403**.
9. **Đăng nhập admin** → tab Người dùng, đổi vai trò.
10. Mở `/api-docs` (Swagger UI), bấm **Authorize** và thử một endpoint.

Ảnh chụp các bước trên nằm trong `docs/screenshots/`.

## 10. Xử lý sự cố

| Triệu chứng | Cách xử lý |
|---|---|
| `Error: No such built-in module: node:sqlite` | Node quá cũ, cần nâng lên ≥ 22.13 |
| `EADDRINUSE: address already in use :::4000` | Cổng 4000 đang bị chiếm: đặt `PORT=4001` trong `.env` |
| Postman báo lỗi ở các bước tạo/xoá | Chạy `npm run seed` để đưa dữ liệu về trạng thái ban đầu rồi chạy lại |
| Đăng nhập trả 429 | Đã vượt rate limit 10 lần / 15 phút: chờ hoặc khởi động lại server |
| Giao diện tự đăng xuất | Refresh token hết hạn hoặc bị thu hồi (ví dụ sau `npm run seed`): đăng nhập lại |
