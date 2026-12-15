# Hướng dẫn hiểu dự án, viết báo cáo và thuyết trình FreshStock

Tài liệu hướng dẫn cá nhân, viết bằng tiếng Việt. Nội dung được đối chiếu với mã nguồn FreshStock và đề `D:/WEB_TH/503073-Midterm.pdf` ngày 21/10/2026. Hạn nộp theo thông tin bạn cung cấp: 07/11/2026; thời lượng thuyết trình: 10–15 phút. Bạn đã hiểu chức năng, nên bắt đầu từ luồng request và cách nối luồng đó với các nguyên tắc REST.

## 1. Chốt yêu cầu trước khi dàn trang

Bạn cho biết chưa có mẫu và yêu cầu số trang cụ thể. Tuy nhiên, đề PDF đang có trong thư mục ghi:

- Báo cáo 20–60 trang, không tính bìa và phụ lục (trang 7).
- Nộp báo cáo Word và PDF theo mẫu khoa (trang 8).
- Video tối đa 20 phút, có phần lý thuyết, kiến trúc, demo và sự tham gia của mọi thành viên (trang 8).
- Báo cáo chiếm 6 điểm; demo chiếm 4 điểm (trang 9–10).
- Thiếu video demo có âm thanh hoặc thiếu code đầy đủ kèm hướng dẫn cài đặt thì phần demo nhận 0 điểm (trang 10).
- Báo cáo hoặc video không bằng tiếng Anh có thể bị trừ điểm (trang 11).
- Đề quy định nhóm 2–3 người (trang 11). Dàn ý cũ chia cho 4 người chỉ là gợi ý cũ, cần chia lại theo nhóm thực tế.

Nếu giảng viên đã cập nhật yêu cầu, áp dụng hướng dẫn mới. Trong lúc chưa có cập nhật, dùng các mục trên làm căn cứ đối chiếu; không tự nhận định rằng bài được miễn yêu cầu tiếng Anh hoặc số trang. Mốc 10–15 phút bạn cung cấp được dùng cho kịch bản bên dưới; giới hạn 20 phút của video là yêu cầu riêng trong PDF.

## 2. Thứ tự làm việc và điều kiện hoàn thành

| Bước | Làm gì | Kết quả cần có trước khi sang bước tiếp |
|---|---|---|
| 1 | Hiểu bài toán và vai trò | Giải thích được FreshStock phục vụ ai, giải quyết việc gì |
| 2 | Theo dấu một request đọc, một request ghi | Vẽ và kể lại được luồng qua trình duyệt, Express, middleware và SQLite |
| 3 | Gắn lý thuyết REST với code | Mỗi khái niệm chính có endpoint hoặc request/response minh hoạ |
| 4 | Thu thập bằng chứng | Ảnh có chú thích, request/response và kết quả kiểm thử thực tế |
| 5 | Viết báo cáo | Nội dung khớp code, có phân tích và nguồn trích dẫn |
| 6 | Chuyển nội dung thành slide | Mỗi slide có một thông điệp và lời giải thích bằng lời nói |
| 7 | Luyện demo và phản biện | Cả nhóm trình bày đúng giờ, giải thích được các tình huống lỗi |
| 8 | Kiểm tra và nộp | Word, PDF, slide, video và code/hướng dẫn đầy đủ theo yêu cầu đã chốt |

Với mỗi khái niệm, tự trả lời bốn câu: Nó là gì? Vì sao cần? Nhóm hiện thực ở đâu? Thử thế nào để thấy nó hoạt động?

## 3. Bài học đầu tiên: phân biệt các thành phần

FreshStock là ứng dụng quản lý kho thực phẩm. Nhóm dùng bài toán này để minh hoạ RESTful Web Services.

- **Front-end**: trang người dùng nhìn thấy; hiển thị sản phẩm, nhận thao tác và gửi request.
- **API**: giao diện để phần mềm giao tiếp với nhau. Ví dụ, giao diện và Postman đều có thể gọi API sản phẩm.
- **HTTP**: giao thức truyền request và response, gồm method, URL, header, status code và body khi có.
- **REST**: phong cách kiến trúc gồm các ràng buộc cho hệ thống phân tán. JSON qua HTTP mới chỉ là một phần của bức tranh.
- **Resource**: đối tượng được định danh, ví dụ sản phẩm số 1 tại `/api/v1/products/1`.
- **Representation**: dữ liệu mô tả resource tại một thời điểm, ví dụ JSON của sản phẩm. Danh sách sản phẩm còn có thể được biểu diễn bằng CSV.
- **Database**: nơi lưu dữ liệu. Trong dự án này là SQLite.

