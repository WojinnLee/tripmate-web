"use client";
import { useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import { Icon } from "@/components/ui/icon";
import { api, messageOf, todayVN, RequestError } from "@/lib/client-api";
import type { Suggestion, SuggestionItem } from "@/lib/validations/planner";
import { useSession } from "./session-provider";
import { AuthEntry } from "./auth-entry";
const interestsList = [
  "Ẩm thực",
  "Biển",
  "Thiên nhiên",
  "Văn hóa",
  "Lịch sử",
  "Nghỉ dưỡng",
];
const steps = ["Điểm đến", "Phong cách", "Ngân sách", "Lịch trình"];
export function TripPlannerWizard() {
  const dialog = useRef<HTMLDialogElement>(null),
    content = useRef<HTMLDivElement>(null),
    pending = useRef(false);
  const { user, setUser } = useSession();
  const [step, setStep] = useState(0),
    [destinations, setDestinations] = useState<{ id: number; name: string }[]>(
      [],
    ),
    [destinationId, setDestinationId] = useState("");
  const [start, setStart] = useState(""),
    [end, setEnd] = useState(""),
    [interests, setInterests] = useState<string[]>([]),
    [style, setStyle] = useState("Cân bằng"),
    [group, setGroup] = useState("Cặp đôi");
  const [adults, setAdults] = useState(2),
    [children, setChildren] = useState(0),
    [budget, setBudget] = useState(""),
    [requirements, setRequirements] = useState(""),
    [description, setDescription] = useState("");
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [saved, setSaved] = useState<number | null>(null),
    [auth, setAuth] = useState(false);
  const [attempt, setAttempt] = useState<{
    userId: number;
    body: string;
  } | null>(null);
  const generatedInput = useRef("");
  const [today, setToday] = useState("");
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
          body: JSON.stringify({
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
          }),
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
                  "Gợi ý từ dữ liệu TripMate. Chưa đặt dịch vụ.",
                ].join("\n"),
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
          `Đã lưu lịch trình #${result.id}. Xem lại trong Tài khoản → Chuyến đi của tôi.`,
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
  return (
    <>
      <section
        className="container planner-invitation"
        id="planner"
        aria-labelledby="planner-title"
      >
        <div className="planner-invitation-copy">
          <span className="planner-eyebrow">
            <Icon name="itinerary" size={18} /> TRIP PLANNER
          </span>
          <h2 id="planner-title">
            Một chuyến đi.
            <br />
            Đúng ý bạn.
          </h2>
          <p>
            Từ điểm đến yêu thích đến nhịp đi riêng của bạn. Bắt đầu bằng những
            điều bạn muốn trải nghiệm.
          </p>
          <button className="button primary" onClick={openPlanner}>
            Lên kế hoạch chuyến đi <Icon name="forward" size={18} />
          </button>
          <span className="planner-caption">
            Chọn điểm đến · Thêm sở thích · Lưu kế hoạch
          </span>
        </div>
        <div className="planner-invitation-photo">
          <Image
            src="/images/travel/hue.jpg"
            alt="Nét kiến trúc đặc trưng của Huế"
            fill
            sizes="(max-width: 640px) 90vw, 45vw"
          />
          <span>
            <Icon name="place" size={18} /> Huế, dành thời gian cho những điều
            bạn thích
          </span>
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
                  <h3>Trải nghiệm yêu thích</h3>
                  <div className="interest-options">
                    {interestsList.map((i) => (
                      <button
                        type="button"
                        key={i}
                        aria-pressed={interests.includes(i)}
                        onClick={() =>
                          setInterests((current) =>
                            current.includes(i)
                              ? current.filter((x) => x !== i)
                              : [...current, i],
                          )
                        }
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
                        onClick={() => setStyle(s)}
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
                        onClick={() => setGroup(g)}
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
                  <p>
                    Các lựa chọn ở trên quyết định lịch trình. Mô tả được lưu
                    cùng chuyến đi, chưa được AI diễn giải.
                  </p>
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
                  <strong>Gợi ý từ dữ liệu TripMate</strong>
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
                  <p>
                    {budget
                      ? `Ngân sách ${Number(budget).toLocaleString("vi-VN")} VND · ${totalCents > Number(budget) * 100 ? "Phần đã biết vượt ngân sách" : missing ? "Chưa đủ giá để kết luận phù hợp ngân sách" : "Phần đã nhập nằm trong ngân sách; chưa gồm các chi phí phát sinh"}`
                      : "Chưa đặt ngân sách."}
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
                        {day.items.map((item, ii) => (
                          <article
                            className="itinerary-item"
                            key={`${item.placeId}:${ii}`}
                          >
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
                        ))}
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
                  <button
                    type="button"
                    className="button primary"
                    onClick={() => dialog.current?.close()}
                  >
                    Hoàn tất
                  </button>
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
