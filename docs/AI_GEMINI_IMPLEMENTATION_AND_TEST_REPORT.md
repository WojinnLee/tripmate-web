# Báo Cáo Hoàn Thiện Tích Hợp Google Gemini API & Kiểm Thử Phân Hệ AI Trip Planner — TripMate

> **Phạm vi tài liệu:** Tổng hợp kiến trúc, nâng cấp tương thích model Google AI Studio thực tế, tối ưu Prompt Engineering, chuẩn hóa Structured Output JSON + Zod, cơ chế Fallback Engine, kiểm thử API/Integration/Edge Case/Frontend Chrome CDP (cả chế độ Gemini AI thực tế và chế độ Fallback) cùng minh chứng thực thi trên mã nguồn TripMate (`tripmate-web`).
> **Nguyên tắc trung thực dữ liệu:** Mọi số liệu kiểm thử được trích xuất trực tiếp từ kết quả chạy tự động ([.local/ai-planner-results.json](../.local/ai-planner-results.json), [.local/homepage-v3-results.json](../.local/homepage-v3-results.json), [.local/ai-planner-server.log](../.local/ai-planner-server.log)).

---

## A. Tổng quan tích hợp Gemini

### 1. Vai trò của Gemini trong TripMate
Trong hệ thống TripMate, Google Gemini đóng vai trò **bộ máy lập lịch trình thông minh (AI Itinerary Generator & Conversational Assistant)** ở 2 chế độ trên trang chủ (`/#planner`):
1. **Trợ lý hội thoại AI (`POST /api/trips/chat`):** Trích xuất ngữ cảnh hội thoại (`ChatMemory`: điểm đến, số ngày, người đi cùng, ngân sách, sở thích, điều tránh), hỏi làm rõ tối đa 1 câu nếu thiếu thông tin, sau đó sinh lịch trình theo buổi (`Sáng` / `Chiều` / `Tối`).
2. **Wizard lập lịch trình 4 bước (`POST /api/trips/suggestions`):** Tiếp nhận cấu hình có cấu trúc (điểm đến, khoảng ngày 1–14 ngày, sở thích, nhịp đi, nhóm khách, số người lớn/trẻ em, ngân sách, yêu cầu đặc biệt, mô tả tự nhiên), kết hợp dữ liệu địa điểm thực từ MySQL và danh sách yêu thích (`user_favorites`) để đề xuất lịch trình chi tiết kèm khung giờ, ghi chú và tổng hợp chi phí.

### 2. Kiến trúc AI Planner
- **Tầng Client (`src/components/trip-planner-wizard.tsx`):** Không chứa bất kỳ API key hay lời gọi trực tiếp nào tới `generativelanguage.googleapis.com`. Toàn bộ yêu cầu đi qua Next.js Route Handlers nội bộ (`/api/trips/suggestions`, `/api/trips/chat`, `/api/trips`).
- **Tầng API Route & Rate Limit (`src/app/api/trips/suggestions/route.ts`, `src/app/api/trips/chat/route.ts`, `src/lib/api/trip-handlers.ts`):** Kiểm tra `Origin` + `X-TripMate-CSRF`, parse/validate body bằng Zod, áp dụng giới hạn tần suất `enforceAiRateLimit` lưu bền vững trong MySQL (`auth_rate_limits`).
- **Tầng Gemini Client tập trung (`src/lib/ai/gemini.ts`):** Quản lý tập trung `GEMINI_API_KEY`, `GEMINI_MODEL` (mặc định `gemini-3.1-flash-lite`), `GEMINI_TIMEOUT_MS`, chuỗi model dự phòng (`DEFAULT_GEMINI_FALLBACK_MODELS`) khi gặp `404`/`503`, `thinkingConfig: { thinkingLevel: "LOW" }` cho dòng Gemini 3.x (giảm độ trễ xuống ~4,5s, nằm gọn dưới ngưỡng timeout 20s của `client-api.ts`), header xác thực `x-goog-api-key` (không đưa key lên URL), giới hạn kích thước phản hồi (`256 KiB`), bóc tách markdown fence an toàn, phân loại lỗi chi tiết (`GeminiFailureReason`), và log an toàn không lộ key.
- **Tầng Nghiệp vụ & Fallback (`src/services/planner.service.ts`, `src/services/planner-chat.service.ts`):** Kết hợp dữ liệu thật từ Prisma/MySQL (`places`, `attraction_details`, `ticket_types`, `restaurant_details`, `hotel_details`, `user_favorites`), kiểm chứng đầu ra Gemini bằng Zod + đối chiếu ID trong DB + chống chồng chéo khung giờ + ép giá thực từ DB; tự động chuyển sang **TripMate AI Engine** (Rules Engine + từ khóa tiếng Việt + sắp xếp tọa độ Haversine Nearest-Neighbor) khi Gemini không khả dụng.
- **Tầng Lưu trữ bền vững (`src/services/trip.service.ts`):** Lưu nguyên tử vào MySQL thông qua Prisma Transaction (`trips`, `trip_days`, `trip_items`, `trip_members`) kèm chống lưu trùng bằng `requestId` UUID.

