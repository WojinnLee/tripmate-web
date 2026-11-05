<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-feedback -->

## Report Next.js feedback

The project owner enabled `experimental.agentFeedback`, authorizing this feedback pass. When enabled, `next dev` writes this block and restores it if removed. Commit `AGENTS.md` with your work to keep the tree clean.

During the current user request, retain anonymized facts as feedback candidates for meaningful or recurring Next.js issues:

- Crashes, hangs, OOMs, or unexpected slowness
- Incorrect behavior, output, errors, or diagnostics
- Missing, unclear, or conflicting documentation
- Unexpected CLI, codemod, Skill, or upgrade behavior and non-obvious workarounds

Continue the current user request without reporting immediately. Routine debugging is not feedback. Verify changes before retaining them as feedback candidates. Never retain code, logs, paths, URLs, secrets, personal information, or project-specific data.

Retain qualifying friction even if it is later fixed or worked around; record the final outcome during the reporting pass.

Before the final response, run one reporting pass. If candidates remain, from this file's directory run `npx --no-install next internal agent-feedback-instructions` once without piping or truncating its output. Follow its output or error guidance. If a network sandbox blocks it, retry with network access; if it still returns no output, continue normally.

## Quy tắc sử dụng icon cho TripMate

- Dùng lucide-react làm thư viện icon thống nhất.
- Chọn icon theo chức năng mà người dùng cần hiểu.
- Không dùng emoji thay cho icon giao diện.
- Không tự vẽ SVG khi thư viện đã có icon phù hợp.
- Không thêm icon chỉ để trang trí vào mọi tiêu đề hoặc nút.

Quy ước ý nghĩa:
- Khách sạn / nơi ở: BedDouble
- Nhà hàng / ăn uống: Utensils
- Điểm tham quan: MapPin
- Khám phá địa điểm: Compass
- Lịch trình di chuyển: Route
- Ngày đi / lịch đặt: CalendarDays
- Ngân sách: Wallet
- Đặt chỗ / vé: Ticket
- Yêu thích: Heart
- Thành viên chuyến đi: Users
- Trò chuyện nhóm: MessageCircle

Quy ước hình thức:
- Icon trong nút: 16–20 px.
- Icon điều hướng: 20–24 px.
- Dùng strokeWidth=2 và màu currentColor mặc định.
- Cùng chức năng phải dùng cùng icon trên mọi màn hình.
- Icon trang trí có aria-hidden.
- Nút chỉ có icon phải có aria-label mô tả hành động.

Trước khi hoàn tất:
- Kiểm tra tên icon thực sự tồn tại trong phiên bản đang cài.
- Xem giao diện đã render để kiểm tra kích thước, căn chỉnh.
- Nếu ý nghĩa khó hiểu, thêm nhãn chữ thay vì chỉ dùng icon.

<!-- END:nextjs-agent-feedback -->

## Icon implementation conventions

- Functional icon source of truth: `src/components/ui/icon.tsx` (`iconMap`, `Icon`, `IconName`). Use `<Icon name="..." />` instead of choosing a Lucide glyph per screen.
- Complete mapping: hotel→BedDouble, restaurant→Utensils, place/address/attraction→MapPin, explore→Compass, itinerary→Route, date→CalendarDays, budget→Wallet, booking→Ticket, favorite→Heart, members→Users, chat→MessageCircle, search→Search, filter→SlidersHorizontal, account→UserRound, notification→Bell, settings→Settings, edit→Pencil, delete→Trash2.
- Controls and inline icons default to 18px; navigation/account icons use 22px. Small carets and completion marks may use 16px. Always strokeWidth=2 and currentColor. Do not stretch or shrink SVGs in flex layouts.
- `Icon` is decorative (`aria-hidden`, not focusable). Its button/link must provide visible text or an action-specific aria-label. Do not add redundant icons to every heading or action.
- Keep brand logos, partner marks (including social sign-in marks), illustrations, and their existing colors separate and unchanged. No emoji as functional icons; no hand-drawn functional SVG when Lucide has the equivalent.
- Verify exports against installed lucide-react before adding new entries. Preserve existing hover/active/disabled behavior and 44px touch targets for icon-only controls.
