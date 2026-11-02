# Homepage review — 2026-11-02

## Implemented scope

Design tokens, global header/navigation/footer and Vietnamese homepage. Inter and Lucide; original TripMate wordmark. Live read-only catalog search, service switching, name/region/hotel-star filtering, pagination, URL history, loading/error/retry/empty/image-failure states. No database, service, API route or booking mutation changes. No invented prices, review scores or booking inventory. Account, checkout and planner interfaces are intentionally outside this phase.

## Research and decisions

Reviewed local Next.js 16.4.4 docs for client/server components, CSS and fonts, plus API.md and BOOKING_RULES.md before implementation. Reference architecture: https://www.trip.com/ and https://www.trip.com/hotels/ (service navigation, destination-led search and discovery). Filter reference: https://us.trip.com/hotels?curr=USD&locale=en-US. Booking flow is reserved for a future property/availability/confirmation implementation; the current catalog cannot filter availability globally, so the homepage does not offer misleading date/guest controls.

Used design-taste-frontend, ui-ux-pro-max design-system search, vercel-react-best-practices and the latest https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md. Preserved the user's palette/Inter over the skill's suggested palette/type. Taste direction: uneven-photographs, seed 602160974. Adapted to functional booking density without decorative scroll scenes or animation. No redraws.

## Verification

- TypeScript: `npx tsc --noEmit`.
- ESLint: `npm run lint`. Initial repository-wide run incorrectly linted installed skill utilities; config now excludes installed skill folders, generated Prisma output and local QA artifacts. Application source remains covered.
- Production: `npm run build`; homepage prerendered, existing API routes remain dynamic.
- Browser: real headless Chrome, production server on port 3100, 1440×900 / 768×1024 / 390×844. Screenshot files and measured findings are in `.local/frontend-production/`.
- Interaction evidence: `.local/frontend-interactions.json`; live API load; region+stars form submission; restaurant tab removes hotel-only filter; no-results clear action; next page; browser Back; blocked API → error → unblock → retry recovery; keyboard skip link; FAQ disclosure; no uncaught browser exceptions.
- Sources: editorial images are stored locally and attributed with author, source and license in `public/images/travel/CREDITS.txt`, linked in footer. Hotel/restaurant/attraction images come from API and retain their source link. Missing remote images use a neutral fallback.

## Visual critique

ROUND 1

Seen in one second: Vietnamese landscape and the blue search action.
Idea: TripMate's three catalogs are three entry points into a Vietnamese journey.
Live thing: service, region, name and star search against actual catalog data.
Layout words by section: hero=panorama / search=horizontal form / destinations=unequal photo band / catalog=peer grid / help=disclosure list / footer=link columns.
Scores: design 7 · usability 7 · creativity 6 · content 8 → overall 6.9.
Caps applied: familiar travel-booking approach limits novelty; no decorative motion by explicit user preference.
Top three problems:
1. Tablet fold: star control became too narrow; replaced wrapping flex with a two-column search grid.
2. Desktop destination band: centered Da Nang crop missed the bridge; moved object-position toward the bridge.
3. Desktop catalog: address and locality were too small; raised both to 14px.

The first dev inspection caught stale CSS while the existing development process and production build coexisted. Production inspection loaded the correct CSS and Inter; all final screenshots use production.

## Intentional constraints

This is a homepage/catalog milestone, not a complete booking flow. Source links open external provider information in a labeled new tab. No claim of live inventory, discounts, platform reviews, customer support availability or online payment. External catalog images may become unavailable; the UI handles failure. Search requires JavaScript. Editorial destination links can honestly return no catalog records.

Taste's generic marketing lint flags functional row borders and a neutral photo scrim; these are documented inline exceptions for a dense booking UI and image readability. Browser inspection uses interface rules because this screen contains a working search/catalog; large hero typography and below-fold sections remain appropriate to a homepage. Strong input borders meet approximately 3:1 non-text contrast; they are controls, not decorative panel outlines.

## Final outcome

PASS: TypeScript, ESLint and production build (exit 0). PASS: all 12 interaction assertions rerun against the final production build. PASS: final browser inspector at 1440/768/390 — 0 FAIL, 4 WARN; all six fold/full-page screenshot sheets opened and reviewed. Final artifacts are in `.local/frontend-final/` (the earlier production folder preserves round 1).

ROUND 2