Sơ đồ tổng quát:

```mermaid
flowchart LR
    A[Trình duyệt hoặc Postman] -->|HTTP request và JWT khi cần| B[Express API]
    B --> C[Middleware kiểm tra]
    C --> D[Route handler]
    D --> E[(SQLite)]
    E --> D
    D -->|HTTP status, headers, body| A
```

Front-end và back-end có vai trò riêng dù hiện cùng được phục vụ bởi một ứng dụng Express. Không cần triển khai lên hai máy mới có sự phân chia client–server.

## 4. Học luồng code bằng nghiệp vụ xuất kho

Giả sử sản phẩm 1 đang có 10 đơn vị; nhân viên xuất 3 đơn vị.

Request minh hoạ, không phải bản ghi đã đo trong phiên hướng dẫn:

```http
POST /api/v1/products/1/stock-movements
Authorization: Bearer <access_token>
Content-Type: application/json

{"type":"OUT","quantity":3,"note":"Demo presentation"}
```

Luồng xử lý:

1. Trong `public/app.js`, sự kiện gửi form nhập/xuất gọi `apiFetch()`. Hàm `rawFetch()` chuyển body thành JSON và gắn access token vào header.
2. Trong `src/app.js`, Express đọc JSON; router API áp dụng rate limit và kiểm tra Content-Type. Router `/products` gọi `authenticate` trước khi đi vào các route sản phẩm.
3. Trong `src/middleware/auth.js`, `authenticate()` kiểm tra chữ ký JWT, thuật toán HS256, issuer, audience và hạn dùng. Token thiếu hoặc không hợp lệ bị từ chối với 401.
4. Route ghi nhập/xuất trong `src/routes/products.routes.js` gọi `authorize("staff")`. Viewer không đủ quyền nên nhận 403; staff và admin được tiếp tục.
5. Middleware idempotency kiểm tra key nếu request có gửi; `validate(movementSchema)` kiểm tra kiểu IN/OUT và số lượng nguyên dương. Dữ liệu không đúng schema nhận 422.
6. Handler mở transaction, đọc tồn kho hiện tại và tính số dư. Xuất vượt tồn bị từ chối với 409.
7. Nếu hợp lệ, hệ thống cập nhật `products.quantity`, tăng version và chèn dòng vào `stock_movements` trong cùng transaction. Một bước lỗi thì rollback.
8. Thành công trả 201 Created, header Location và JSON của bản ghi nhập/xuất. Giao diện tải lại dữ liệu liên quan để hiển thị.

Ý nghĩa của POST ở đây: tạo một resource mới là **bản ghi nhập/xuất kho**. Việc tồn kho thay đổi là kết quả nghiệp vụ của resource đó.

Câu trình bày tiếng Anh có thể luyện:

> When a staff member records a stock-out movement, the client sends a POST request with a JWT. The server checks authentication, permissions and input data. It then updates the stock balance and records the movement in one database transaction. This keeps the balance and its history consistent.

Điều cần hiểu sâu: front-end ẩn nút chỉ hỗ trợ trải nghiệm. Server vẫn phải kiểm tra quyền vì người dùng có thể gọi API trực tiếp.

## 5. Đọc code theo thứ tự nào?

Các đường dẫn trong bảng tính từ `D:/WEB_TH/restful-api/`.

| Thứ tự | File | Câu hỏi cần trả lời |
|---|---|---|
| 1 | `src/server.js` | Server khởi động, mở DB và lắng nghe ở đâu? |
| 2 | `src/app.js` | Request được gắn vào router nào? Middleware nào chạy trước? |
| 3 | `public/app.js`: `rawFetch`, `apiFetch`, `login` | Trình duyệt gửi HTTP và giữ token như thế nào? |
| 4 | `src/routes/auth.routes.js` | Đăng nhập và refresh token diễn ra ra sao? |
| 5 | `src/middleware/auth.js` | Xác thực khác phân quyền ở đâu? |
| 6 | `src/routes/products.routes.js` | Đọc, tạo, sửa và nhập/xuất xử lý thế nào? |
| 7 | `src/db/database.js` | Bảng, khoá ngoại và transaction giữ dữ liệu ra sao? |
| 8 | `src/middleware/validate.js`, `errors.js` | Dữ liệu sai trở thành HTTP error như thế nào? |
| 9 | `src/utils/http.js` | Phân trang và ETag được tạo thế nào? |
| 10 | `tests/` | Tình huống nào đã được kiểm chứng? |