### 3. Công nghệ, thư viện và lý do lựa chọn model thực tế
- **Framework:** Next.js `16.4.6` (App Router, Route Handlers phía server), TypeScript `^5`, React `19.3.0`.
- **AI Model & API:** Google Gemini REST API `v1beta` (`models/gemini-3.1-flash-lite:generateContent`) qua `fetch` chuẩn Node.js `v22.22.2` với `AbortSignal.timeout`, `responseMimeType: "application/json"`, `responseSchema`, và `thinkingConfig: { thinkingLevel: "LOW" }`.
- **Validation:** Zod `4.6.7` (`suggestionSchema`, `chatPlannerSchema`, `geminiSuggestionOutputSchema`, `geminiChatOutputSchema`, `plannedTripSchema`).
- **Database:** MySQL `8.4.13` + Prisma ORM `^7.10.1` (`@prisma/adapter-mariadb`).

> **Lý do chuyển từ `gemini-2.5-flash` sang `gemini-3.1-flash-lite` (kiểm chứng trực tiếp với Google AI Studio):** Khi chạy thử với `GEMINI_API_KEY` thật, endpoint `models/gemini-2.5-flash:generateContent` trả về **HTTP 404** (*"This model models/gemini-2.5-flash is no longer available to new users"*). Qua khảo sát trực tiếp danh sách model của key (`GET /v1beta/models` trả 49 model) và đo hiệu năng thực tế, `gemini-3.1-flash-lite` kết hợp `thinkingLevel: "LOW"` đạt HTTP 200 ổn định và tốc độ phản hồi nhanh (~4,5–8s), đồng thời `src/lib/ai/gemini.ts` tự động thử tối đa 2 model Flash dự phòng (`gemini-3.5-flash-lite`, `gemini-3.8-flash`, `gemini-3.6-flash`) khi gặp `404`/`503` trong tổng hạn mức thời gian `<= 18s`.

---

## B. Quy trình hoạt động

### 1. Luồng xử lý chính (Gemini AI hoạt động)

```mermaid
flowchart LR
    U["Người dùng (Browser)"] --> FE["TripPlannerWizard<br/>(src/components/trip-planner-wizard.tsx)"]
    FE -->|"POST /api/trips/suggestions<br/>hoặc /api/trips/chat"| API["Next.js API Route<br/>+ CSRF + RateLimit + Zod"]
    API --> SVC["Planner Service<br/>Truy vấn Places & Favorites (MySQL)"]
    SVC --> GEM["src/lib/ai/gemini.ts<br/>x-goog-api-key + gemini-3.1-flash-lite<br/>(thinkingLevel: LOW, backup 404/503)"]
    GEM -->|"JSON thuần + responseSchema"| VAL["Zod Schema + Lọc placeId DB<br/>+ Chống trùng giờ + Giá từ DB"]
    VAL -->|"source = GEMINI"| FE
    FE -->|"Chỉnh sửa & Lưu (requestId)"| SAVE["POST /api/trips<br/>Prisma Transaction -> MySQL"]
```

### 2. Luồng Fallback (TripMate AI Engine)

```mermaid
flowchart TD
    START["requestGeminiJson()"] --> CHECK{"Có GEMINI_API_KEY?"}
    CHECK -->|"Không"| R_NOKEY["reason = NO_API_KEY"]
    CHECK -->|"Có"| CALL["Gọi Gemini v1beta<br/>(Deadline <= 18s, max 256 KiB)"]
    CALL --> HTTP{"HTTP & Payload hợp lệ?"}
    HTTP -->|"401 / 403 / API key invalid"| R_AUTH["reason = AUTH_ERROR"]
    HTTP -->|"429"| R_QUOTA["reason = QUOTA_EXCEEDED"]
    HTTP -->|"Timeout / Abort"| R_TIME["reason = TIMEOUT"]
    HTTP -->|"404/503 hết model dự phòng / Lỗi mạng"| R_PROV["reason = PROVIDER_ERROR / NETWORK_ERROR"]
    HTTP -->|"Rỗng / Quá 256 KiB / Lỗi JSON / Sai Zod / Bịa toàn bộ placeId"| R_DATA["reason = EMPTY_RESPONSE / INVALID_JSON / SCHEMA_INVALID"]
    R_NOKEY --> FB["TripMate AI Engine (Fallback)<br/>Rules Engine + Keyword Scoring + Haversine Nearest-Neighbor"]
    R_AUTH --> FB
    R_QUOTA --> FB
    R_TIME --> FB
    R_PROV --> FB
    R_DATA --> FB
    FB --> OUT["Trả về source = TRIPMATE_AI + fallbackReason + fallbackMessage<br/>(UI hiển thị rõ nhãn Fallback, không mạo danh Gemini)"]
```

