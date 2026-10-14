# Dàn ý tiểu luận: RESTful Web Services

Dàn ý bám theo phần GENERAL REQUIREMENTS của đề (Research and Comprehension, Demonstration Website, Source Code). Mỗi mục có gợi ý nội dung, số liệu nên đưa vào và **chỗ trong demo** để minh hoạ, giúp phần lý thuyết và phần demo khớp với nhau. Các phần đánh dấu ⭐ là phần "explore more" để lấy điểm cao.

---

## Chương 1. Giới thiệu

1.1. Bối cảnh: hầu hết ứng dụng web/mobile hiện đại tách front-end và back-end, giao tiếp qua Web API. REST là phong cách phổ biến nhất.
- Số liệu nên dẫn: báo cáo *State of the API* của Postman (các năm gần đây) cho thấy REST vẫn là kiến trúc API được dùng nhiều nhất (khoảng 85–90% người trả lời), GraphQL, webhooks, WebSocket, gRPC xếp sau. *Kiểm tra lại con số trên bản báo cáo mới nhất trước khi đưa vào.*

1.2. Mục tiêu tiểu luận: hiểu nguyên tắc REST, HTTP methods, bảo mật (JWT/OAuth), so sánh với SOAP/GraphQL, xây dựng demo minh hoạ.

1.3. Phạm vi và cấu trúc báo cáo.

## Chương 2. Lịch sử và nền tảng

2.1. Trước REST: RPC, CORBA, XML-RPC (1998), SOAP (1998–2000, W3C), WSDL, WS-*.

2.2. Nguồn gốc REST: Roy Fielding, luận án tiến sĩ năm 2000 tại UC Irvine, chương 5 *"Representational State Transfer"*. Fielding cũng là một trong các tác giả chính của đặc tả HTTP/1.1, nên REST được rút ra từ chính kiến trúc của Web.

2.3. Mốc phát triển: Flickr/Amazon/eBay API (đầu những năm 2000) → Twitter, Facebook API → OpenAPI (Swagger 2011, OpenAPI Initiative 2015, OpenAPI 3.1 năm 2021) → HTTP/2, HTTP/3 → API-first.

2.4. Các khái niệm nền: tài nguyên (resource), định danh (URI), representation (JSON, XML, CSV...), media type, HTTP message (request line, header, body).

## Chương 3. Các nguyên tắc (ràng buộc) của REST

Trình bày 6 ràng buộc của Fielding, mỗi ràng buộc có: định nghĩa → lợi ích → **minh hoạ trong demo**.

| Ràng buộc | Minh hoạ trong FreshStock |
|---|---|
| Client–Server | Front-end `public/` tách hẳn khỏi API; Postman/curl dùng cùng API |
| Stateless | Server không lưu session; mỗi request tự mang `Authorization: Bearer <JWT>` (`src/middleware/auth.js`) |
| Cacheable | `ETag`, `If-None-Match` → `304`, `Cache-Control: private, no-cache`, `Vary` |
| Uniform interface | Xem 3.1 bên dưới |
| Layered system | Middleware chain (helmet → rate limit → auth → validate → handler); có thể đặt reverse proxy / API gateway phía trước |
| Code on demand (tuỳ chọn) | Server gửi `app.js` cho trình duyệt thực thi |

3.1. Bốn ràng buộc con của *Uniform interface*:
- **Identification of resources**: `/api/v1/products/7`, tài nguyên con `/products/7/stock-movements`.
- **Manipulation through representations**: client gửi JSON để tạo/sửa; một tài nguyên có nhiều representation (JSON và CSV qua header `Accept`). Phân biệt tài nguyên (dòng trong DB) với representation (`src/utils/mappers.js`).
- **Self-descriptive messages**: method, status code, `Content-Type`, `Location`, `ETag`, `Link`, lỗi dạng `application/problem+json`.
- **HATEOAS**: `_links` (self, category, stockMovements, next/prev) và `_actions` (chỉ hiện hành động user được phép). Giao diện ẩn/hiện nút dựa trên `_actions` thay vì hard-code vai trò.