Không cần đọc hết mỗi file trước khi học tiếp. Theo dấu một thao tác đến hết response, rồi chuyển sang thao tác khác.

## 6. Các ý REST cần hiểu và trình bày

| Ý | Giải thích ngắn | Bằng chứng trong dự án |
|---|---|---|
| Client–server | Client lo tương tác; server xử lý dữ liệu và nghiệp vụ | Trình duyệt và Postman dùng cùng API |
| Stateless | Mỗi request mang thông tin cần để hiểu request; không phụ thuộc ngữ cảnh hội thoại từ request trước | Request API được bảo vệ tự mang JWT |
| Cacheable | Response cho biết điều kiện lưu và tái sử dụng | ETag, Cache-Control, If-None-Match và 304 ở chi tiết sản phẩm |
| Uniform interface | Giao diện thống nhất qua định danh resource, representation, message tự mô tả và hypermedia | URI sản phẩm, methods, headers, `_links`, `_actions` |
| Layered system | Client tương tác với lớp trực tiếp mà không cần biết các lớp trung gian phía sau | Có thể triển khai qua reverse proxy; dự án chưa minh chứng một hệ thống proxy thực tế |
| Code on demand | Server có thể gửi code cho client thực thi; ràng buộc tuỳ chọn | Trang demo tải JavaScript từ server |

Middleware chain giúp tổ chức xử lý nội bộ, nhưng riêng việc có nhiều middleware chưa chứng minh ràng buộc layered system ở mức kiến trúc mạng.

Stateless không có nghĩa server không lưu dữ liệu. Dự án vẫn có sản phẩm, tài khoản và refresh token trong DB. Cần phân biệt dữ liệu resource với ngữ cảnh hội thoại phải nhớ giữa các request. Dùng JWT cũng chưa tự động chứng minh toàn bộ hệ thống tuân thủ REST.

Các method cần nắm:

| Method | Trong dự án | Điều cần nói đúng |
|---|---|---|
| GET | Đọc sản phẩm | Không yêu cầu thay đổi trạng thái nghiệp vụ |
| POST | Tạo sản phẩm hoặc bản ghi nhập/xuất | Không được bảo đảm idempotent chỉ bởi method |
| PUT | Thay thế tập trường sản phẩm mà API cho sửa | Dự án yêu cầu đủ trường; quantity được quản lý qua nhập/xuất |
| PATCH | Sửa một phần, ví dụ gán giá mới | Không được bảo đảm idempotent nói chung; thao tác gán giá cố định có thể idempotent |
| DELETE | Xoá sản phẩm | Idempotent nói về hiệu ứng mong muốn, không bắt buộc mọi response có cùng mã |

Ví dụ DELETE lần đầu 204 và lần sau 404 vẫn phù hợp tính idempotent: resource đều đã bị xoá sau khi thực hiện.

## 7. Thu thập bằng chứng trước khi viết kết quả

Tạo danh sách hình dự định dùng, rồi chụp hoặc kiểm tra ảnh có sẵn trong `docs/screenshots/`:

| Bằng chứng | Kết luận có thể giải thích |
|---|---|
| GET sản phẩm thành công | Resource, HTTP request/response, JSON |
| POST tạo mới: 201 và Location | Tạo resource và định danh resource mới |
| Thiếu token: 401; viewer ghi dữ liệu: 403 | Authentication và authorization |
| Xuất kho thành công rồi xuất vượt tồn: 409 | Quy tắc nghiệp vụ và transaction |
| If-None-Match: 304 | Xác nhận lại bản cache |
| If-Match cũ: 412 | Điều kiện cập nhật không còn thoả mãn |
| REST và GraphQL cùng nhu cầu dữ liệu | Đánh đổi trong cách truy xuất của demo |
| Kết quả test | Hành vi đã được kiểm chứng trong phạm vi test |

Mỗi hình phải có số, tên và đoạn giải thích điều nó chứng minh. Với ảnh lỗi, nêu rõ đầu vào, kết quả mong đợi và kết quả thực tế.

Ngày 21/10/2026, đã chạy `npm test` trên mã hiện có: **30 test, 3 suite, 30 pass, 0 fail**. Các test tạo SQLite trong RAM. Đây là kết quả kiểm thử chức năng theo các trường hợp được viết, không phải bằng chứng đo tải hoặc bảo đảm không còn lỗi.