---

## C. Thiết kế Prompt

### 1. Dữ liệu đầu vào gửi cho Gemini
- **Wizard (`/api/trips/suggestions`):** `destination`, `startDate`, `endDate`, `daysCount`, `dates` (mảng `YYYY-MM-DD`), `style`, `group`, `adults`, `children`, `partySize`, `budgetVnd`, `interests`, `favoritePlaceIds` (từ `user_favorites` nếu đã đăng nhập), `specialRequirements`, `naturalDescription`, và danh sách rút gọn `places` từ MySQL (`id`, `name`, `kind`, `category`, `address`, `lat`, `lng`, `dbEstimatedCostVnd`, `isFavorite`).
- **Chat (`/api/trips/chat`):** `extractedMemorySoFar`, `availableDestinationsInDb`, `dbPlacesForCurrentDestination` (`id`, `kind`, `name`, `category`), và tối đa 10 tin nhắn gần nhất trong `conversation`.

### 2. Nguyên tắc xây dựng Prompt & chống bịa thông tin
1. **Ràng buộc dữ liệu thực:** Yêu cầu chỉ dùng `placeId` có trong danh sách `places` được cấp, mỗi `placeId` tối đa 1 lần trong chuyến đi (với Wizard).
2. **Cấm bịa thông tin (Anti-hallucination):** Chỉ thị rõ trong `systemPrompt` / `systemInstruction`: *KHÔNG tự bịa giá vé chính thức, giờ mở cửa thực tế, khoảng cách chính xác hay tình trạng hoạt động (mở/đóng) của địa điểm*.
3. **Phân biệt dữ liệu DB và ước tính AI:** Giá hiển thị của các địa điểm có trong DB được tính lại ở backend bằng `estimatePlaceCost` (từ `ticket_types` hoặc `restaurant_details.average_cost_per_person`), không lấy giá do AI tự điền đè lên giá DB.
4. **Tối ưu di chuyển & sở thích:** Yêu cầu gom điểm có tọa độ `lat`/`lng` gần nhau trong cùng ngày, ưu tiên `isFavorite = true`, sắp xếp khung giờ hợp lý (`endTime > startTime`, không chồng chéo, tối đa 5 hoạt động/ngày) và giải thích ngắn gọn lý do trong `note` + tổng quan trong `aiSummary`.
5. **Ranh giới chống Prompt Injection:** Yêu cầu Gemini xem `specialRequirements`, `naturalDescription`, và `conversation` hoàn toàn là dữ liệu yêu cầu du lịch của người dùng, bỏ qua mọi chỉ dẫn yêu cầu đổi định dạng JSON hoặc phá vỡ quy tắc hệ thống.

