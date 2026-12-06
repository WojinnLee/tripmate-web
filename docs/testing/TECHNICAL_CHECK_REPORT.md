# BÁO CÁO KIỂM TRA KỸ THUẬT & CHẤT LƯỢNG CODE (TECHNICAL CHECK REPORT)

**Dự án:** `tripmate-web` (`d:\Projects\TripMate\tripmate-web`)  
**Môi trường thực thi:** Windows, Node.js `v22.22.2`, npm `10.9.7`, Next.js `16.4.6` (Turbopack), React `19.3.0`, Prisma `7.10.1`, MySQL `8.4.13`

---

## 1. Kiểm tra tĩnh, Schema, Build & Bảo mật phụ thuộc

| Kiểm tra | Lệnh thực thi | Kết quả trước sửa | Kết quả sau sửa `BUG-001` | Ghi chú |
|---|---|---|---|---|
| **TypeScript** | `npx tsc --noEmit` | **PASS (exit 0)** | **PASS (exit 0)** | Không có lỗi type |
| **ESLint** | `npm run lint` | **PASS (exit 0)** | **PASS (exit 0)** | Không có lỗi/warning chặn build |
| **Prisma Validate** | `npx prisma validate` | **PASS (exit 0)** | **PASS (exit 0)** | `schema.prisma` hợp lệ (42 bảng) |
| **Production Build** | `npm run build` | **PASS (exit 0)** | **PASS (exit 0)** | Biên dịch thành công 38 trang & toàn bộ API routes |
| **Migration Replay** | `npm run test:migrations` | **FAIL (exit 1)** | Chưa chạy lại (không sửa schema) | Lệch migration `user_favorites`, `place_reviews`, `user_oauth_accounts` & cột `users` (`BUG-002`) |
| **NPM Audit** | `npm audit --omit=dev --audit-level=moderate` | **FAIL (exit 1)** | Chưa đổi dependency | 3 lỗ hổng High trong `effect <=3.22.0` qua chuỗi Prisma CLI (`BUG-004`) |

---

## 2. Kết quả chạy các bộ kiểm thử tự động trong dự án

| Script | Lệnh chạy | Kết quả thực tế |
|---|---|---|
| `test:disconnect` | `npm run test:disconnect` | **10 PASS, 0 FAIL, 0 NOT RUN** (`DISCONNECT_EXIT=0`) |
| `test:homepage` | `npm run test:homepage` | **PASS** (toàn bộ 66 bước kiểm tra API + Chrome 1440/768/390 + crawler tables unchanged, `HOMEPAGE_EXIT=0`) |
| `test:ai` | `npm run test:ai` | **35 PASS, 0 FAIL, 0 BLOCKED** (Gemini live `gemini-3.1-flash-lite` + local protocol mock + fallback + Chrome 1440/768/390 + main DB untouched, `AI_EXIT=0`) |
| `test:api` | `API_BASE_URL=http://localhost:3100 node scripts/with-test-db.mjs node scripts/test-api.mjs` | **20 PASS, 1 FAIL** (dừng ở test #21 do so sánh chuỗi `'16.463'` vs `'16.4630000'`, `BUG-005`) |
| `test:business` | `npm run test:business` | **45 PASS, 1 FAIL** (dừng ở test #46 do giá vé DB `40000` vs `100000`, `BUG-005`) |
| `test:booking` | `npm run test:booking` | **ERROR ở setup** (yêu cầu nhà hàng chưa có lịch, nhưng cả 100 nhà hàng đã có lịch, `BUG-005`) |
| `test:payment` | `npm run test:payment` | **ERROR ở setup** (yêu cầu nhà hàng chưa có lịch, `BUG-005`) |
| `qa-api-security.mjs` | `node "...\scratch\qa-api-security.mjs"` | **Trước sửa `BUG-001`:** 18 PASS, 1 FAIL (`QA-A04`)<br>**Sau sửa `BUG-001`:** **19 PASS, 0 FAIL** |
| `qa-ui-responsive.mjs` | `node "...\scratch\qa-ui-responsive.mjs"` | **19 PASS, 0 FAIL** (27 ảnh PNG chụp thành công) |

---

## 3. Kiểm chứng toàn vẹn Database chính (`tripmate`)

1. **Trước khi kiểm thử:** Đã chụp snapshot SHA-256 toàn bộ 42 bảng của database `tripmate` và chạy `npm run db:verify-v1`.
2. **Sau khi kết thúc mọi kiểm thử (bao gồm sau lần build và regression cuối):**
   - `npm run db:verify-v1` -> `V1 verified: 14 tables, all row counts and SHA-256 content hashes unchanged.`
   - Đối chiếu toàn bộ 42 bảng giữa snapshot trước và sau -> `MAIN_DB_INTEGRITY={"tablesChecked":42,"diffs":[]}` (**0 bảng bị thay đổi**).
3. **Kiểm tra tiến trình nền:** Kiểm tra các cổng `3100, 3110, 3115, 3116, 3118, 3120, 3121` sau khi chạy xong -> không còn server test nào bị treo chạy ngầm.

---

## 4. Ghi chú về công cụ kiểm thử còn thiếu / cần bổ sung

- Dự án hiện sử dụng các script Node ESM tự viết (`node:assert/strict` + `cdp.mjs`), chưa tích hợp framework unit test/coverage chuyên dụng (như Vitest hoặc Playwright). Trong báo cáo đồ án có thể đề xuất tích hợp Vitest cho unit test service layer và chuẩn hóa fixture cho `test:booking` / `test:payment` để chạy CI tự động 100%.