Chưa chạy Postman/Newman trong phiên hướng dẫn này; không ghi số assertion từ README thành kết quả đo mới. Không chạy `npm run seed` trên dữ liệu cần giữ vì lệnh đó đặt lại dữ liệu.

## 8. Dàn ý báo cáo đề xuất

Đây là khung biên soạn, chưa phải quy định mẫu khoa. Khi chưa có hướng dẫn mới, có thể nhắm khoảng 28–35 trang nội dung để nằm trong khoảng của PDF; không cần kéo dài để đạt con số đề xuất này.

| Chương | Tiêu đề tiếng Anh | Nội dung và hình nên có |
|---|---|---|
| 1 | Introduction | Bối cảnh, vấn đề, mục tiêu, phạm vi, cách tổ chức báo cáo |
| 2 | REST Foundations and HTTP Semantics | Fielding, resource/representation, sáu ràng buộc, methods, status codes; một request/response được chú giải |
| 3 | API Security and Alternative Approaches | JWT, xác thực/phân quyền, tổng quan OAuth; bảng so sánh REST, SOAP, GraphQL theo cùng tiêu chí |
| 4 | Requirements Analysis and System Design | Vai trò, chức năng, quy tắc nghiệp vụ, kiến trúc, ERD và thiết kế API |
| 5 | Implementation of FreshStock | Luồng login, GET và xuất kho; ETag, transaction, idempotency; code ngắn đi kèm giải thích |
| 6 | Testing, Results and Discussion | Test case, ảnh kết quả, so sánh demo, ưu/nhược điểm và giới hạn |
| 7 | Conclusion and Future Work | Kết quả đạt được, hạn chế và hướng phát triển thực tế |

Thêm tài liệu tham khảo và phụ lục theo mẫu: bảng endpoint đầy đủ, cách chạy, chi tiết test khi cần. Bảng phân công dùng thành viên và đóng góp thật.

Thứ tự viết thực tế nên là **4 → 5 → 6 → 2 → 3 → 1 → 7**. Bắt đầu từ thứ nhóm đã làm giúp phần lý thuyết gắn được với bằng chứng.

Mỗi mục kỹ thuật viết theo nhịp: vấn đề → nguyên lý → cách nhóm hiện thực → ví dụ kiểm chứng → giới hạn. Ví dụ transaction: tồn kho và lịch sử cần nhất quán; nhóm gộp hai thao tác ghi trong một transaction; kiểm thử xuất quá tồn xác nhận dữ liệu không thay đổi khi bị từ chối.

Không dùng ảnh dài của toàn bộ file code để thay phần giải thích. Chọn đoạn ngắn cần thiết, chú giải nó và dẫn tên file. Không đưa số liệu thị phần hay hiệu năng nếu chưa có nguồn hoặc phép đo phù hợp.

## 9. Slide và thời gian trình bày

Khung 11 slide, tổng phần trình bày khoảng **12 phút**, chưa tính Q&A. Nếu 10–15 phút bao gồm cả Q&A, giảm phần nói xuống khoảng 10–11 phút.

| Slide | Tiêu đề | Thông điệp hoặc hình | Phút |
|---|---|---|---:|
| 1 | RESTful Web Services with FreshStock | Thành viên và mục tiêu | 0.25 |
| 2 | Problem and Project Scope | Quản lý kho; ba vai trò | 0.75 |
| 3 | How a REST Request Works | Resource, representation, HTTP; sơ đồ request/response | 1.00 |
| 4 | REST Constraints and HTTP Methods | Các ràng buộc, ví dụ method và status trong dự án | 1.25 |
| 5 | System Architecture | Client → Express/middleware → SQLite | 1.00 |
| 6 | Authentication and Authorization | Login → JWT → request; 401 và 403 | 1.00 |
| 7 | Stock Movement Flow | POST → kiểm tra → transaction → 201/409 | 1.00 |
| 8 | Live Demonstration | Đọc, nhập/xuất, lỗi quyền và một tình huống nâng cao | 3.00 |
| 9 | REST, SOAP and GraphQL | Bảng ngắn; phân tích demo có giới hạn | 1.00 |
| 10 | Testing and Limitations | 30 test đạt; hạn chế cụ thể | 1.00 |
| 11 | Conclusion | Ba kết quả chính và hướng phát triển | 0.75 |

Mỗi slide giữ một thông điệp chính. Với slide luồng, dùng sơ đồ thay cho đoạn văn dài. Speaker notes lưu lời nói; trên slide chỉ để từ khoá, sơ đồ và bằng chứng dễ đọc.

