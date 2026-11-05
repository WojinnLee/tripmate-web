# Báo cáo Homepage V3 — 03/11/2026

## Phạm vi và trạng thái

Giữ hero Hạ Long, Inter, TripMate Blue #3264FF, nền #F5F7FA, logo và ba dải discovery. Không xây lại homepage, không tạo trang chi tiết, không commit/push, không migration/reset. Mọi kiểm thử ghi dùng database test đã có, xác nhận tên database trước khi chạy; không tạo tài khoản/booking/trip test trong database chính. Snapshot các bảng crawler trên test trước/sau không đổi.

## Các file thay đổi

- `src/app/layout.tsx`: provider session dùng chung.
- `src/app/page.tsx`: FAQ đúng chức năng hiện tại.
- `src/app/globals.css`: form, account, availability, editor lịch trình; giữ token cũ.
- `src/components/auth-entry.tsx`: submit login/register thật, lỗi từng trường, loading, bỏ OAuth giả.
- `src/components/account-menu.tsx`: hồ sơ, bookings, trips, chi tiết lịch trình, overview ADMIN.
- `src/components/catalog.tsx`: bộ lọc, ngày, số lượng, lưu bản nhập theo tab và query tìm kiếm trên URL.
- `src/components/trip-planner-wizard.tsx`: bốn bước, gợi ý, chỉnh sửa, lưu.
- `src/components/session-provider.tsx` (mới): nhận diện session và cập nhật user dùng chung.
- `src/components/availability.tsx` (mới): hàng đợi hai request, trạng thái kết quả.
- `src/lib/client-api.ts` (mới): fetch JSON, CSRF, lỗi tiếng Việt, timeout.
- `src/lib/validations/planner.ts` (mới): strict schema đầu vào gợi ý và lịch trình.
- `src/services/planner.service.ts` (mới): lựa chọn địa điểm MySQL và lập lịch bằng quy tắc.
- `src/services/trip.service.ts`: lưu nguyên tử, chống lưu trùng, bảo toàn receipt.
- `src/lib/api/trip-handlers.ts`: nhận thêm itinerary, giữ body cũ tương thích.
- `src/app/api/trips/suggestions/route.ts` (mới): GET điểm đến / POST gợi ý.
- `src/app/api/users/me/route.ts`: bổ sung GET bằng handler session hiện có.
- `scripts/test-homepage-v3.mjs` (mới), `package.json`: test riêng homepage.
- `docs/API.md`, `docs/DESIGN_SYSTEM.md`, báo cáo này: hợp đồng và kết quả.
- `AGENTS.md`: Next dev tự thêm block agent-feedback, không phải thay đổi nghiệp vụ.

## Chức năng hoàn thành

1. **Authentication:** đăng ký email/password/họ tên, password 12–128 theo backend; login, refresh session, logout; lỗi dưới trường, lỗi API tiếng Việt, khóa submit. Register chuyển sang login, không giả định có cookie. Không lưu token/password trong localStorage, không gửi role/status. Backend tiếp tục quản lý HttpOnly, Origin, CSRF.
2. **Account:** initials avatar, tên/email, xem/sửa tên và điện thoại; danh sách booking phân trang và payment status tách biệt; danh sách trip và xem hoạt động. Loading/empty/error/retry. USER không thấy ADMIN. ADMIN mở overview API thật trong dialog, chưa có màn hình CRUD quản trị. Hỗ trợ ArrowDown, Tab, Escape, click ngoài và native modal focus.
3. **Search:** tên/điểm đến; khách sạn có check-in/out, phòng, người lớn, trẻ em, sao; nhà hàng có ngày/giờ bắt đầu/kết thúc/số khách; tham quan có ngày/số vé. Kiểm tra ngày quá khứ, tối đa 31 đêm khách sạn, thứ tự giờ, min/max số lượng. API Catalog vẫn chỉ lọc danh mục; availability riêng cho tối đa bốn kết quả đang hiển thị, hai request đồng thời. Gọi hotel/restaurant/attraction availability và attraction tickets. Không có nút đặt dịch vụ giả.
4. **Wizard:** đủ bốn bước; một destination ID thật, 1–14 ngày; sở thích, nhịp đi, nhóm; người lớn/trẻ em/ngân sách/yêu cầu/mô tả; lịch từng ngày, sửa tên/giờ/ghi chú/dự toán, bỏ địa điểm, lên/xuống. Quay lại không mất nội dung hoặc chỉnh sửa khi đầu vào không đổi. Đăng nhập trực tiếp khi cần lưu, không mất lịch trình. Có thể lập chuyến đi mới sau khi lưu.
5. **MySQL Suggestions:** tối đa 40 places mỗi loại; dùng destination và category thật, không tự tạo địa điểm, tọa độ, giờ mở cửa hoặc khoảng cách. Ưu tiên category phù hợp sở thích; số điểm/ngày theo nhịp đi; tie-break theo giá vé cấu hình/ngân sách. Không trùng địa điểm. Thiếu dữ liệu để trống và cảnh báo.
6. **Chi phí:** lấy cấu hình vé ACTIVE/VND khi có, ghi rõ loại vé và giả định số lượng; hoặc người dùng nhập. Không dùng giá tham khảo crawler làm booking. Hiển thị phần tổng đã có dự toán, số mục thiếu giá, so sánh ngân sách có điều kiện. Tiền ăn/phòng/di chuyển chưa tự tính.
7. **Lưu trip:** POST `/api/trips` kiểm tra ID/ngày/giờ/tiền; transaction tạo trip, OWNER, ngày, hoạt động. Cùng request đồng thời chỉ một trip. Retry body khác trả 409. Không giữ tồn hoặc thanh toán.
8. **Nội dung homepage:** giữ discovery và CTA, chọn điểm đến thật trong planner; FAQ giải thích availability, lịch trình, giới hạn giá. Không thêm section chi phí thương mại vì chưa đủ dữ liệu.