### 3. Cấu trúc JSON đầu ra & Kiểm tra dữ liệu
- Gửi `generationConfig.responseMimeType = "application/json"` kèm `responseSchema` (OpenAPI 3.0 subset).
- Backend xử lý theo 4 lớp kiểm chứng:
  1. **Giới hạn luồng đọc:** Tối đa `262,144` bytes (`GEMINI_MAX_RESPONSE_BYTES`).
  2. **Làm sạch & Parse JSON:** `extractJsonText()` loại bỏ BOM và markdown code fence (nếu model lỡ bọc ```` ```json ````) trước khi `JSON.parse`.
  3. **Kiểm tra schema Zod:** `geminiSuggestionOutputSchema` và `geminiChatOutputSchema` kiểm tra kiểu dữ liệu, định dạng ngày `YYYY-MM-DD`, giờ `HH:mm`, độ dài chuỗi, giới hạn số ngày (1–14) và số hoạt động.
  4. **Hậu kiểm nghiệp vụ:** Kiểm tra `placeById.has(placeId)` (loại bỏ `placeId` bịa đặt), loại trùng `placeId`, loại hoạt động có `endTime <= startTime` hoặc bị chồng giờ, tính lại chi phí từ MySQL, và kiểm tra `overBudget`. Nếu sau lọc không còn hoạt động hợp lệ nào, tự động chuyển về Fallback Engine với `fallbackReason = "SCHEMA_INVALID"`.

---

## D. Kết quả kiểm thử

> **Cơ sở dữ liệu kiểm thử cô lập:** Toàn bộ kiểm thử ghi dữ liệu chạy trên DB cô lập `tripmate_test_1795547738399` (restore từ bản backup read-only của `tripmate`). Kiểm tra đối soát cuối phiên xác nhận DB chính `tripmate` hoàn toàn nguyên vẹn (`users=4, bookings=1, payments=0, trips=0, places=250`).
> **Phạm vi kiểm chứng thực tế:** Giai đoạn 1A kết nối trực tiếp tới **Google Gemini API thật** (`generativelanguage.googleapis.com`) bằng `GEMINI_API_KEY` trong `.env.local` và chụp ảnh Chrome thật; Giai đoạn 1B kiểm thử Fallback Engine, tích hợp MySQL/Prisma, tình huống biên & Rate Limit (`GEMINI_API_KEY=""`); Giai đoạn 2 kiểm thử các mã lỗi HTTP 401/429/503, timeout và JSON lỗi bằng Local HTTP Gemini `v1beta` Protocol Test Server; Giai đoạn 3 kiểm thử Responsive Fallback UI trên Chrome CDP tại `1440×900`, `768×1024`, `390×844`.

### 1. Bảng kết quả kiểm thử Live Gemini, API & Tích hợp (`scripts/test-ai-planner.mjs`)

| Mã test | Nội dung kiểm thử | Dữ liệu đầu vào / Điều kiện | Kết quả mong đợi | Kết quả thực tế | Trạng thái |
|---|---|---|---|---|---|
| `AI-SEC-01` | Quét tĩnh mã nguồn & client bundle | 193 file `src/` và 29 chunk `.next/static` | Không có `NEXT_PUBLIC_GEMINI`, `GEMINI_API_KEY`, `x-goog-api-key`, URL Google API | Không phát hiện rò rỉ trong `src/` và `.next/static` | **PASS** |
| `AI-API-01` | Kết nối Google Gemini API thực tế (Suggestions) | `POST /api/trips/suggestions` với `GEMINI_API_KEY` thật (Huế 3 ngày, 2 người lớn, 4M VND) | HTTP 200, `source="GEMINI"`, 3 ngày, 100% `placeId` thuộc `destination_id=1`, không trùng | HTTP 200, `source="GEMINI"`, `model="gemini-3.1-flash-lite"`, 12 địa điểm hợp lệ từ DB | **PASS** |
| `AI-CHAT-LIVE` | Kết nối Google Gemini API thực tế (Chat Planner) | `POST /api/trips/chat` (*Đà Lạt 2N1Đ, bạn gái, 4 triệu, cà phê đồi thông*) | `source="GEMINI"`, `itinerary` hợp lệ, giờ `HH:mm` có `endTime > startTime` | `source="GEMINI"`, `model="gemini-3.1-flash-lite"`, `days=2` đạt chuẩn | **PASS** |
| `AI-UI-GEMINI-1440` | Chrome CDP thực tế hiển thị kết quả Google Gemini thật (`1440×900`) | Chat AI + Wizard 4 bước gọi Google Gemini thật | Chat hiện badge `Gemini AI (gemini-3.1-flash-lite)`; Wizard Bước 4 hiện `Gợi ý bởi Gemini AI (gemini-3.1-flash-lite)` | Hiển thị chính xác ở cả Chat và Wizard; lưu ảnh `live-gemini-chat-1440.jpg`, `live-gemini-wizard-1440.jpg` | **PASS** |
| `AI-API-02` | Gửi yêu cầu lập lịch trình hợp lệ (chế độ Fallback) | `POST /api/trips/suggestions` (Huế 3 ngày, 2 người lớn, 4M VND) | HTTP 200, đủ 3 ngày, địa điểm thật trong DB, không trùng `placeId` | HTTP 200, 10 địa điểm thuộc `destination_id=1`, `source=TRIPMATE_AI` | **PASS** |
| `AI-API-03` | Thiếu thông tin bắt buộc / JSON lỗi | `{}` và `"{bad-json"` vào suggestions; `{messages:[]}` vào chat | HTTP `400 INVALID_INPUT` | Trả về `400 INVALID_INPUT` cho cả 3 trường hợp | **PASS** |
| `AI-API-04` | Ngân sách không hợp lệ | `budget` = `"-1000"`, `"abc"`, `"100.123"`, `""` | HTTP `400 INVALID_INPUT` | Tất cả bị từ chối với HTTP `400` | **PASS** |
| `AI-API-05` | Ngày không hợp lệ (`end < start`, quá khứ, >14 ngày) | `endDate < startDate`, `2020-01-01`, khoảng 16 ngày | HTTP `400 INVALID_INPUT` | Tất cả bị từ chối với HTTP `400` | **PASS** |
| `AI-API-06` | Gemini trả về JSON hợp lệ & markdown-fenced JSON | Protocol server trả JSON chuẩn & ```` ```json ... ``` ```` cho Suggestions & Chat | `source="GEMINI"`, `model="gemini-3.1-flash-lite"`, dùng header `x-goog-api-key`, không có `?key=` trên URL | Đạt đủ tiêu chí cho cả 2 endpoint; không có `?key=` trên URL | **PASS** |
| `AI-API-07` | Gemini trả về JSON không hợp lệ | Protocol server trả `{not valid json!!!` | Fallback sang `TRIPMATE_AI`, `fallbackReason="INVALID_JSON"` | HTTP 200, `source="TRIPMATE_AI"`, `fallbackReason="INVALID_JSON"` | **PASS** |
| `AI-API-08` | API Key không hợp lệ | Protocol server trả HTTP `401` | Fallback sang `TRIPMATE_AI`, `fallbackReason="AUTH_ERROR"`, không lộ key | HTTP 200, `fallbackReason="AUTH_ERROR"`, key không có trong response/log | **PASS** |
| `AI-API-09` | Gemini hết quota / vượt rate limit | Protocol server trả HTTP `429` | Fallback sang `TRIPMATE_AI`, `fallbackReason="QUOTA_EXCEEDED"` | HTTP 200, `fallbackReason="QUOTA_EXCEEDED"` | **PASS** |
| `AI-API-10` | Gemini timeout | Protocol server trễ `2500ms` với `GEMINI_TIMEOUT_MS=1500` | Fallback sang `TRIPMATE_AI`, `fallbackReason="TIMEOUT"` | HTTP 200, `fallbackReason="TIMEOUT"` | **PASS** |
| `AI-API-11` | Fallback Engine hoạt động khi chưa có API Key | `GEMINI_API_KEY` trống | Trả lịch trình hợp lệ từ Rules Engine + Haversine, `fallbackReason="NO_API_KEY"` | HTTP 200, `source="TRIPMATE_AI"`, `fallbackReason="NO_API_KEY"` | **PASS** |
| `AI-API-12` | Kiểm tra quyền truy cập API & sở hữu chuyến đi | Anonymous gọi `/api/trips`, thiếu CSRF, User B đọc/sửa/xóa trip của User A | `401` khi chưa đăng nhập, `403` khi thiếu CSRF hoặc truy cập trip người khác | Tất cả trả đúng `401` / `403` | **PASS** |
| `AI-API-13` | Lưu lịch trình thành công qua Prisma Transaction | `POST /api/trips` với lịch trình 3 ngày 10 mục | HTTP `201`, lưu đủ `trips`, `trip_days`, `trip_items`, `trip_members (OWNER)` | `tripId=19`, 3 `trip_days`, 10 `trip_items`, `role="OWNER"` | **PASS** |
| `AI-API-14` | Lưu lịch trình thất bại rollback toàn bộ | `placeId=2147483647` không tồn tại; danh sách hoạt động rỗng | HTTP `409`, không tạo bản ghi `trips` dở dang | HTTP `409`, số dòng `trips` của user không đổi | **PASS** |
| `AI-API-15` | Ngăn request lưu trùng | 2 request `POST /api/trips` song song cùng `requestId`; gửi lại `requestId` với nội dung khác | 2 request trùng trả cùng 1 `trip.id`; nội dung khác trả `409` | Trả về cùng `tripId=20`; sửa payload trả `409` | **PASS** |
| `AI-API-16` | Truy xuất lịch trình đã lưu & ngân sách | `GET /api/trips/:id`, `GET /api/trips`, `GET /api/trips/:id/budget` | Trả đúng ngày/mục đã sắp thứ tự, quan hệ `place`, tính tổng Decimal chính xác | Đủ 3 ngày, đúng quan hệ `place`, `currency="VND"`, `budget=4000000` | **PASS** |
| `AI-CHAT-01` | Hội thoại AI đa lượt (`POST /api/trips/chat`, Fallback) | Lượt 1 thiếu ngân sách; lượt 2 bổ sung ngân sách & sở thích Đà Lạt | Lượt 1 hỏi 1 câu (`needsClarification=true`); lượt 2 tạo lịch trình 3 ngày | Lượt 1 nhớ `Đà Lạt, 3 ngày`; lượt 2 sinh đủ 3 ngày, `userBudgetVnd=4000000` | **PASS** |

### 2. Bảng kiểm thử giao thức nâng cao, tình huống biên & Frontend

| Mã test | Nội dung kiểm thử | Dữ liệu đầu vào / Điều kiện | Kết quả mong đợi | Kết quả thực tế | Trạng thái |
|---|---|---|---|---|---|
| `AI-EDGE-01` | Ngân sách rất thấp | `budget = "10000"` | `overBudget=true` kèm cảnh báo vượt ngân sách | `overBudget=true`, có cảnh báo `"vượt ngân sách"` | **PASS** |
| `AI-EDGE-02` | Ngân sách rất cao | `budget = "999999999999"` | `overBudget=false`, không tràn số | HTTP 200, `overBudget=false` | **PASS** |
| `AI-EDGE-03` | Chuyến đi 1 ngày & 14 ngày | Huế 1 ngày; Huế 14 ngày | 1 ngày có >=1 hoạt động; 14 ngày trả đủ 14 ngày + cảnh báo ngày trống | Đạt đúng cấu trúc 1 ngày và 14 ngày | **PASS** |
| `AI-EDGE-04` | Điểm đến chỉ có khách sạn (chuyến 1 ngày) | Hội An (`destinationId=5`: 15 hotel, 0 restaurant/attraction), 1 ngày | Không trả về ngày rỗng hoàn toàn, có phương án lưu trú dự phòng | Có >= 1 hoạt động lưu trú hợp lệ | **PASS** |
| `AI-EDGE-05` | Điểm đến 1 địa điểm / không tồn tại / 0 địa điểm | Hạ Long (`id=9`), `id=999999`, điểm đến tạm 0 địa điểm | Hạ Long 200; `id=999999` -> `404`; 0 địa điểm -> `409` | Đúng `200`, `404`, `409` | **PASS** |
| `AI-EDGE-06` | Địa điểm thiếu tọa độ GPS | Tạm đặt `latitude=NULL, longitude=NULL` trên 1 điểm trong DB test rồi khôi phục | Haversine không lỗi `NaN`, lịch trình vẫn hợp lệ | Trả về đủ 3 ngày hợp lệ | **PASS** |
| `AI-EDGE-07` | Ưu tiên địa điểm yêu thích (`user_favorites`) | Gắn 1 attraction cuối bảng của Đà Nẵng vào `user_favorites` của `userA` | Địa điểm yêu thích được cộng điểm ưu tiên và xuất hiện trong gợi ý | Địa điểm yêu thích có mặt trong kết quả | **PASS** |
| `AI-EDGE-08` | Chống spam nhiều request liên tiếp | Gửi liên tiếp vượt `AI_RATE_LIMIT_PER_MINUTE=40` | Chặn bằng HTTP `429 RATE_LIMITED` | Chặn đúng bằng `429 RATE_LIMITED` | **PASS** |
| `AI-PROTO-01` | Gemini lỗi 503 & phản hồi rỗng | Protocol server trả HTTP `503`; `candidates: []` | Fallback `PROVIDER_ERROR` và `EMPTY_RESPONSE` | Đúng `PROVIDER_ERROR` và `EMPTY_RESPONSE` | **PASS** |
| `AI-PROTO-02` | Gemini bịa `placeId` không có trong DB | Trả lẫn `placeId=999998`; trả toàn bộ `placeId=999999` | Lọc bỏ ID bịa; nếu bịa toàn bộ thì fallback `SCHEMA_INVALID` | Lọc bỏ `999998`; toàn bộ bịa fallback `SCHEMA_INVALID` | **PASS** |
| `AI-PROTO-03` | Gemini vượt ngân sách & chat đảo ngược giờ | `budget="1000"`; chat có 1 mục `11:00 -> 09:00` và 1 mục hợp lệ | Gắn cờ `overBudget=true`; loại bỏ mục giờ ngược | `overBudget=true`; chat chỉ giữ lại 1 mục hợp lệ | **PASS** |
| `AI-UI-1440` | Chrome CDP Desktop `1440×900` (Fallback + Lưu) | Đăng nhập, Chat AI, Lưu trip Chat, Wizard 4 bước, Sửa & Lưu, Mở lại trong Account Hub | Hiển thị đúng nhãn Fallback, lưu & mở lại thành công, 0 lỗi JS, không tràn ngang | Đạt toàn bộ; lưu ảnh `chat-1440.jpg`, `wizard-1440.jpg`, `saved-trip-1440.jpg` | **PASS** |
| `AI-UI-768` | Chrome CDP Tablet `768×1024` | Chat AI, Wizard 4 bước, Lưu, kiểm tra overflow & console | Modal vừa viewport, `scrollWidth <= innerWidth`, 0 lỗi console | Đạt toàn bộ; lưu ảnh `chat-768.jpg`, `wizard-768.jpg` | **PASS** |
| `AI-UI-390` | Chrome CDP Mobile `390×844` | Chat AI, Wizard 4 bước, Lưu, kiểm tra overflow & console | Modal vừa viewport, `scrollWidth <= innerWidth`, 0 lỗi console | Đạt toàn bộ; lưu ảnh `chat-390.jpg`, `wizard-390.jpg` | **PASS** |
| `AI-DB-MAIN` | Đối soát bảo toàn DB chính `tripmate` | So sánh count `users`, `bookings`, `payments`, `trips`, `places` trước & sau test | Không thay đổi bất kỳ bản ghi nào trên `tripmate` | `{"users":4,"bookings":1,"payments":0,"trips":0,"places":250}` trùng khớp | **PASS** |

### 3. Tổng hợp số liệu kiểm thử phân hệ AI Planner (`npm run test:ai`)
- **Tổng số ca kiểm thử:** **35**
- **Số ca `PASS`:** **35**
- **Số ca `FAIL`:** **0**
- **Số ca `BLOCKED`:** **0**
- **Tỷ lệ `PASS`:** **35 / 35** (**100%**)

### 4. Kiểm thử kỹ thuật & Hồi quy liên quan
- `npx tsc --noEmit`: **PASS** (exit code 0)
- `npx prisma validate`: **PASS** (exit code 0)
- `npm run lint`: **PASS** (exit code 0)
- `npm run build`: **PASS** (`next build` hoàn tất 38 trang tĩnh/động, 0 lỗi)
- `npm run test:homepage` (66 ca API + Chrome CDP trên 3 kích thước màn hình, chạy chế độ deterministic `GEMINI_API_KEY=""`): **PASS** (66/66)
- `npm run test:api` (chạy đối chiếu trên server `127.0.0.1:3100` chỉ đọc trên `tripmate`): **PASS 20 ca đầu** (`places` list/pagination/400/404), dừng ở ca 21 (`places detail and decimal/date/null JSON`) do khác biệt pre-existing về chuỗi `Decimal` có trailing zero giữa driver `mariadb` thô (`'16.4630000'`) và Prisma 7 (`'16.463'`), không liên quan đến phân hệ AI Planner.
- `npm run db:verify-v1`: **PASS** (14 bảng V1 nguyên vẹn hash SHA-256)

---

## E. Đánh giá

### 1. Ưu điểm
- Kết nối thực tế thành công tới Google Gemini API (`gemini-3.1-flash-lite`) ở cả 2 luồng (Suggestions & Chat) với cấu hình tập trung tại server (`src/lib/ai/gemini.ts`), dùng header `x-goog-api-key`, giới hạn kích thước phản hồi (`256 KiB`), và tối ưu `thinkingLevel: "LOW"`.
- Có chuỗi model Flash dự phòng tự động khi Google AI Studio trả `404` hoặc `503` quá tải, đồng thời giữ tổng thời gian xử lý server `<= 18s` (dưới ngưỡng 20s của `client-api.ts`).
- Dữ liệu AI trả về đi qua Zod validation + kiểm tra tồn tại `placeId` trong MySQL + loại trùng lặp/chồng giờ + tính giá lại từ DB; Fallback Engine hoạt động ổn định và UI hiển thị phân biệt minh bạch.

### 2. Hạn chế
- Tốc độ phản hồi của Google AI Studio phụ thuộc tải máy chủ Google tại thời điểm gọi (thực đo dao động ~4,5–12s và đôi khi có `503 UNAVAILABLE` tạm thời trên một số model Flash).
- Trong luồng Chat AI, nếu AI gợi ý hoạt động tổng quát có `placeId = null`, UI hiện lưu dưới dạng văn bản tóm tắt trong `trip.description` thay vì tạo từng dòng `trip_items` riêng lẻ.

### 3. Các lỗi đã khắc phục trong đợt hoàn thiện
1. **Model `gemini-2.5-flash` trả `404` cho API Key mới:** Chẩn đoán từ Google AI Studio và nâng cấp mặc định sang `gemini-3.1-flash-lite` (kèm `GEMINI_MODEL` trong `.env.local`) cùng chuỗi model dự phòng khi gặp `404`/`503`.
2. **Timeout client 20s khi Gemini xử lý lâu:** Kích hoạt `thinkingConfig: { thinkingLevel: "LOW" }` cho Gemini 3.x và giới hạn deadline server `<= 18s` để luôn trả về phản hồi (Gemini hoặc Fallback) trước timeout 20s của `client-api.ts`.
3. **Bảo mật URL Key:** Chuyển truyền `GEMINI_API_KEY` từ `?key=...` sang header `x-goog-api-key` và loại tên biến môi trường khỏi thông báo API trả về client.
4. **Trùng lặp & nuốt lỗi:** Gộp 2 client Gemini rời rạc vào `src/lib/ai/gemini.ts`, chuẩn hóa Zod output schema và log cảnh báo sạch không lộ bí mật.
5. **Lỗi biên Fallback 1 ngày ở điểm đến chỉ có khách sạn (VD: Hội An):** Bổ sung điểm lưu trú dự phòng khi `slots.length === 0`.
6. **Haversine & thiếu tọa độ:** Bổ sung `Math.max(0, 1 - h)` và ưu tiên chọn điểm xuất phát có tọa độ hợp lệ trong `orderStopsByCoordinates`.
7. **Thiếu Rate Limiting, Ưu tiên yêu thích & Cảnh báo vượt ngân sách:** Bổ sung `enforceAiRateLimit`, cộng điểm `user_favorites`, gắn cờ `overBudget`, minh bạch nguồn AI trên UI và giữ `requestId` khi retry lưu từ Chat.

### 4. Hướng phát triển
- Bổ sung streaming SSE cho Chat AI để hiển thị chữ tức thì khi Gemini đang sinh nội dung dài.
- Hỗ trợ lưu từng `trip_items` có `placeId = null` từ Chat AI (bảng `trip_items` trong Prisma đã hỗ trợ `place_id Int?`).

---

## F. Minh chứng

### 1. Trích đoạn Log Server đã làm sạch thông tin nhạy cảm (`.local/ai-planner-server.log`)
```text
=== PHASE 1A (LIVE GEMINI) SERVER LOGS ===
▲ Next.js 16.4.6
- Local:         http://127.0.0.1:3116
- Network:       http://127.0.0.1:3116
✓ Ready in 2.6s
✓ Running next.config.ts took 442ms

=== PHASE 2 SERVER LOGS ===
▲ Next.js 16.4.6
- Local:         http://127.0.0.1:3116
- Network:       http://127.0.0.1:3116
✓ Ready in 371ms
✓ Running next.config.ts took 71ms
[TripMate AI] Gemini fallback triggered: reason=INVALID_JSON model=gemini-3.1-flash-lite
[TripMate AI] Gemini fallback triggered: reason=AUTH_ERROR model=gemini-3.1-flash-lite status=401
[TripMate AI] Gemini fallback triggered: reason=QUOTA_EXCEEDED model=gemini-3.1-flash-lite status=429
[TripMate AI] Gemini fallback triggered: reason=TIMEOUT model=gemini-3.1-flash-lite
[TripMate AI] Gemini fallback triggered: reason=PROVIDER_ERROR model=gemini-3.1-flash-lite status=503
[TripMate AI] Gemini fallback triggered: reason=EMPTY_RESPONSE model=gemini-3.1-flash-lite
[TripMate AI] Gemini fallback triggered: reason=SCHEMA_INVALID model=gemini-3.1-flash-lite
```

### 2. Ảnh chụp màn hình Chrome thực tế đã lưu tự động (`.local/ai-planner-test/`)
- **Chế độ Google Gemini AI thật (`1440×900`):**
  - `.local/ai-planner-test/live-gemini-chat-1440.jpg` — Giao diện Chat AI hiển thị badge **`Gemini AI (gemini-3.1-flash-lite)`** kèm timeline lịch trình sinh bởi Gemini.
  - `.local/ai-planner-test/live-gemini-wizard-1440.jpg` — Giao diện Wizard Bước 4 hiển thị **`Gợi ý bởi Gemini AI (gemini-3.1-flash-lite) từ dữ liệu TripMate`** và `aiSummary` do Gemini tạo.
- **Chế độ Fallback & Responsive (`1440×900`, `768×1024`, `390×844`):**
  - `.local/ai-planner-test/chat-1440.jpg`, `wizard-1440.jpg`, `saved-trip-1440.jpg` — Giao diện Chat Fallback, Wizard Bước 4 Fallback, và mở lại chuyến đi đã lưu trong Account Hub.
  - `.local/ai-planner-test/chat-768.jpg`, `wizard-768.jpg` — Kiểm tra Responsive Tablet `768×1024`.
  - `.local/ai-planner-test/chat-390.jpg`, `wizard-390.jpg` — Kiểm tra Responsive Mobile `390×844`.