Kịch bản demo 3 phút:

1. Chuẩn bị sẵn server và tab; đăng nhập staff, chỉ một GET và response trong HTTP Inspector.
2. Xuất một lượng hợp lệ; chỉ POST, 201 và số tồn mới.
3. Thử xuất vượt tồn; chỉ 409 và giải thích quy tắc nghiệp vụ.
4. Minh hoạ viewer bị 403 bằng request API chuẩn bị sẵn; ẩn nút chưa đủ để chứng minh phân quyền.
5. Nếu còn thời gian, chọn đúng một phần: xung đột 412 hoặc REST–GraphQL. Chuẩn bị ảnh dự phòng cho bước này.

Chia người trình bày theo nhóm thực tế. Mỗi người cần hiểu luồng chung và luyện đoạn chuyển tiếp. Tập với đồng hồ ít nhất hai lượt: một lượt chạy đủ demo và một lượt dùng ảnh dự phòng.

## 10. Những phát biểu cần tránh

- **“JWT mã hoá thông tin người dùng.”** Access token trong dự án là JWT ký bằng HS256. Payload có thể đọc được; chữ ký giúp kiểm tra tính toàn vẹn và nguồn phát hành khi khoá được quản lý đúng.
- **“Dự án đã làm OAuth.”** Code hiện có login/JWT/refresh. OAuth là phần khảo sát lý thuyết và có thể là hướng phát triển, chưa có tích hợp nhà cung cấp thật.
- **“Logout làm access token mất hiệu lực ngay.”** Route logout thu hồi refresh token. Access token cũ vẫn có thể được chấp nhận đến khi hết hạn vì middleware kiểm tra token mà không tra danh sách thu hồi.
- **“Đổi role sẽ chặn ngay quyền trên mọi token cũ.”** Role nằm trong access token; token cũ giữ claim cũ đến khi hết hạn hoặc được thay bằng token mới.
- **“GraphQL luôn nhanh hơn REST.”** Demo hiện có dùng một request REST lấy danh sách và N request lấy lịch sử; một REST endpoint tổng hợp cũng có thể giảm số request. Một request GraphQL vẫn có thể tạo nhiều truy vấn DB.
- **“Số bytes trên màn hình là lưu lượng mạng đo chính xác.”** Code đang dùng `JSON.stringify(data).length`, là độ dài chuỗi JavaScript, chưa phải số byte UTF-8 trên mạng; phía REST còn chỉ tính response đầu. Nếu muốn so sánh định lượng, phải đo lại cùng phạm vi, cùng dữ liệu và nêu phương pháp.
- **“Có Helmet/HSTS tức là demo đang dùng HTTPS.”** Cấu hình header không tự cấp chứng chỉ hoặc mã hoá kết nối; URL chạy local hiện được mô tả bằng HTTP.
- **“Có `_links` là chứng minh hoàn toàn REST Level 3.”** Có minh hoạ hypermedia, nhưng client vẫn có URL và logic dựng sẵn. Diễn đạt mức áp dụng và giới hạn cụ thể, tránh tự xếp hạng tuyệt đối.
- **“Luôn chống được ghi đè dữ liệu cũ.”** Code chấp nhận request không có If-Match. Cơ chế từ chối cập nhật dựa trên bản client đã đọc cần client gửi điều kiện phù hợp.
- **“Mọi header If-Match đã tuân thủ đầy đủ RFC.”** Code hiện bỏ tiền tố `W/` khi so khớp; RFC yêu cầu so sánh mạnh với If-Match. Có thể mô tả đây là demo điều kiện phiên bản; không khẳng định kiểm chứng toàn bộ chuẩn HTTP.
- **“Chúng tôi từng gặp và sửa bug X.”** Dàn ý cũ có kể câu chuyện bug cache; chỉ nhận là trải nghiệm của nhóm khi thành viên xác nhận và có bằng chứng. Có thể giải thích thiết kế ETag theo vai trò qua code hiện tại mà không tự tạo lịch sử phát triển.

## 11. Lịch làm việc đến 07/11/2026