## Gemini và OAuth

Không có `GEMINI_API_KEY` hoặc `GOOGLE_API_KEY` trong cấu hình đã kiểm tra; không có lời gọi Gemini, không có nhãn “AI gợi ý”. Mọi kết quả ghi **Gợi ý từ dữ liệu TripMate**. Mô tả tự nhiên được lưu, chưa được tự diễn giải. Muốn tích hợp sau cần key server, model được chọn, API chính thức, structured output, timeout/fallback, validation against candidate IDs và ngày/tiền trước khi trả/lưu.

Backend không có OAuth Google/Facebook/Apple; đã bỏ nút giả. Tích hợp sau cần đăng ký OAuth client, redirect URI, state/PKCE, callback server, chính sách liên kết email/provider và tạo session HttpOnly theo cơ chế hiện có. Không sử dụng password endpoint để giả OAuth.

## Kiểm thử

- `npx tsc --noEmit`, `npm run lint`, `npm run build`: đã chạy và PASS.
- `npm run test:business`: 92 kiểm tra nghiệp vụ PASS, 0 FAIL/NOT RUN; bao gồm 112 kiểm tra Catalog PASS.
- Regression gồm availability có chỗ/thiếu giá/hết chỗ, lịch/sức chứa bàn, vé, quyền, CSRF, session, race/rollback, payment PENDING/PAID, trips và ngân sách.
- `npm run test:homepage`: 47 kiểm tra được đánh dấu PASS; test chạy production server riêng bằng `testEnvironment()` và xác nhận database test. Kết quả máy đọc ở `.local/homepage-v3-results.json` (có cờ completed); ảnh `.local/homepage-v3/`.
- Browser Chrome/CDP: 1440×900, 768×1024, 390×844. Login, refresh, logout, trips, bốn bước, mô tả, sửa dự toán/tên, bỏ và đổi thứ tự, quay lại giữ chỉnh sửa, lưu thật, tìm kiếm ba tab, giới hạn request <=2, không tràn ngang, không lỗi JavaScript.
- Desktop bổ sung: đăng ký qua UI, inline validation, email trùng, sai mật khẩu, sửa hồ sơ, booking empty state, ADMIN visibility, ArrowDown/Escape.
- API mới: ID thuộc destination thật, không lặp place; lưu đồng thời cùng request trả cùng trip; đổi description vẫn giữ chống trùng; ID sai và thiếu ngày bị từ chối, không thêm trip dở.
- Taste inspector: không PASS; script bị lỗi nội bộ `p.children is not iterable` trong probe. Đã rà ảnh và dùng browser/CDP kiểm tra layout, modal, keyboard, overflow, console độc lập. Không sửa phong cách homepage để chiều theo tool.
- Hai lỗi bắt được trong quá trình kiểm thử và đã sửa: render ngày hiện tại khi prerender Next Cache Components; `/api/users/me` thiếu GET.

## Giới hạn còn lại và bước tiếp theo

- Không có Gemini hoặc OAuth thật; không tự diễn giải mô tả tự nhiên.
- Hotel availability chưa xác nhận sức chứa theo số người lớn/trẻ em; UI nói rõ. Availability là ảnh chụp tại thời điểm xem, chưa giữ chỗ.
- Không tối ưu tuyến đường vì dữ liệu tọa độ/giờ mở cửa chưa đủ. Category chưa mô tả được toàn bộ sở thích.
- Giá cấu hình có thể là dữ liệu demo đồ án, chưa phải báo giá nhà cung cấp. Không đủ giá thì không kết luận ngân sách đủ.
- Planner giới hạn 14 ngày để kiểm soát số hoạt động/body; API trip cũ vẫn tối đa 90 ngày.
- Không đổi schema: receipt idempotency nằm ở dòng đầu description, được bảo toàn khi PATCH; khi xóa trip thì receipt cũng mất. Đề xuất bảng idempotency riêng ở phase có quyền migration. Chi phí thiếu được ghi 0 kèm note vì cột hiện không nullable; không hiểu 0 là miễn phí.
- Bản nhập được giữ khi chuyển bước/tab, không cam kết khôi phục sau refresh toàn trang; bản đã lưu có thể xem trong account.
- Bước tiếp theo: bổ sung cấu hình giá/tồn và dữ liệu sức chứa có nguồn; hoàn thiện luồng booking; sau đó tích hợp Gemini server với test contract và fallback. Không mở rộng tự động ngoài scope này.