Seen in one second: travel photography, a clear headline and a blue search action.
Idea: three catalog services lead into Vietnamese destinations without fabricated commerce data.
Live thing: URL-backed search with API results and recovery states.
Layout words by section: hero=panorama / search=responsive form / destinations=unequal band / catalog=peer grid / help=disclosures / footer=columns.
Scores: design 7 · usability 8 · creativity 6 · content 8 → overall 7.2 (self-review, not independent evaluation).
Caps applied: familiar booking conventions limit creativity; motion omitted by user requirement.
Top three remaining tradeoffs:
1. Desktop catalog card height follows the longest real address; the source action stays aligned at the foot. Inspector panel-void warning is accepted for aligned actions.
2. Homepage sections extend below the fold; intentional for destination discovery rather than a single-screen dashboard.
3. Hero is 44px desktop / 32px mobile; intentional homepage hierarchy, with one desktop line and two mobile lines.
Strong control borders are retained for visibility. No unresolved overflow, broken images or text collisions were reported in the final default-homepage inspection. Default-font lint warning is intentional because Inter is explicitly required; outlined controls are appropriate for search and filtering.

## Header feedback revision

Removed the duplicate service-navigation row from the global header; the three service links remain in the search panel. Shared wordmark now reads TripMate without a compass icon or trailing full stop in both header and footer. Header locale now uses 12px secondary text (#52627A), weight 400, a 15px globe and a lighter currency weight.

Validation: ESLint, TypeScript and production build passed. Production browser checks at 1440×900, 768×1024 and 390×844 confirmed both wordmarks, absent duplicate navigation, three remaining search-service links, 12px locale text and no horizontal overflow. Screenshots in `.local/header-review/` were reviewed.

## Homepage V2 visual review — 2026-11-03

Scope: latest user feedback on repetition, typography/actions, planner layout, redundant rail arrows, and source links. References: three screenshots supplied by the user (Trip.com homepage and Vietnam Tourism planner steps). Existing TripMate palette, Inter and Hạ Long hero preserved.

Validation:
- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run build`: passed, including final CSS fallback adjustment.
- Real Chromium/CDP, production server on localhost:3100: 1440×1000, 768×1024, 390×844. No document horizontal overflow; all three native scrolling discovery rails work; default duplicate catalog absent; no Xem nguồn links.
- Planner: destination selection and date entry, next through all three steps, review display, required-date blocking, Escape dismissal verified. No runtime exceptions observed in the responsive interaction run.
- Region-filtered hotel catalog returns actual API cards. Search catalog pagination remains distinct from discovery scrolling.
- Reviewed screenshots and fixed restaurant cards inheriting column direction, mobile header wrapping, and oversized empty attraction photos. Actual unavailable photos show compact neutral fallback rather than fabricated place imagery.
- Screenshots: `.local/redesign/home-{1440,768,390}.jpg`, `planner-{1440,768,390}.jpg`, `preferences-{1440,768,390}.jpg`. Initial before capture was unusable because the previous production process referenced stale build assets; do not treat it as a valid visual baseline.

Limitations: no authenticated trip was created during testing, so successful authenticated persistence was not exercised. Explicit save uses the existing POST /api/trips contract with CSRF header; preferences are stored in description. Gemini is not connected, no AI itinerary or booking is generated. Availability/details/account feature expansion remains outside this visual revision. No schema, backend, database, commit or push changes.

## Header/account feedback revision

Removed duplicate header service navigation and header Help link. The rightmost person icon opens an anchored 300px account navigation panel with login/register/planner actions, or profile/logout for a real session. Supports Tab, ArrowDown entry, Escape, click outside and focus leaving the panel. Existing auth dialogs and APIs remain connected. No links to unbuilt account/booking pages were added.

Replaced the duplicate place-name input with service-specific native date inputs. Hotels require arrival/departure in chronological order; restaurants and attractions use a visit date. Dates persist in URL state only and are intentionally excluded from Catalog API filters. Availability remains unconfirmed.

Verified TypeScript, ESLint and production build; Chromium at 1440/768/390: menu positioning, Escape, login dialog launch, date fields and no horizontal overflow/runtime exceptions. Screenshots: .local/redesign/account-{1440,768,390}.jpg.

## Authentication presentation update

User requested UI only, based on the supplied email-first login reference. Added AuthEntry: centered heading, email field, disabled-until-valid email CTA, divider, Google/Apple/Facebook presentation buttons, and close icon. These entry buttons do not invoke login/register or OAuth; they explain that integration will be added later. Existing session lookup/profile/logout remain. Account trigger now highlights the entire person-and-chevron pill on hover, focus and open.

TypeScript, ESLint and production build passed. Reviewed real browser screenshots at 1440/768/390; dropdown, Escape, dialog launch and overflow checks passed. Screenshots: .local/redesign/auth-{1440,768,390}.jpg.