| Khoảng thời gian | Việc chính | Sản phẩm cần chốt |
|---|---|---|
| 21–23/10 | Hiểu REST và lần theo login/đọc/xuất kho | Sơ đồ luồng; kể lại được không nhìn code |
| 24–26/10 | Kiểm tra yêu cầu và thu thập bằng chứng | Dàn ý, danh sách nguồn, ảnh và bảng test |
| 27–30/10 | Viết báo cáo | Bản nháp đầy đủ, lý thuyết gắn với code |
| 31/10–02/11 | Chỉnh nội dung, nguồn và hình | Bản báo cáo để cả nhóm đọc chéo |
| 03–04/11 | Làm slide, speaker notes, chia phần | Bài nói 10–15 phút |
| 05/11 | Tập và quay video nếu yêu cầu giữ nguyên | Bản quay đủ người, âm thanh rõ |
| 06/11 | Kiểm tra Word/PDF/video/code và cách chạy | Bộ nộp hoàn chỉnh |
| 07/11 | Nộp trước giờ đóng hệ thống | Kiểm tra trạng thái nộp thành công |

Giờ nộp chính xác và thời lượng Q&A chưa được cung cấp. Kiểm tra trong hệ thống môn học; không suy ra giờ đóng chỉ từ ngày 07/11.

## 12. Bộ câu hỏi luyện phản biện

1. **Vì sao đề tài REST mà nhóm làm quản lý kho?** Quản lý kho cung cấp resource và nghiệp vụ để quan sát các nguyên lý REST bằng request thật.
2. **API có giống giao diện web không?** API là giao diện cho phần mềm; giao diện web là một client sử dụng API.
3. **Vì sao nhập/xuất là POST?** Mỗi thao tác tạo bản ghi nghiệp vụ mới tại collection stock-movements.
4. **401 khác 403 thế nào?** 401 khi thiếu thông tin xác thực hợp lệ; 403 khi request bị từ chối vì quyền truy cập, như viewer gọi thao tác staff.
5. **Vì sao không sửa quantity trực tiếp bằng PATCH?** Dự án yêu cầu mọi biến động tồn kho đi kèm lịch sử nhập/xuất.
6. **Transaction bảo vệ điều gì?** Cập nhật tồn kho và ghi lịch sử cùng thành công hoặc cùng bị huỷ.
7. **Vì sao DELETE idempotent dù trả hai mã khác nhau?** Hiệu ứng mong muốn trên resource giống nhau: resource không còn tồn tại.
8. **304 khác 412 thế nào?** 304 cho biết client có thể tái sử dụng representation đã lưu khi đọc có điều kiện; 412 báo điều kiện request không thoả, ví dụ phiên bản cập nhật đã cũ.
9. **POST bị gửi lại do mất mạng thì sao?** Với cùng Idempotency-Key và request phù hợp, demo phát lại kết quả đã lưu thay vì tạo thêm bản ghi. Cần nêu phạm vi demo, không khẳng định xử lý mọi sự cố phân tán.
10. **JWT khác OAuth thế nào?** JWT là định dạng token; OAuth là khuôn khổ uỷ quyền. Dự án hiện thực JWT và khảo sát OAuth.
11. **Tại sao chọn SQLite?** Tiện cài đặt và phù hợp phạm vi demo. Không có đo tải để khẳng định khả năng đáp ứng quy mô lớn.
12. **30 test đạt chứng minh được gì?** Các tình huống đã viết chạy đúng trong môi trường test; vẫn cần đánh giá thủ công, bảo mật và hiệu năng theo phạm vi khác nếu triển khai thật.

Bài tập đầu tiên: không nhìn code, giải thích trong 60–90 giây đường đi của request xuất kho và vì sao có thể trả 201, 401, 403, 409 hoặc 422. Sau đó mở code để đối chiếu từng bước và sửa phần mình giải thích chưa chính xác.

## 13. Nguồn nền tảng để trích dẫn

Các nguồn dưới đây phục vụ khái niệm và quy tắc chuẩn; kết luận về FreshStock phải đối chiếu với source code của nhóm.

- Roy T. Fielding, luận án, chương 5: [Representational State Transfer](https://roy.gbiv.com/pubs/dissertation/rest_arch_style.htm). Nguồn gốc các ràng buộc REST và stateless.
- IETF, [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), đặc biệt 9.2.1, 9.2.2 và 13.1.1. Dùng giải thích safe/idempotent và If-Match.
- IETF, [RFC 7519: JSON Web Token](https://www.rfc-editor.org/rfc/rfc7519.html). JWT và claims; cần phân biệt JWT ký và JWT mã hoá.

Khi trích dẫn, dùng một kiểu thống nhất theo mẫu khoa, ghi tác giả/tổ chức, tên, năm và URL. Diễn giải bằng lời của mình, liên hệ với ví dụ đã hiểu và kiểm chứng.