## Điều chỉnh giao diện email-first — 03/11/2026

Yêu cầu mới thay thế phần giao diện Auth mô tả ở trên: bỏ ô tìm theo tên địa điểm, bỏ dropdown chưa đăng nhập và màn hình đăng ký riêng. Header chưa đăng nhập là nút xanh chữ trắng “Đăng nhập / Đăng ký”; đăng nhập xong hiển thị icon tài khoản và menu quản lý hiện có.

Dialog chung theo mẫu: email → kiểm tra server → mật khẩu đăng nhập nếu email đã tồn tại, hoặc mật khẩu mới/họ tên ngay bên dưới nếu chưa có. Họ tên vẫn bắt buộc theo Backend. Sau đăng ký thành công, cùng dialog chuyển sang đăng nhập; không giả định đã có session. Đổi email sẽ quay về bước kiểm tra và xóa password.

Thêm POST `/api/auth/email`: strict email, cùng Origin/CSRF, trả duy nhất `{exists:boolean}`; rate limit DB 300 lượt toàn cục và 20 lượt/email trong cửa sổ mặc định 15 phút. Việc phân biệt email có tồn tại là hành vi được yêu cầu; không trả thông tin hồ sơ hoặc trạng thái tài khoản.

Google/Apple/Facebook chỉ là nút giao diện, bấm hiện thông báo chưa hỗ trợ; không gọi OAuth giả. Không sao chép nội dung thưởng thành viên hoặc điều khoản Trip.com.

Kiểm thử lại: build, lint, TypeScript PASS; bộ Homepage cập nhật 49 PASS trên database test, gồm đăng ký inline và email-first ở 1440/768/390px. Ảnh dialog desktop/mobile: `.local/homepage-v3/email-first-1440.jpg`, `.local/homepage-v3/email-first-390.jpg`.

### Cập nhật bước mời đăng ký

Email mới sau “Tiếp tục với Email” chỉ hiện “Bạn chưa đăng ký tài khoản với email này” và nút “Đăng ký tại đây”, chưa hiện mật khẩu. Bấm nút mới chuyển sang box Đăng Ký trong cùng dialog (giữ email và cả ba nút mạng xã hội). Email tồn tại hiện ô mật khẩu đăng nhập. Box đăng ký có nút quay lại đăng nhập. Bộ kiểm thử browser bổ sung kiểm tra thao tác đăng ký chủ động và giữ các nút mạng xã hội.

### Thiết kế lại box đăng ký gọn

Áp dụng hướng dẫn Taste/UI UX Pro Max trong phạm vi dialog, giữ brand: nền trắng, tiêu đề căn trái, bỏ dải lợi ích/footer lặp, padding 32px, input 48px và nút 44px, khoảng cách giữa social buttons 8px. Giữ ba nút mạng xã hội. Bỏ field Họ và tên khỏi đăng ký; schema register mặc định `fullName` là “Thành viên TripMate” khi không gửi, vẫn validation tên nếu có gửi và vẫn whitelist chặt các trường. Hồ sơ cho phép cập nhật tên sau. Script tạo ADMIN vẫn yêu cầu ADMIN_NAME riêng. Không migration hoặc sửa user đã tồn tại. Kiểm thử đăng ký không có fullName trên database test và kiểm tra box không cần cuộn ở 1440/768/390px.

### Dropdown tìm kiếm đồng bộ

Thay datalist điểm đến hardcode và select hạng sao của trình duyệt bằng combobox/listbox dùng chung (`src/components/search-choices.tsx`). Điểm đến tải qua GET `/api/destinations?service=hotels|restaurants|attractions`, chỉ trả destination có places tương ứng loại dịch vụ, tối đa 100, không ghi database. Gõ tìm không dấu, loading/error/retry/empty, chọn chuột/phím mũi tên/Enter/Escape, giữ draft và giá trị FormData cho query hiện tại. Hạng sao dùng cùng panel, chọn đơn và có checkmark. Panel tự mở lên trên khi thiếu chỗ, giới hạn chiều cao để không tràn viewport. Đã kiểm tra thực tế 3 dịch vụ ở 1440px và 390px; chọn hạng sao bằng bàn phím, Escape, giữ giá trị khi đổi tab. Lint/typecheck/build PASS.