3.2. ⭐ Richardson Maturity Model (Level 0 → 3), xếp demo ở Level 3.

3.3. ⭐ Những hiểu lầm phổ biến: "REST = JSON qua HTTP", "REST API" ≠ RESTful nếu không có hypermedia (bài blog của Fielding năm 2008, *"REST APIs must be hypertext-driven"*).

## Chương 4. HTTP methods, status code và thiết kế API

4.1. Bảng method ↔ CRUD ↔ tính chất:

| Method | CRUD | Safe | Idempotent | Demo |
|---|---|---|---|---|
| GET | Read | ✔ | ✔ | `GET /products`, `GET /products/7` |
| POST | Create | ✘ | ✘ | `POST /products` → 201 + `Location` |
| PUT | Update (thay thế) | ✘ | ✔ | `PUT /products/7` phải gửi đủ trường, thiếu là 422 |
| PATCH | Update (một phần) | ✘ | ✘ (thường) | `PATCH /products/7 {"price": 30000}` |
| DELETE | Delete | ✘ | ✔ | `DELETE /products/7` → 204, lần 2 → 404 |
| HEAD, OPTIONS | | ✔ | ✔ | OPTIONS dùng cho CORS preflight |

- Giải thích *safe* và *idempotent* (RFC 9110) và vì sao quan trọng khi retry.
- ⭐ Làm POST "idempotent" bằng header `Idempotency-Key` (`src/middleware/idempotency.js`, giống cách Stripe làm).

4.2. Status code theo nhóm 2xx/3xx/4xx/5xx; bảng các mã demo dùng: 200, 201, 204, 304, 400, 401, 403, 404, 406, 409, 412, 415, 422, 429, 500. Phân biệt 401 và 403, 400 và 422, 409 và 412.

4.3. Best practices thiết kế URI và API:
- Danh từ số nhiều, không động từ (`/products` chứ không phải `/getProducts`); lồng tài nguyên tối đa 1–2 cấp.
- Versioning (`/api/v1`, header, media type): ưu và nhược điểm.
- Phân trang (offset/limit vs cursor), lọc, sắp xếp, sparse fieldsets, header `Link` (RFC 8288).
- Định dạng lỗi thống nhất: RFC 9457 Problem Details.
- Content negotiation (`Accept`, 406), kiểm tra `Content-Type` (415).
- Optimistic concurrency với `ETag` + `If-Match` (412), chống *lost update*.
- Tài liệu hoá bằng OpenAPI (`src/docs/openapi.yaml`, Swagger UI `/api-docs`), hướng API-first.

## Chương 5. Bảo mật RESTful API

5.1. Xác thực và phân quyền: authentication ≠ authorization.

5.2. Các phương thức xác thực, so sánh ưu và nhược điểm:
- HTTP Basic Auth, API Key, session + cookie (stateful), JWT bearer token (stateless), OAuth 2.0, OpenID Connect, mTLS.

5.3. **JWT** (RFC 7519):
- Cấu trúc `header.payload.signature`, Base64URL; payload chỉ được ký, không mã hoá (demo tab JWT).
- Thuật toán HS256 (khoá đối xứng) và RS256/ES256 (khoá bất đối xứng, phù hợp microservices).
- Claims chuẩn: `iss`, `sub`, `aud`, `exp`, `iat`, `jti`.
- Luồng trong demo: login → access token (15 phút) + refresh token (7 ngày, lưu dạng hash) → refresh rotation → phát hiện token cũ bị dùng lại thì thu hồi mọi phiên.
- Lỗ hổng thường gặp và cách demo phòng chống: `alg: none` / algorithm confusion (chỉ chấp nhận HS256), sửa payload (chữ ký không khớp → 401), token không có hạn, lưu token ở `localStorage` (XSS), không thu hồi được token (dùng access token ngắn + refresh token thu hồi được).
- ⭐ Đánh đổi của JWT stateless: khi admin đổi role, token cũ vẫn giữ role cũ đến khi hết hạn (xem comment trong `src/routes/users.routes.js`).

