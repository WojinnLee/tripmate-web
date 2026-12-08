"use client";
import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import { CatLoader } from "@/components/ui/cat-loader";
import { useMinLoading } from "@/components/ui/min-loading";
import { api, messageOf, todayVN, RequestError } from "@/lib/client-api";
import type {
  ChatItinerary,
  ChatMemory,
  ChatPlannerResponse,
  Suggestion,
  SuggestionItem,
} from "@/lib/validations/planner";
import type { TravelPreferences } from "@/lib/validations/personalization";
import { useSession } from "./session-provider";
import { AuthEntry } from "./auth-entry";
import "./trip-planner-wizard.css";

const interestsList = [
  "Ẩm thực",
  "Biển",
  "Thiên nhiên",
  "Văn hóa",
  "Lịch sử",
  "Nghỉ dưỡng",
] as const;

const steps = ["Điểm đến", "Phong cách", "Ngân sách", "Lịch trình"];

const COMMAND_PILLS = [
  {
    emoji: "🌲",
    label: "Đà Lạt 3N2Đ",
    prompt:
      "Tôi muốn đi Đà Lạt 3 ngày 2 đêm cùng bạn gái, ngân sách khoảng 4 triệu, thích quán cà phê view hoàng hôn đồi thông, ăn lẩu gà lá é và không thích chỗ quá đông đúc",
  },
  {
    emoji: "🌊",
    label: "Đà Nẵng Biển",
    prompt:
      "Tôi muốn đi Đà Nẵng 3 ngày 2 đêm cùng cặp đôi, ngân sách 5 triệu, thích biển đẹp và ẩm thực địa phương",
  },
  {
    emoji: "🌸",
    label: "Sapa Săn Mây",
    prompt:
      "Tôi muốn đi Sa Pa 3 ngày 2 đêm cùng bạn gái, ngân sách 4.5 triệu, thích săn mây buổi sớm và không gian yên tĩnh",
  },
  {
    emoji: "🏯",
    label: "Huế Di Sản",
    prompt:
      "Tôi muốn đi Huế 2 ngày 1 đêm cuối tuần, ngân sách 3 triệu, thích di tích văn hóa và nơi yên tĩnh",
  },
];

type TurnRecord = {
  id: string;
  userPrompt: string;
  reply: string;
  source: "GEMINI" | "TRIPMATE_AI";
  model?: string | null;
  fallbackMessage?: string | null;
  needsClarification: boolean;
  itinerary: ChatItinerary | null;
};

const EMPTY_MEMORY: ChatMemory = {
  destinationName: null,
  destinationId: null,
  days: null,
  companions: null,
  budgetVnd: null,
  preferences: [],
  dislikes: [],
};

