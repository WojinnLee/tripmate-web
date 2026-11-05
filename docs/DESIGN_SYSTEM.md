# TripMate Design System

## Direction and scope

Vietnamese, search-first travel discovery. Build only the global shell and homepage; keep booking, authentication, planner and administration screens for later work. No backend or database changes.

Research (2026-11-02): [Trip.com](https://www.trip.com/) separates utility navigation from service navigation; [Hotels](https://www.trip.com/hotels/) places destination, dates and party size before discovery. Its hotel search supports location, price, stars, amenities and reviews. The future TripMate booking journey is search → property → dated availability → contact details → server-confirmed booking. This phase implements catalog search only: dates/guests would imply availability filtering that the catalog endpoint does not support, so they are deliberately absent. Only hotel stars, name and region are exposed. No copied brand, banners or code.

Taste direction: `uneven-photographs`, seed 602160974. Adapt unequal photographic panels to a compact travel homepage. User requirements override the sheet's oversized type, desert imagery, scroll scenes and mandatory animation: Vietnamese locations, functional density and no decorative motion. The idea: TripMate's three real catalogs become three ways into the same Vietnamese journey. Live interaction: service and region search against existing GET APIs.

Inventory: TripMate name; Vietnamese language; VND-only backend; hotels, restaurants, attractions; nullable images; source-provided stars; reference prices distinct from bookings; location/name filters; existing availability per resource; no existing user-facing routes beyond home.

## Fixed tokens

CSS source of truth: `src/app/globals.css`. All screens inherit these roles; no automatic dark palette.

| Role | Value |
|---|---|
| Primary | #3264FF |
| Primary hover / accessible small links | #244ED6 |
| Background | #F5F7FA |
| Surface / on-primary | #FFFFFF |
| Text | #172B4D |
| Secondary text | #52627A |
| Border | #DEE5EF |
| Strong control border | #8795AA |
| Soft blue | #EDF2FF |
| Error | #B42318 |
| Photo scrim | rgba(9,25,47,.34) |
| Font | Inter, latin + Vietnamese, self-hosted through next/font |
| Weight | 400 body; 500 controls; 600 labels; 700 titles; 800 wordmark |
| Type sizes | 12, 14, 16, 18, 24, 32, 44px |
| Line height | 1.5 body; 1.15 display; 1.3 headings |
| Spacing | 4, 8, 12, 16, 24, 32, 48, 64px |
| Radius | 6px controls; 12px surfaces; 999px filter pills |
| Content width | 1200px |
| Gutters | 32px desktop/tablet; 20px mobile |
| Breakpoints | 1100px tablet; 640px mobile |
| Targets | At least 44px |
| Focus | 3px primary outline, 3px offset |
| Icons | Lucide, 18–24px, decorative icons hidden from AT |
| Motion | None required; hover color only; reduced-motion respected |

## Composition and copy deck

- Header: text-only TripMate wordmark without icon or trailing punctuation, Vietnamese/VND indicators, help anchor. Homepage V2 restores compact service/planner navigation as requested; the search panel retains service-specific search controls. Header language uses the 12px secondary-text token and a 15px globe icon.
- Hero: “Đi gần. Trải nghiệm xa.” / “Tìm nơi nghỉ, quán ngon và điểm khám phá cho chuyến đi Việt Nam của bạn.” One primary search action, white search surface over a Vietnamese landscape.
- Discovery: “Việt Nam, đi đâu tiếp?” Unequal destination photographs; editorial inspiration, no invented popularity or property counts.
- Catalog: “Tìm một nơi để bắt đầu” Actual API names, addresses and hotel classification; no fabricated ratings, prices, discount badges or stock.
- Help: “Trước khi bạn lên đường” explains catalog vs availability and supported services.
- Footer: useful existing homepage anchors, language/currency and editorial photo credit.

## Components and behavior

Buttons have primary, secondary and text treatments. Inputs always have persistent visible labels. Service navigation uses real links; search retains service/region/name/stars/page in the URL and supports browser history. Catalog provides loading, empty, error/retry and pagination states; failed pictures show a neutral image fallback. Requests are aborted on query change. Do not show review score without source and scale; this phase omits reviews entirely. Do not show reference/demo prices as bookable rates. No nonfunctional account or booking CTA.

Desktop search is one horizontal row; tablet wraps; mobile stacks and service navigation scrolls within its own rail. Discovery uses a 2:1:1 composition on desktop and a two-column composition on mobile. Header/footer remain shared server components; only search/results and image failure handling require client code.

Accessibility: Vietnamese document language, one h1, skip link, semantic landmarks, keyboard focus, labeled form controls, live status, native disclosure help, no hover-only content. Images have fixed geometry and appropriate alternative text. No JavaScript fallback explains search requirements without hiding the editorial homepage.

## Data contract

Read `/api/hotels`, `/api/restaurants`, `/api/attractions`; limit=4; `region`, `search`, `stars` (hotels only), `page`. Preserve nulls, do not infer zero prices. API errors are visible and retryable. Authentication and confirmed planner draft saves use same-origin cookies and X-TripMate-CSRF: 1. Destination editorial links filter by region and may honestly return no records.

## Quality gates

Run `npx tsc --noEmit`, `npm run lint`, `npm run build`; inspect production at 1440×900, 768×1024, 390×844. Verify image loading, overflow, keyboard access, service switching, URL/history, empty/error/retry and pagination. Record actual outcomes in `docs/FRONTEND_QA.md`.

Final review: see FRONTEND_QA.md. Neutral image scrim also uses `--scrim-dark: rgba(9,25,47,.8)`; gradients are limited to image legibility. Tablet search uses two equal columns, mobile one. Catalog address/locality uses 14px. Local photo credits are linked in the footer.


## Homepage V2 visual revision — 2026-11-03

User-supplied Trip.com and Vietnam Tourism screenshots guide composition, not branding. Keep Inter and all existing TripMate color tokens. Section headings stay 24px; card titles 15–16px; planner invitation 36px desktop / 30px mobile; wizard heading 24px / 18px. No promotional claims, prices or reviews are invented.

- Default homepage omits the duplicate four-item search result block. Results appear for submitted searches, region/name/star filters and pagination. Discovery requests 12 records per service once per mount; no duplicated default hotel request.
- Hotels: four-card horizontal row. Restaurants: compact thumbnail-and-text entries, two rows. Attractions: portrait imagery with a legibility scrim. All rails support native horizontal scrolling and keyboard focus; no redundant arrow controls.
- Remove source links from catalog and discovery cards. Preserve editorial photograph attribution in the footer. Long names/addresses wrap to two lines; native title reveals full text. Image failures retain neutral fallback text.
- Remove the repetitive three-item explanation strip; retain the FAQ.
- Planner invitation is a split copy/photograph panel between hotels and food. One primary CTA opens a native modal with three steps: destinations/dates, preferences/group/budget, review/explicit save. White grouped form surfaces mirror the reference hierarchy; blue marks selection. Persistent bottom actions and an internally scrolling body keep progression accessible on mobile.
- Planner destination choices are the same three editorial destinations featured on the homepage. They are saved as preferences, not invented place records. No AI itinerary is generated. The review explicitly states that AI is inactive and that saving does not book services.
- Validation: destination required, dates required and ordered, maximum 90 days, adults 1–100, children 0–100, optional nonnegative VND budget, description capped at 3500 characters. POST /api/trips occurs only on explicit confirmation; errors preserve input and successful submission disables another save.
- Mobile header keeps wordmark and account action on one row; Vietnamese/VND remain in the footer. Footer service links explicitly submit catalog searches.

## Header feedback update

The latest user feedback supersedes the V2 header navigation: remove the duplicate service row and Help action. Keep locale and person-icon account dropdown. The dropdown uses white surface, soft-blue identity header, 14px rows and 44px minimum targets. Replace place-name search with date inputs; hotel checkout is after check-in. Dates are URL preferences, not Catalog availability filters.

## Homepage V3 — behavior update, 2026-11-03

V3 supersedes earlier statements that auth/planning/availability are inactive. Keep the existing TripMate palette, Inter, Hạ Long hero, discovery rails and composition. Extend existing white dialogs for real email/password authentication, account read/update and four-step planning. Remove unimplemented social login actions. Search adds name, dates and quantity controls in wrapping rows; date-specific availability appears on four visible catalog cards, with at most two requests in flight. Missing prices and insufficient data are explicit; no booking CTA until the flow exists. Planner labels rule-based output “Gợi ý từ dữ liệu TripMate”, keeps unknown cost distinct from zero, and allows editing before atomic save. Native dialogs, visible labels, keyboard focus and 44px actions remain the interaction baseline. See HOMEPAGE_V3_REPORT.md for current limits and test evidence.