5.4. **OAuth 2.0** (RFC 6749) và OpenID Connect:
- Các vai trò: Resource Owner, Client, Authorization Server, Resource Server.
- Các luồng: Authorization Code + PKCE (khuyến nghị cho SPA/mobile), Client Credentials (máy với máy); Implicit và Password grant đã không còn được khuyến nghị (OAuth 2.1).
- Vẽ sequence diagram luồng "Đăng nhập bằng Google".
- So sánh: OAuth là giao thức **uỷ quyền**, JWT là **định dạng token**; OAuth thường dùng JWT làm access token.

5.5. Các biện pháp khác (đều có trong demo): HTTPS/HSTS, CORS, rate limiting (429), validate đầu vào (zod), chống SQL injection (prepared statement + whitelist cột sort), băm mật khẩu bằng bcrypt, thông báo lỗi đăng nhập chung chung, security headers (Helmet), `Cache-Control: no-store` cho response chứa token.

5.6. ⭐ Đối chiếu với **OWASP API Security Top 10 (2023)**: BOLA, Broken Authentication, Broken Object Property Level Authorization (mass assignment, chặn bằng `.strict()`), Unrestricted Resource Consumption (rate limit, giới hạn `limit`), Broken Function Level Authorization (RBAC)...

## Chương 6. So sánh REST với SOAP và GraphQL (⭐ thêm gRPC)

6.1. Bảng so sánh:

| Tiêu chí | REST | SOAP | GraphQL | gRPC |
|---|---|---|---|---|
| Bản chất | Phong cách kiến trúc | Giao thức (W3C) | Ngôn ngữ truy vấn + runtime | Framework RPC |
| Định dạng | JSON, XML, CSV... | Chỉ XML (envelope) | JSON | Protocol Buffers (nhị phân) |
| Transport | HTTP | HTTP, SMTP, ... | HTTP (thường 1 endpoint POST) | HTTP/2 |
| Hợp đồng | OpenAPI (tuỳ chọn) | WSDL (bắt buộc) | Schema SDL (bắt buộc) | `.proto` (bắt buộc) |
| Endpoint | Nhiều URL | 1 URL / service | 1 URL | Theo method |
| Caching HTTP | Tốt (GET, ETag) | Khó | Khó (POST) | Khó |
| Over/under-fetching | Có thể xảy ra | Có | Không (client chọn trường) | Theo message |
| Bảo mật | HTTPS, OAuth, JWT | WS-Security (chuẩn hoá) | Như REST + giới hạn độ sâu/độ phức tạp query | TLS, token |
| Phù hợp | API công khai, CRUD, web/mobile | Ngân hàng, doanh nghiệp, giao dịch | Front-end phức tạp, nhiều client | Microservices nội bộ, cần hiệu năng |

6.2. **Minh hoạ thực tế bằng demo** (tab "REST vs GraphQL"): cùng truy vấn "sản phẩm sắp hết + danh mục + lần nhập/xuất gần nhất", REST tốn 1 + N request (N+1, under-fetching) và nhận nhiều trường thừa (over-fetching), GraphQL tốn 1 request. Chụp số request, thời gian và số byte đưa vào báo cáo.

6.3. Nhược điểm của GraphQL để cân bằng: khó cache HTTP, query phức tạp có thể gây DoS, N+1 phía server (cần DataLoader), phức tạp hơn khi upload file và phân quyền theo trường.

6.4. Ví dụ một SOAP envelope ngắn và WSDL để người đọc thấy khác biệt.

6.5. Kết luận: khi nào chọn cái nào (không có lựa chọn tốt nhất cho mọi trường hợp).

## Chương 7. Điểm mạnh, điểm yếu, thách thức và giải pháp