function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString("vi-VN")} ₫`;
}

function addDaysIso(baseIso: string, delta: number): string {
  const ms = Date.parse(baseIso);
  if (!Number.isFinite(ms)) return baseIso;
  return new Date(ms + delta * 86400000).toISOString().slice(0, 10);
}

function serviceSegmentOf(kind: "HOTEL" | "RESTAURANT" | "ATTRACTION"): string {
  if (kind === "HOTEL") return "hotels";
  if (kind === "RESTAURANT") return "restaurants";
  return "attractions";
}

function periodEmoji(period: "Sáng" | "Chiều" | "Tối"): string {
  if (period === "Sáng") return "🌅";
  if (period === "Chiều") return "🌇";
  return "🌙";
}

const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function normalizeItemTimes(
  start: string,
  end: string,
): { startTime: string; endTime: string } {
  const startTime = HHMM_RE.test(start) ? start : "08:00";
  let endTime = HHMM_RE.test(end) ? end : "23:59";
  if (endTime <= startTime) {
    const [h, m] = startTime.split(":").map(Number);
    const nextMinutes = Math.min(23 * 60 + 59, h * 60 + m + 90);
    const nh = String(Math.floor(nextMinutes / 60)).padStart(2, "0");
    const nm = String(nextMinutes % 60).padStart(2, "0");
    endTime = `${nh}:${nm}`;
    if (endTime <= startTime) {
      return { startTime: "22:30", endTime: "23:59" };
    }
  }
  return { startTime, endTime };
}

function RichInlineText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((part, idx) =>
        part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
          <strong key={idx}>{part.slice(2, -2)}</strong>
        ) : (
          <Fragment key={idx}>{part}</Fragment>
        ),
      )}
    </>
  );
}

function ItineraryTimeline({
  itinerary,
  saving,
  savedTripId,
  versionBadge,
  onSave,
}: {
  itinerary: ChatItinerary;
  saving: boolean;
  savedTripId: number | null;
  versionBadge?: string;
  onSave: (itinerary: ChatItinerary) => void;
}) {
  const [selectedDay, setSelectedDay] = useState<number | "ALL">(0);
  const visibleDays =
    selectedDay === "ALL"
      ? itinerary.days
      : [itinerary.days[selectedDay] ?? itinerary.days[0]].filter(Boolean);

  return (
    <div className="cmd-itinerary-wrap">
      <div className="cmd-itin-head">
        <div>
          <div className="cmd-itin-title-row">
            <span className="cmd-itin-title">
              {itinerary.destinationName} · {itinerary.daysCount} ngày
            </span>
            {versionBadge ? (
              <span className="cmd-itin-version-pill is-latest">
                {versionBadge}
              </span>
            ) : null}
          </div>
          <small className="cmd-itin-meta">
            Dành cho {itinerary.companions}
          </small>
        </div>
        <div
          className={`cmd-budget-badge ${itinerary.withinBudget ? "is-within" : "is-over"}`}
        >
          Dự kiến: {formatVnd(itinerary.totalEstimatedVnd)}
        </div>
      </div>

      <div className="cmd-day-tabs" role="tablist" aria-label="Chọn ngày xem">
        {itinerary.days.map((d, idx) => (
          <button
            key={d.dayNumber}
            type="button"
            role="tab"
            aria-selected={selectedDay === idx}
            className={selectedDay === idx ? "is-active" : ""}
            onClick={() => setSelectedDay(idx)}
          >
            {d.label}
          </button>
        ))}
        {itinerary.days.length > 1 && (
          <button
            type="button"
            role="tab"
            aria-selected={selectedDay === "ALL"}
            className={selectedDay === "ALL" ? "is-active" : ""}
            onClick={() => setSelectedDay("ALL")}
          >
            Xem tất cả
          </button>
        )}
      </div>

      <div className="cmd-days-list">
        {visibleDays.map((day) => (
          <div className="cmd-day-group" key={day.dayNumber}>
            {selectedDay === "ALL" && (
              <div className="cmd-day-label">{day.label}</div>
            )}
            <ol className="cmd-timeline">
              {day.activities.map((act, idx) => {
                const detailHref =
                  act.placeId && act.serviceKind
                    ? `/services/${serviceSegmentOf(act.serviceKind)}/${act.placeId}`
                    : null;
                return (
                  <li className="cmd-tl-row" key={`${day.dayNumber}:${idx}`}>
                    <div className="cmd-tl-rail" aria-hidden="true">
                      <span className="cmd-tl-dot" />
                    </div>
                    <article className="cmd-tl-card">
                      <div className="cmd-tl-top">
                        <span className="cmd-tl-time">
                          {periodEmoji(act.period)} {act.period} ·{" "}
                          {act.startTime}–{act.endTime}
                        </span>
                        <span className="cmd-tl-cost">
                          {act.estimatedCostVnd === 0
                            ? "Miễn phí"
                            : formatVnd(act.estimatedCostVnd)}
                        </span>
                      </div>
                      <div className="cmd-tl-title">
                        {detailHref ? (
                          <Link href={detailHref} className="cmd-place-link">
                            <h4>{act.title}</h4>
                            <Icon name="external" size={16} />
                          </Link>
                        ) : (
                          <h4>{act.title}</h4>
                        )}
                      </div>
                      <div className="cmd-tl-place-meta">
                        {detailHref ? (
                          <>
                            <span className="cmd-source-pill is-db">
                              <Icon name="place" size={16} /> Có trên TripMate
                            </span>
                            {act.placeName &&
                            !act.title
                              .toLowerCase()
                              .includes(act.placeName.toLowerCase()) ? (
                              <span className="cmd-tl-place-name">
                                {act.placeName}
                              </span>
                            ) : null}
                            {act.placeAddress ? (
                              <span className="cmd-tl-address">
                                {act.placeAddress}
                              </span>
                            ) : null}
                          </>
                        ) : (
                          <span className="cmd-source-pill is-ext">
                            Gợi ý mở rộng
                          </span>
                        )}
                      </div>
                      {act.note && <p className="cmd-tl-note">{act.note}</p>}
                      {act.tags.length > 0 && (
                        <div className="cmd-tl-tags">
                          {act.tags.map((t) => (
                            <span key={t}>{t}</span>
                          ))}
                        </div>
                      )}
                    </article>
                  </li>
                );
              })}
            </ol>
          </div>
        ))}
      </div>

      <div
        className={`cmd-summary-bar ${itinerary.withinBudget ? "is-within" : "is-over"}`}
      >
        <p>
          <strong>💰 Tổng kết ngân sách:</strong> {itinerary.summaryText}
        </p>
        <div className="cmd-summary-actions">
          {savedTripId ? (
            <button
              type="button"
              className="button primary"
              onClick={() =>
                window.dispatchEvent(
                  new CustomEvent("tripmate:open-account", {
                    detail: { mode: "trips", tripId: savedTripId },
                  }),
                )
              }
            >
              Mở chuyến đi <Icon name="forward" size={16} />
            </button>
          ) : (
            <button
              type="button"
              className="button primary"
              disabled={saving}
              onClick={() => onSave(itinerary)}
            >
              {saving ? "Đang lưu…" : "Lưu lịch trình"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function TripPlannerWizard() {
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const commandInputRef = useRef<HTMLTextAreaElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const latestTurnRef = useRef<HTMLDivElement>(null);
  const pending = useRef(false);
  const { user, setUser } = useSession();

  // Command Center state
  const [commandText, setCommandText] = useState("");
  const [history, setHistory] = useState<
    { role: "user" | "assistant"; content: string }[]
  >([]);
  const [turns, setTurns] = useState<TurnRecord[]>([]);
  const [expandedOldTurnIds, setExpandedOldTurnIds] = useState<
    Record<string, boolean>
  >({});
  const [memory, setMemory] = useState<ChatMemory>(EMPTY_MEMORY);
  const [cmdBusy, setCmdBusy] = useState(false);
  const showCmdBusy = useMinLoading(cmdBusy);
  const [cmdError, setCmdError] = useState("");
  const [savingTrip, setSavingTrip] = useState(false);
  const [savedTripByTurn, setSavedTripByTurn] = useState<
    Record<string, number>
  >({});
  const chatSaveAttemptRef = useRef<{
    userId: number;
    signature: string;
    body: string;
  } | null>(null);

  // 4-step modal wizard state
  const [step, setStep] = useState(0);
  const [destinations, setDestinations] = useState<{ id: number; name: string }[]>(
    [],
  );
  const [destinationId, setDestinationId] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [interests, setInterests] = useState<string[]>([]);
  const [style, setStyle] = useState("Cân bằng");
  const [group, setGroup] = useState("Cặp đôi");
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);
  const [budget, setBudget] = useState("");
  const [requirements, setRequirements] = useState("");
  const [description, setDescription] = useState("");
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<number | null>(null);
  const [auth, setAuth] = useState(false);
  const [attempt, setAttempt] = useState<{
    userId: number;
    body: string;
  } | null>(null);
  const generatedInput = useRef("");
  const [today, setToday] = useState("");
  const [prefAppliedUserId, setPrefAppliedUserId] = useState<number | null>(null);
  const [prefVersion, setPrefVersion] = useState(0);
  const userEditedPrefsRef = useRef(false);
  const prefApplied = Boolean(user?.id) && prefAppliedUserId === user?.id;

  useEffect(() => {
    const onPrefsUpdated = () => {
      userEditedPrefsRef.current = false;
      setPrefVersion((v) => v + 1);
    };
    window.addEventListener("tripmate:preferences-updated", onPrefsUpdated);
    return () => {
      window.removeEventListener("tripmate:preferences-updated", onPrefsUpdated);
    };
  }, []);

  useEffect(() => {
    const currentUserId = user?.id;
    if (!currentUserId) return;
    const controller = new AbortController();
    api<TravelPreferences>("/api/users/me/preferences", {
      signal: controller.signal,
    })
      .then((prefs) => {
        if (controller.signal.aborted || !prefs.isConfigured) return;
        if (userEditedPrefsRef.current) return;
        setInterests(prefs.preferredInterests);
        setStyle(prefs.travelStyle);
        setGroup(prefs.defaultGroup);
        setBudget((cur) => {
          if (cur.trim()) return cur;
          if (prefs.budgetTier === "ECONOMY") return "3000000";
          if (prefs.budgetTier === "LUXURY") return "12000000";
          return "6000000";
        });
        setPrefAppliedUserId(currentUserId);
      })
      .catch(() => {
        // Ignore silent preference prefill errors so wizard remains usable.
      });
    return () => controller.abort();
  }, [user?.id, prefVersion]);

  useEffect(() => {
    if (turns.length > 0) {
      (latestTurnRef.current ?? resultRef.current)?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }, [turns.length]);

  function populateFromPill(prompt: string) {
    setCommandText(prompt);
    setCmdError("");
    requestAnimationFrame(() => {
      const el = commandInputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(prompt.length, prompt.length);
      }
    });
  }

  async function submitCommand(e?: FormEvent) {
    e?.preventDefault();
    const trimmed = commandText.trim();
    if (!trimmed || cmdBusy) return;

    setCmdError("");
    const nextHistory = [
      ...history,
      { role: "user" as const, content: trimmed },
    ];
    setCmdBusy(true);

    try {
      const res = await api<ChatPlannerResponse>("/api/trips/chat", {
        method: "POST",
        body: JSON.stringify({
          messages: nextHistory,
          memory,
        }),
      });
      setMemory(res.memory);
      setHistory([
        ...nextHistory,
        { role: "assistant", content: res.reply },
      ]);
      if (res.itinerary) {
        setExpandedOldTurnIds({});
      }
      setTurns((cur) => [
        ...cur,
        {
          id: `t-${crypto.randomUUID()}`,
          userPrompt: trimmed,
          reply: res.reply,
          source: res.source,
          model: res.model ?? null,
          fallbackMessage: res.fallbackMessage ?? null,
          needsClarification: res.needsClarification,
          itinerary: res.itinerary,
        },
      ]);
      setCommandText("");
    } catch (err) {
      setCmdError(messageOf(err));
    } finally {
      setCmdBusy(false);
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submitCommand();
    }
  }

  function resetCommandCenter() {
    setCommandText("");
    setHistory([]);
    setTurns([]);
    setExpandedOldTurnIds({});
    setMemory(EMPTY_MEMORY);
    setCmdError("");
    setSavedTripByTurn({});
    chatSaveAttemptRef.current = null;
    commandInputRef.current?.focus();
  }

  async function saveGeneratedTrip(itin: ChatItinerary, turnId: string) {
    if (savingTrip) return;
    if (!user) {
      setAuth(true);
      dialog.current?.showModal();
      return;
    }
    setSavingTrip(true);
    setCmdError("");
    try {
      const startDate = addDaysIso(todayVN(), 3);
      const totalDays = Math.max(1, itin.days.length);
      const endDate = addDaysIso(startDate, totalDays - 1);

      const hasStructuredItinerary =
        itin.days.length >= 1 &&
        itin.days.length <= 14 &&
        itin.days.some((d) => d.activities.length > 0);

      const textBreakdown = itin.days
        .map(
          (d) =>
            `${d.label}:\n` +
            d.activities
              .map(
                (a) =>
                  `- ${a.startTime}-${a.endTime} (${a.period}): ${a.title} (~${formatVnd(a.estimatedCostVnd)})`,
              )
              .join("\n"),
        )
        .join("\n\n");

      const payload = hasStructuredItinerary
        ? {
            requestId: crypto.randomUUID(),
            title: `Chuyến đi ${itin.destinationName}`.slice(0, 150),
            destinationId: itin.destinationId ?? null,
            startDate,
            endDate,
            estimatedBudget: String(
              Math.max(0, Math.round(itin.userBudgetVnd ?? itin.totalEstimatedVnd)),
            ),
            currency: "VND",
            status: "DRAFT",
            description: `${itin.companions}\n${itin.summaryText}`.slice(0, 3500),
            itinerary: itin.days.map((d, idx) => ({
              date: addDaysIso(startDate, idx),
              items: d.activities.slice(0, 10).map((a) => {
                const { startTime, endTime } = normalizeItemTimes(
                  a.startTime,
                  a.endTime,
                );
                return {
                  placeId: a.placeId ?? null,
                  title: a.title.slice(0, 150),
                  note: `${a.period} · ${a.note}`.slice(0, 1500),
                  startTime,
                  endTime,
                  estimatedCost: String(
                    Math.max(0, Math.round(Number(a.estimatedCostVnd) || 0)),
                  ),
                };
              }),
            })),
          }
        : {
            title: `Chuyến đi ${itin.destinationName}`.slice(0, 150),
            ...(itin.destinationId ? { destinationId: itin.destinationId } : {}),
            startDate,
            endDate,
            estimatedBudget: String(
              Math.max(0, Math.round(itin.userBudgetVnd ?? itin.totalEstimatedVnd)),
            ),
            currency: "VND",
            status: "DRAFT",
            description: `${itin.companions}\n${itin.summaryText}\n\n${textBreakdown}`.slice(
              0,
              3500,
            ),
          };

      const signature = JSON.stringify({
        destinationName: itin.destinationName,
        daysCount: itin.daysCount,
        totalEstimatedVnd: itin.totalEstimatedVnd,
        firstTitle: itin.days[0]?.activities[0]?.title ?? "",
      });
      const cached =
        hasStructuredItinerary &&
          chatSaveAttemptRef.current?.userId === user.id &&
          chatSaveAttemptRef.current.signature === signature
          ? chatSaveAttemptRef.current.body
          : null;
      const body = cached ?? JSON.stringify(payload);
      if (hasStructuredItinerary) {
        chatSaveAttemptRef.current = { userId: user.id, signature, body };
      }

      const result = await api<{ id: number }>("/api/trips", {
        method: "POST",
        body,
      });
      chatSaveAttemptRef.current = null;
      setSavedTripByTurn((cur) => ({ ...cur, [turnId]: result.id }));
    } catch (e) {
      setCmdError(messageOf(e));
      if (e instanceof RequestError && e.status < 500) {
        chatSaveAttemptRef.current = null;
      }
      if (e instanceof RequestError && e.status === 401) {
        setUser(null);
        setAuth(true);
        dialog.current?.showModal();
      }
    } finally {
      setSavingTrip(false);
    }
  }

  // 4-step modal helpers
  const days = (Date.parse(end) - Date.parse(start)) / 86400000 + 1;
  const totalCents = (suggestion?.days.flatMap((d) => d.items) ?? []).reduce(
    (sum, item) =>
      sum +
      (item.estimatedCost == null
        ? 0
        : Math.round(Number(item.estimatedCost) * 100)),
    0,
  );
  const missing =
    suggestion?.days
      .flatMap((d) => d.items)
      .filter((i) => i.estimatedCost == null).length ?? 0;

  async function openPlanner() {
    setToday(todayVN());
    dialog.current?.showModal();
    if (destinations.length) return;
    setBusy(true);
    setMessage("");
    try {
      setDestinations(await api("/api/trips/suggestions"));
    } catch (e) {
      setMessage(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  function go(next: number) {
    setStep(next);
    setMessage("");
    content.current?.scrollTo({ top: 0 });
    requestAnimationFrame(() => content.current?.focus());
  }

  function edit(day: number, item: number, patch: Partial<SuggestionItem>) {
    setSuggestion((s) =>
      s
        ? {
          ...s,
          days: s.days.map((d, di) =>
            di !== day
              ? d
              : {
                ...d,
                items: d.items.map((i, ii) =>
                  ii === item ? { ...i, ...patch } : i,
                ),
              },
          ),
        }
        : s,
    );
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending.current) return;
    if (step === 0) {
      if (
        !destinationId ||
        !Number.isFinite(days) ||
        days < 1 ||
        days > 14 ||
        start < todayVN()
      ) {
        setMessage(
          "Chọn điểm đến, ngày từ hôm nay và hành trình tối đa 14 ngày.",
        );
        return;
      }
      go(1);
      return;
    }
    if (step === 1) {
      go(2);
      return;
    }
    pending.current = true;
    setBusy(true);
    setMessage("");
    try {
      if (step === 2) {
        const input = JSON.stringify({
          destinationId: Number(destinationId),
          startDate: start,
          endDate: end,
          interests,
          style,
          group,
          adults,
          children,
          budget: budget || "0",
          requirements,
          description,
        });
        if (input === generatedInput.current && suggestion) {
          go(3);
          return;
        }
        const generated = await api<Suggestion>("/api/trips/suggestions", {
          method: "POST",
          body: input,
        });
        setSuggestion(generated);
        generatedInput.current = input;
        setAttempt(null);
        go(3);
      } else {
        if (!user) {
          setAuth(true);
          return;
        }
        if (!suggestion) return;
        if (
          suggestion.days.some((d) =>
            d.items.some((i) => i.endTime <= i.startTime),
          )
        ) {
          setMessage("Giờ kết thúc của mỗi hoạt động phải sau giờ bắt đầu.");
          return;
        }
        const body =
          attempt?.userId === user.id
            ? attempt.body
            : JSON.stringify({
              requestId: crypto.randomUUID(),
              title: `Chuyến đi ${suggestion.destination.name}`.slice(0, 150),
              destinationId: Number(destinationId),
              startDate: start,
              endDate: end,
              estimatedBudget: budget || "0",
              currency: "VND",
              status: "DRAFT",
              description: [
                `${style} · ${group} · ${adults} người lớn, ${children} trẻ em`,
                `Sở thích: ${interests.join(", ")}`,
                requirements,
                description,
                suggestion.aiSummary,
              ]
                .filter(Boolean)
                .join("\n"),
              itinerary: suggestion.days,
            });
        setAttempt({ userId: user.id, body });
        const result = await api<{ id: number }>("/api/trips", {
          method: "POST",
          body,
        });
        setSaved(result.id);
        setAttempt(null);
        setMessage(
          "Đã lưu lịch trình thành công. Xem lại trong Tài khoản → Chuyến đi của tôi.",
        );
      }
    } catch (e) {
      setMessage(messageOf(e));
      if (e instanceof RequestError && e.status < 500) setAttempt(null);
      if (e instanceof RequestError && e.status === 401) {
        setUser(null);
        setAuth(true);
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const latestTurn = turns[turns.length - 1] ?? null;
  const itineraryVersionByTurnId = new Map<string, number>();
  let totalItineraryVersions = 0;
  let latestItineraryTurnId: string | null = null;
  for (const t of turns) {
    if (t.itinerary) {
      totalItineraryVersions += 1;
      itineraryVersionByTurnId.set(t.id, totalItineraryVersions);
      latestItineraryTurnId = t.id;
    }
  }
  const hasMemory =
    memory.destinationName ||
    memory.days ||
    memory.companions ||
    memory.budgetVnd !== null ||
    memory.preferences.length > 0;

  return (
    <>
      <section
        className="container ai-cmd-section"
        id="planner"
        aria-labelledby="planner-title"
      >
        <div className="ai-cmd-canvas">
          <div className="ai-cmd-orb ai-cmd-orb-left" aria-hidden="true" />
          <div className="ai-cmd-orb ai-cmd-orb-right" aria-hidden="true" />

          <div className="ai-cmd-hero">
            <span className="ai-cmd-badge">
              <Icon name="ai" size={16} /> Trợ lý AI lịch trình
            </span>
            <h2 id="planner-title">Hôm nay bạn muốn trốn đến đâu cùng ai?</h2>
            <p>
              Lên plan du lịch, để đó TripMate lo — chỉ cần mô tả ý tưởng, AI
              tạo ngay lịch trình theo giờ và cân đối chi phí giúp bạn.
            </p>
          </div>

          <form className="ai-cmd-box" onSubmit={submitCommand}>
            <textarea
              ref={commandInputRef}
              rows={3}
              maxLength={1500}
              aria-label="Nhập yêu cầu lịch trình du lịch cho AI"
              value={commandText}
              onChange={(e) => setCommandText(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                latestTurn?.needsClarification
                  ? "Nhập câu trả lời của bạn (VD: Ngân sách khoảng 4 triệu)..."
                  : "Ví dụ: Tôi muốn đi Đà Lạt 3 ngày 2 đêm cùng bạn gái, ngân sách 4 triệu, thích quán cà phê view hoàng hôn..."
              }
            />

            <div className="ai-cmd-toolbar">
              <div className="ai-cmd-tools-left">
                <div className="planner-invitation">
                  <button
                    type="button"
                    className="ai-cmd-secondary"
                    onClick={openPlanner}
                  >
                    <Icon name="filter" size={16} /> Tùy chỉnh 4 bước
                  </button>
                </div>
                {turns.length > 0 && (
                  <button
                    type="button"
                    className="ai-cmd-secondary"
                    onClick={resetCommandCenter}
                  >
                    <Icon name="retry" size={16} /> Làm mới
                  </button>
                )}
              </div>

              <button
                type="submit"
                className="ai-cmd-submit"
                disabled={cmdBusy || !commandText.trim()}
              >
                <Icon name="ai" size={16} />
                {cmdBusy ? "AI đang thiết kế…" : "Gửi yêu cầu"}
                <Icon name="forward" size={16} />
              </button>
            </div>
          </form>

          <div
            className="ai-cmd-pills"
            aria-label="Gợi ý nhanh điền vào ô lệnh"
          >
            {COMMAND_PILLS.map((pill) => (
              <button
                key={pill.label}
                type="button"
                className="ai-cmd-pill"
                onClick={() => populateFromPill(pill.prompt)}
              >
                <span aria-hidden="true">{pill.emoji}</span>
                <span>{pill.label}</span>
              </button>
            ))}
          </div>

          {cmdError && (
            <p className="ai-cmd-error" role="alert">
              {cmdError}
            </p>
          )}

          {(cmdBusy || turns.length > 0) && (
            <div className="ai-cmd-output" ref={resultRef} aria-live="polite">
              {hasMemory && (
                <div
                  className="ai-cmd-memory"
                  aria-label="Thông tin AI đã ghi nhớ"
                >
                  {memory.destinationName && (
                    <span>📍 {memory.destinationName}</span>
                  )}
                  {memory.days && <span>🗓️ {memory.days} ngày</span>}
                  {memory.companions && <span>👥 {memory.companions}</span>}
                  {memory.budgetVnd != null && memory.budgetVnd > 0 && (
                    <span>💰 {formatVnd(memory.budgetVnd)}</span>
                  )}
                  {memory.preferences.slice(0, 2).map((p) => (
                    <span key={p} className="is-pastel">
                      ✨ {p}
                    </span>
                  ))}
                  {memory.dislikes.slice(0, 1).map((d) => (
                    <span key={d} className="is-pastel">
                      🤫 {d}
                    </span>
                  ))}
                </div>
              )}

              {showCmdBusy && (
                <div className="ai-cmd-loading" role="status">
                  <CatLoader size={44} />
                  <span>
                    TripMate AI đang phân tích mong muốn và sắp xếp lịch trình…
                  </span>
                </div>
              )}

              {turns.map((turn, index) => {
                const isLastTurn = index === turns.length - 1;
                const version = itineraryVersionByTurnId.get(turn.id) ?? 1;
                const isLatestItinerary =
                  turn.itinerary !== null && turn.id === latestItineraryTurnId;
                const isExpanded = Boolean(expandedOldTurnIds[turn.id]);

                return (
                  <div
                    className="ai-cmd-turn"
                    key={turn.id}
                    ref={isLastTurn ? latestTurnRef : undefined}
                  >
                    <div className="ai-cmd-user-echo">
                      <span>Bạn</span>
                      <p>{turn.userPrompt}</p>
                    </div>

                    <div className="ai-cmd-reply-card">
                      <div className="ai-cmd-reply-head">
                        <span
                          className="ai-cmd-reply-badge"
                          data-ai-source={turn.source}
                        >
                          <Icon
                            name={turn.source === "GEMINI" ? "account" : "ai"}
                            size={16}
                          />{" "}
                          Trợ lí TripMate
                        </span>
                      </div>
                      <p className="ai-cmd-reply-text">
                        <RichInlineText text={turn.reply} />
                      </p>
                      {turn.itinerary ? (
                        isLatestItinerary ? (
                          <ItineraryTimeline
                            itinerary={turn.itinerary}
                            saving={savingTrip}
                            savedTripId={savedTripByTurn[turn.id] ?? null}
                            versionBadge={
                              totalItineraryVersions > 1
                                ? `Phiên bản ${version} · Mới nhất`
                                : undefined
                            }
                            onSave={(itin) => saveGeneratedTrip(itin, turn.id)}
                          />
                        ) : (
                          <div className="cmd-itin-history-box">
                            <button
                              type="button"
                              className="cmd-itin-collapsed-toggle"
                              aria-expanded={isExpanded}
                              onClick={() =>
                                setExpandedOldTurnIds((prev) => ({
                                  ...prev,
                                  [turn.id]: !prev[turn.id],
                                }))
                              }
                            >
                              <span className="cmd-itin-collapsed-main">
                                <Icon name="itinerary" size={16} />
                                <span className="cmd-itin-version-pill">
                                  Phiên bản {version}
                                </span>
                                <span className="cmd-itin-collapsed-summary">
                                  {turn.itinerary.destinationName} ·{" "}
                                  {turn.itinerary.daysCount} ngày · Dự kiến{" "}
                                  {formatVnd(turn.itinerary.totalEstimatedVnd)}
                                </span>
                              </span>
                              <span className="cmd-itin-collapsed-action">
                                <span>{isExpanded ? "Thu gọn" : "Xem lại"}</span>
                                <Icon
                                  name="expand"
                                  size={16}
                                  className={isExpanded ? "cmd-chevron-up" : ""}
                                />
                              </span>
                            </button>
                            {isExpanded ? (
                              <div className="cmd-itin-history-content">
                                <ItineraryTimeline
                                  itinerary={turn.itinerary}
                                  saving={savingTrip}
                                  savedTripId={savedTripByTurn[turn.id] ?? null}
                                  onSave={(itin) =>
                                    saveGeneratedTrip(itin, turn.id)
                                  }
                                />
                              </div>
                            ) : null}
                          </div>
                        )
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <dialog
        ref={dialog}
        className="planner-dialog"
        aria-labelledby="wizard-title"
        onClick={(e) => {
          if (e.target === e.currentTarget && !busy) dialog.current?.close();
        }}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <div className="planner-dialog-header">
          <div>
            <span className="planner-eyebrow">CHUYẾN ĐI CỦA BẠN</span>
            <h2 id="wizard-title">Lên kế hoạch, theo cách của bạn</h2>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Đóng lập kế hoạch"
            disabled={busy}
            onClick={() => dialog.current?.close()}
          >
            <Icon name="close" size={20} />
          </button>
        </div>
        <ol className="planner-stepper">
          {steps.map((label, i) => (
            <li
              key={label}
              aria-current={step === i ? "step" : undefined}
              className={i <= step ? "is-active" : ""}
            >
              <span>{i < step ? <Icon name="done" size={18} /> : i + 1}</span>
              <strong>{label}</strong>
            </li>
          ))}
        </ol>
        {auth && !user ? (
          <AuthEntry onClose={() => setAuth(false)} />
        ) : (
          <form onSubmit={submit}>
            <div className="planner-content" ref={content} tabIndex={-1}>
              {step === 0 && (
                <section className="planner-group">
                  <h3>Điểm đến và thời gian</h3>
                  <p>
                    Chọn một điểm đến từ dữ liệu TripMate. Gợi ý tối đa 14 ngày.
                  </p>
                  <label>
                    Điểm đến
                    <select
                      required
                      value={destinationId}
                      onChange={(e) => setDestinationId(e.target.value)}
                    >
                      <option value="">Chọn điểm đến</option>
                      {destinations.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {!destinations.length && (
                    <button
                      type="button"
                      className="button secondary"
                      disabled={busy}
                      onClick={openPlanner}
                    >
                      {busy ? "Đang tải…" : "Tải lại điểm đến"}
                    </button>
                  )}
                  <div className="planner-fields">
                    <label>
                      Ngày đi
                      <input
                        type="date"
                        required
                        min={today}
                        max="2100-12-31"
                        value={start}
                        onChange={(e) => setStart(e.target.value)}
                      />
                    </label>
                    <label>
                      Ngày về
                      <input
                        type="date"
                        required
                        min={start || today}
                        max={
                          start
                            ? new Date(Date.parse(start) + 13 * 86400000)
                              .toISOString()
                              .slice(0, 10)
                            : "2100-12-31"
                        }
                        value={end}
                        onChange={(e) => setEnd(e.target.value)}
                      />
                    </label>
                  </div>
                </section>
              )}
              {step === 1 && (
                <section className="planner-group">
                  {prefApplied && (
                    <div className="planner-pref-note" role="status">
                      <span>
                        <Icon name="verified" size={16} /> Đã điền sẵn theo sở
                        thích du lịch của bạn
                      </span>
                      <button
                        type="button"
                        className="planner-pref-edit"
                        onClick={() =>
                          window.dispatchEvent(
                            new CustomEvent("tripmate:open-account", {
                              detail: { mode: "preferences" },
                            }),
                          )
                        }
                      >
                        Chỉnh sửa
                      </button>
                    </div>
                  )}
                  <h3>Trải nghiệm yêu thích</h3>
                  <div className="interest-options">
                    {interestsList.map((i) => (
                      <button
                        type="button"
                        key={i}
                        aria-pressed={interests.includes(i)}
                        onClick={() => {
                          userEditedPrefsRef.current = true;
                          setInterests((current) =>
                            current.includes(i)
                              ? current.filter((x) => x !== i)
                              : [...current, i],
                          );
                        }}
                      >
                        {i}
                      </button>
                    ))}
                  </div>
                  <h3>Nhịp đi của bạn</h3>
                  <div className="planner-options">
                    {["Thư giãn", "Cân bằng", "Năng động"].map((s) => (
                      <button
                        type="button"
                        key={s}
                        aria-pressed={style === s}
                        onClick={() => {
                          userEditedPrefsRef.current = true;
                          setStyle(s);
                        }}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                  <h3>Bạn đi cùng ai?</h3>
                  <div className="planner-options companions">
                    {["Một mình", "Cặp đôi", "Gia đình", "Bạn bè"].map((g) => (
                      <button
                        type="button"
                        key={g}
                        aria-pressed={group === g}
                        onClick={() => {
                          userEditedPrefsRef.current = true;
                          setGroup(g);
                        }}
                      >
                        {g}
                      </button>
                    ))}
                  </div>
                </section>
              )}
              {step === 2 && (
                <section className="planner-group">
                  <h3>Ngân sách và mong muốn</h3>
                  <div className="planner-fields">
                    <label>
                      Người lớn
                      <input
                        type="number"
                        required
                        min={1}
                        max={100}
                        value={adults}
                        onChange={(e) => setAdults(Number(e.target.value))}
                      />
                    </label>
                    <label>
                      Trẻ em
                      <input
                        type="number"
                        required
                        min={0}
                        max={100}
                        value={children}
                        onChange={(e) => setChildren(Number(e.target.value))}
                      />
                    </label>
                  </div>
                  <label>
                    Tổng ngân sách (VND)
                    <input
                      type="number"
                      min={0}
                      max={999999999999}
                      step={1}
                      value={budget}
                      onChange={(e) => setBudget(e.target.value)}
                      placeholder="Ví dụ: 4000000"
                    />
                  </label>
                  <label>
                    Yêu cầu đặc biệt
                    <textarea
                      maxLength={1000}
                      rows={2}
                      value={requirements}
                      onChange={(e) => setRequirements(e.target.value)}
                    />
                  </label>
                  <label>
                    Mô tả hành trình tự nhiên
                    <textarea
                      maxLength={2000}
                      rows={3}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Tôi muốn đi Đà Nẵng 3 ngày 2 đêm, thích ẩm thực và biển…"
                    />
                  </label>
                </section>
              )}
              {step === 3 && suggestion && (
                <section className="planner-group planner-review">
                  <h3>
                    {suggestion.destination.name} · {days} ngày
                  </h3>
                  <p>
                    {start} — {end} · {adults} người lớn, {children} trẻ em ·{" "}
                    {style}
                  </p>
                  <p>
                    {group} · {interests.join(", ")}
                  </p>
                  <p>{requirements}</p>
                  <p>{description}</p>
                  <strong data-ai-source={suggestion.source}>
                    <Icon name="account" size={16} /> Gợi ý bởi Trợ lí
                    TripMate
                  </strong>
                  {suggestion.aiSummary && <p>{suggestion.aiSummary}</p>}
                  {suggestion.overBudget && (
                    <p role="status">
                      Tổng chi phí dự toán hiện vượt ngân sách bạn nhập; bạn có
                      thể chỉnh sửa hoạt động hoặc ngân sách bên dưới.
                    </p>
                  )}
                  <details>
                    <summary>Giới hạn dữ liệu cần biết</summary>
                    <ul>
                      {suggestion.warnings.map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                  </details>
                  <p>
                    Chi phí đã có dự toán:{" "}
                    {(totalCents / 100).toLocaleString("vi-VN")} VND · {missing}{" "}
                    hoạt động chưa có giá.
                  </p>
                  <p>Lưu lịch trình không đặt phòng, giữ bàn hay mua vé.</p>
                  {attempt && !saved && (
                    <p role="status">
                      Đang chờ xác nhận lần lưu trước. Bấm lưu lại để nhận kết
                      quả, không tạo bản trùng. Tạm khóa chỉnh sửa.
                    </p>
                  )}
                  <fieldset
                    disabled={busy || !!saved || !!attempt}
                    className="itinerary-editor"
                  >
                    {suggestion.days.map((day, di) => (
                      <section className="itinerary-day" key={day.date}>
                        <h3>
                          Ngày {di + 1} · {day.date}
                        </h3>
                        {!day.items.length && (
                          <p>Chưa có hoạt động cho ngày này.</p>
                        )}
                        {day.items.map((item, ii) => {
                          const itemReasons =
                            suggestion.placeMeta?.[item.placeId]?.reasons ?? [];
                          return (
                            <article
                              className="itinerary-item"
                              key={`${item.placeId}:${ii}`}
                            >
                              {itemReasons.length > 0 && (
                                <div className="personalize-reasons">
                                  {itemReasons.map((reason) => (
                                    <span
                                      key={reason}
                                      className="personalize-reason-tag"
                                    >
                                      {reason}
                                    </span>
                                  ))}
                                </div>
                              )}
                              <label>
                                Hoạt động
                                <input
                                  required
                                  maxLength={150}
                                  value={item.title}
                                  onChange={(e) =>
                                    edit(di, ii, { title: e.target.value })
                                  }
                                />
                              </label>
                              <div className="planner-fields">
                                <label>
                                  Bắt đầu
                                  <input
                                    type="time"
                                    required
                                    value={item.startTime}
                                    onChange={(e) =>
                                      edit(di, ii, { startTime: e.target.value })
                                    }
                                  />
                                </label>
                                <label>
                                  Kết thúc
                                  <input
                                    type="time"
                                    required
                                    value={item.endTime}
                                    onChange={(e) =>
                                      edit(di, ii, { endTime: e.target.value })
                                    }
                                  />
                                </label>
                              </div>
                              <label>
                                Ghi chú
                                <textarea
                                  maxLength={1500}
                                  rows={2}
                                  value={item.note}
                                  onChange={(e) =>
                                    edit(di, ii, { note: e.target.value })
                                  }
                                />
                              </label>
                              <label>
                                Dự toán của bạn (VND)
                                <input
                                  type="number"
                                  min={0}
                                  max={999999999999}
                                  step="0.01"
                                  value={item.estimatedCost ?? ""}
                                  placeholder="Chưa có giá"
                                  onChange={(e) =>
                                    edit(di, ii, {
                                      estimatedCost: e.target.value || null,
                                    })
                                  }
                                />
                              </label>
                              <div className="panel-actions">
                                {[-1, 1].map((delta) => (
                                  <button
                                    type="button"
                                    className="button secondary"
                                    key={delta}
                                    disabled={
                                      ii + delta < 0 ||
                                      ii + delta >= day.items.length
                                    }
                                    onClick={() =>
                                      setSuggestion((s) => {
                                        if (!s) return s;
                                        const items = [...s.days[di].items];
                                        [items[ii], items[ii + delta]] = [
                                          items[ii + delta],
                                          items[ii],
                                        ];
                                        return {
                                          ...s,
                                          days: s.days.map((d, i) =>
                                            i === di ? { ...d, items } : d,
                                          ),
                                        };
                                      })
                                    }
                                  >
                                    {delta < 0 ? "Lên" : "Xuống"}
                                  </button>
                                ))}
                                <button
                                  type="button"
                                  className="button secondary"
                                  onClick={() =>
                                    setSuggestion((s) =>
                                      s
                                        ? {
                                          ...s,
                                          days: s.days.map((d, i) =>
                                            i === di
                                              ? {
                                                ...d,
                                                items: d.items.filter(
                                                  (_, j) => j !== ii,
                                                ),
                                              }
                                              : d,
                                          ),
                                        }
                                        : s,
                                    )
                                  }
                                >
                                  Bỏ địa điểm
                                </button>
                              </div>
                            </article>
                          );
                        })}
                      </section>
                    ))}
                  </fieldset>
                </section>
              )}
              {saved && (
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => {
                    setSaved(null);
                    setSuggestion(null);
                    generatedInput.current = "";
                    setAttempt(null);
                    go(0);
                  }}
                >
                  Lập chuyến đi khác
                </button>
              )}
              {message && (
                <p className="planner-message" role="status">
                  {message}
                </p>
              )}
            </div>
            <div className="planner-actions">
              <span>Bước {step + 1} / 4</span>
              <div>
                {step > 0 && !saved && (
                  <button
                    type="button"
                    className="button secondary"
                    disabled={busy || !!attempt}
                    onClick={() => go(step - 1)}
                  >
                    Quay lại
                  </button>
                )}
                {saved ? (
                  <>
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => {
                        dialog.current?.close();
                        window.dispatchEvent(
                          new CustomEvent("tripmate:open-account", {
                            detail: { mode: "trips", tripId: saved },
                          }),
                        );
                      }}
                    >
                      Quản lý chuyến đi
                    </button>
                    <button
                      type="button"
                      className="button primary"
                      onClick={() => dialog.current?.close()}
                    >
                      Hoàn tất
                    </button>
                  </>
                ) : (
                  <button className="button primary" disabled={busy}>
                    {busy
                      ? "Đang xử lý…"
                      : step === 3
                        ? "Lưu lịch trình"
                        : step === 2
                          ? "Tạo gợi ý lịch trình"
                          : "Tiếp tục"}
                    <Icon name="forward" size={18} />
                  </button>
                )}
              </div>
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}