7.1. Điểm mạnh của REST: đơn giản, tận dụng hạ tầng HTTP (cache, proxy, CDN), stateless nên dễ scale ngang, không phụ thuộc ngôn ngữ, hệ sinh thái công cụ lớn (Postman, Swagger).

7.2. Điểm yếu và thách thức → giải pháp:

| Thách thức | Giải pháp | Trong demo |
|---|---|---|
| Over/under-fetching, N+1 request | Sparse fieldsets, `?include=`, BFF, hoặc dùng GraphQL | `?fields=` |
| Không có chuẩn bắt buộc, mỗi API một kiểu | OpenAPI, style guide (Google, Microsoft, Zalando), RFC 9457 | `openapi.yaml`, problem+json |
| Versioning và breaking change | `/v1`, deprecation header, chỉ thay đổi tương thích ngược | `/api/v1` |
| Ghi đè dữ liệu đồng thời (lost update) | ETag + `If-Match`, optimistic locking | 412 |
| Retry gây trùng lặp | `Idempotency-Key` | stock-movements |
| Thu hồi JWT | Access token ngắn + refresh token rotation, blacklist `jti` | `/auth/refresh` |
| Lạm dụng / DoS | Rate limit, giới hạn page size, giới hạn kích thước body | 429, `limit ≤ 100`, `100kb` |
| Real-time | Dùng thêm WebSocket / SSE / webhooks | (hướng phát triển) |

## Chương 8. Demo: FreshStock

8.1. **Mục đích và đối tượng**: hệ thống quản lý kho thực phẩm cho cửa hàng hoặc kho nhỏ; người dùng là quản trị viên, nhân viên kho và người xem (kế toán, quản lý). Đồng thời là "phòng thí nghiệm" để minh hoạ từng khái niệm REST.

8.2. **Tính năng chính**: liệt kê theo vai trò (xem README mục 1 và 4).

8.3. **Kiến trúc**: vẽ sơ đồ (README mục 8): SPA ↔ HTTP/JSON + JWT ↔ Express (middleware chain) ↔ SQLite. Giải thích từng middleware.

8.4. **Công nghệ**: Node.js 22, Express 5, `node:sqlite`, jsonwebtoken, bcryptjs, zod, helmet, cors, express-rate-limit, swagger-ui-express, graphql + graphql-http; front-end JavaScript thuần; test bằng `node:test` + Supertest; Postman/Newman.

8.5. **Thiết kế dữ liệu**: ERD gồm 6 bảng `users`, `refresh_tokens`, `categories`, `products`, `stock_movements`, `idempotency_keys` (vẽ từ `src/db/database.js`).

8.6. **Thiết kế API**: bảng endpoint (README mục 7) và ví dụ request/response thật (copy từ HTTP Inspector hoặc Postman).

8.7. **Cách hiện thực các kỹ thuật**, mỗi kỹ thuật có một đoạn code ngắn và ảnh minh hoạ:
- JWT + RBAC → `middleware/auth.js`, ảnh `07-jwt-tamper.png`, `08-viewer-readonly.png`.
- Phân trang, lọc, sắp xếp → `routes/products.routes.js`, ảnh `03-filter-lowstock.png`.
- ETag/412 → ảnh `05-etag-412-conflict.png`.
- Transaction nhập/xuất kho → ảnh `04-product-detail-stock.png`.
- REST vs GraphQL → ảnh `06-rest-vs-graphql.png`.
- Swagger UI → ảnh `10-swagger-ui.png`.
- Quản trị user → ảnh `09-admin-users.png`.
- Postman Collection Runner: tự chụp màn hình khi chạy (45 request, 79 assertion pass).

8.8. **Kiểm thử**: 30 test tự động (liệt kê nhóm test, ảnh kết quả `npm test`), 45 request Postman.

8.9. **Đánh giá và khó khăn gặp phải**, những bài học thật rút ra khi làm demo:
- ⭐ *Bug cache theo vai trò*: representation của sản phẩm chứa `_actions` khác nhau theo vai trò. Khi đổi từ staff sang viewer, trình duyệt tự gửi `If-None-Match` với ETag của staff, server trả 304 và trình duyệt hiển thị lại bản cache có nút Sửa/Xoá cho viewer. Chỉ thêm `Vary: Authorization` vẫn chưa đủ (đã thử trên Chromium: trình duyệt vẫn gửi ETag cũ để xác nhận lại); cách sửa là cho ETag phụ thuộc vào representation (`"2-v3-viewer"`). Bài học: ETag phải định danh *representation*, không chỉ tài nguyên. Có test hồi quy trong `tests/products.test.js`.
- PUT vs PATCH với trường `quantity`: quyết định không cho sửa trực tiếp mà bắt buộc đi qua tài nguyên con để giữ lịch sử.
- Dùng lại refresh token: cần chính sách phát hiện đánh cắp.
- Hạn chế của demo: SQLite không phù hợp tải lớn, chưa có OAuth với nhà cung cấp thật, rate limit lưu trong RAM (nhiều instance cần Redis).

## Chương 9. Kết luận và hướng phát triển

- Tóm tắt kiến thức đã đạt được.
- Hướng phát triển: OAuth 2.0 / OpenID Connect (đăng nhập Google), RS256 + JWKS, PostgreSQL, Redis cho rate limit/idempotency, webhooks hoặc SSE báo hàng sắp hết, triển khai sau API gateway, HTTP/3.

## Tài liệu tham khảo (gợi ý)

1. R. T. Fielding, *Architectural Styles and the Design of Network-based Software Architectures*, PhD dissertation, UC Irvine, 2000, chương 5.
2. R. T. Fielding, "REST APIs must be hypertext-driven", blog, 2008.
3. RFC 9110 – HTTP Semantics (2022); RFC 9111 – HTTP Caching.
4. RFC 7519 – JSON Web Token; RFC 7515 – JWS; RFC 8725 – JWT Best Current Practices.
5. RFC 6749 – OAuth 2.0; RFC 6750 – Bearer Token Usage; RFC 7636 – PKCE; draft OAuth 2.1.
6. RFC 9457 – Problem Details for HTTP APIs; RFC 8288 – Web Linking.
7. OpenAPI Specification 3.1.0 – spec.openapis.org.
8. OWASP API Security Top 10 – 2023.
9. GraphQL Specification – spec.graphql.org; W3C SOAP 1.2 Recommendation.
10. Microsoft REST API Guidelines; Google API Design Guide; Zalando RESTful API Guidelines.
11. L. Richardson, "Richardson Maturity Model" (trình bày bởi M. Fowler, 2010).
12. Postman, *State of the API Report* (năm mới nhất).

---

## Phụ lục: dàn ý slide thuyết trình (~15–20 phút)

| # | Slide | Gợi ý người trình bày |
|---|---|---|
| 1 | Tiêu đề, thành viên | |
| 2 | REST là gì, lịch sử (Fielding 2000) | Thành viên 1 |
| 3–4 | 6 ràng buộc REST + Richardson Maturity Model | Thành viên 1 |
| 5–6 | HTTP methods, safe/idempotent, status code | Thành viên 2 |
| 7–9 | Bảo mật: JWT (cấu trúc, luồng refresh), OAuth 2.0, OWASP | Thành viên 3 |
| 10–11 | So sánh REST / SOAP / GraphQL / gRPC | Thành viên 4 |
| 12 | Kiến trúc demo | Thành viên 2 |
| 13–16 | **Live demo** theo kịch bản README mục 9 | Cả nhóm (mỗi người một phần) |
| 17 | Khó khăn và bài học (bug cache ETag) | Thành viên 4 |
| 18 | Kết luận, hướng phát triển, Q&A | |

Mỗi thành viên đều phải trình bày nên chia phần trước, và mỗi người nên tự chạy demo trên máy mình ít nhất một lần.
