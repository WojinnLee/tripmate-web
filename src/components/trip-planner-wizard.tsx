"use client";
import { useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import {
  ArrowRight,
  Check,
  X,
  MapPin,
  Users,
  Heart,
  User,
  Sparkles,
} from "lucide-react";
const destinations = [
  { name: "Hạ Long", image: "ha-long", note: "Vịnh biển & thiên nhiên" },
  { name: "Đà Nẵng", image: "da-nang", note: "Biển xanh & thành phố" },
  { name: "Huế", image: "hue", note: "Di sản & ẩm thực" },
];
const interestsList = [
  "Ẩm thực",
  "Biển",
  "Thiên nhiên",
  "Văn hóa / lịch sử",
  "Khám phá thành phố",
  "Nghỉ dưỡng",
];
const steps = ["Điểm đến", "Cách bạn đi", "Xem lại & lưu"];
export function TripPlannerWizard() {
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0),
    [selected, setSelected] = useState<string[]>([]),
    [interests, setInterests] = useState<string[]>([]);
  const [start, setStart] = useState(""),
    [end, setEnd] = useState(""),
    [style, setStyle] = useState("Cân bằng"),
    [group, setGroup] = useState("Cặp đôi");
  const [adults, setAdults] = useState(2),
    [children, setChildren] = useState(0),
    [budget, setBudget] = useState(""),
    [description, setDescription] = useState("");
  const [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [saved, setSaved] = useState(false);
  const days = (Date.parse(end) - Date.parse(start)) / 86400000 + 1;
  function toggle(
    value: string,
    values: string[],
    update: (v: string[]) => void,
  ) {
    update(
      values.includes(value)
        ? values.filter((x) => x !== value)
        : [...values, value],
    );
  }
  function go(next: number) {
    setStep(next);
    setMessage("");
    content.current?.scrollTo({ top: 0 });
    requestAnimationFrame(() => content.current?.focus());
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (step === 0) {
      if (!selected.length) {
        setMessage("Chọn ít nhất một điểm đến cho chuyến đi.");
        return;
      }
      if (!Number.isFinite(days) || days < 1 || days > 90) {
        setMessage("Ngày kết thúc phải từ ngày bắt đầu, trong tối đa 90 ngày.");
        return;
      }
      go(1);
      return;
    }
    if (step === 1) {
      go(2);
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const r = await fetch("/api/trips", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-TripMate-CSRF": "1" },
        body: JSON.stringify({
          title: `Chuyến đi ${selected.join(" · ")}`,
          startDate: start,
          endDate: end,
          ...(budget ? { estimatedBudget: budget } : {}),
          currency: "VND",
          status: "DRAFT",
          description: [
            `Điểm đến: ${selected.join(", ")}`,
            `Sở thích: ${interests.join(", ") || "Chưa chọn"}`,
            `Phong cách: ${style}. Nhóm: ${group}.`,
            `${adults} người lớn, ${children} trẻ em.`,
            description,
          ].join("\n"),
        }),
      });
      const b = await r.json();
      if (!r.ok || !b.success)
        throw Error(
          r.status === 401
            ? "Vui lòng đăng nhập ở menu Tài khoản, rồi quay lại lưu. Thông tin bạn đã nhập vẫn được giữ."
            : b.message || "Không thể lưu. Vui lòng thử lại.",
        );
      setSaved(true);
      setMessage("Đã lưu nhu cầu vào bản nháp chuyến đi của bạn.");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Không thể kết nối. Vui lòng thử lại.",
      );
    } finally {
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
            <Sparkles size={16} /> TRIP PLANNER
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
          <button
            className="button primary"
            onClick={() => dialog.current?.showModal()}
          >
            Lên kế hoạch chuyến đi <ArrowRight size={18} />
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
            <MapPin size={16} /> Huế, dành thời gian cho những điều bạn thích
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
            <X size={22} />
          </button>
        </div>
        <ol className="planner-stepper">
          {steps.map((label, i) => (
            <li
              key={label}
              aria-current={step === i ? "step" : undefined}
              className={i <= step ? "is-active" : ""}
            >
              <span>{i < step ? <Check size={15} /> : i + 1}</span>
              <strong>{label}</strong>
            </li>
          ))}
        </ol>
        <form onSubmit={submit}>
          <div className="planner-content" ref={content} tabIndex={-1}>
            {step === 0 && (
              <>
                <section className="planner-group">
                  <h3>Bạn muốn đi đâu?</h3>
                  <p>Chọn một hoặc nhiều điểm đến cho hành trình.</p>
                  <div className="planner-destinations">
                    {destinations.map((d) => (
                      <button
                        type="button"
                        className={selected.includes(d.name) ? "selected" : ""}
                        aria-pressed={selected.includes(d.name)}
                        key={d.name}
                        onClick={() => toggle(d.name, selected, setSelected)}
                      >
                        <div className="planner-destination-photo">
                          <Image
                            src={`/images/travel/${d.image}.jpg`}
                            alt=""
                            fill
                            sizes="280px"
                          />
                          {selected.includes(d.name) && (
                            <span className="selection-check">
                              <Check size={16} />
                            </span>
                          )}
                        </div>
                        <strong>{d.name}</strong>
                        <span>{d.note}</span>
                      </button>
                    ))}
                  </div>
                </section>
                <section className="planner-group">
                  <h3>Thời gian dành cho chuyến đi</h3>
                  <p>Chọn ngày cụ thể để lưu kế hoạch của bạn.</p>
                  <div className="planner-fields">
                    <label>
                      Ngày bắt đầu
                      <input
                        type="date"
                        required
                        value={start}
                        onChange={(e) => setStart(e.target.value)}
                      />
                    </label>
                    <label>
                      Ngày kết thúc
                      <input
                        type="date"
                        min={start}
                        required
                        value={end}
                        onChange={(e) => setEnd(e.target.value)}
                      />
                    </label>
                  </div>
                </section>
              </>
            )}
            {step === 1 && (
              <>
                <section className="planner-group">
                  <h3>Điều gì khiến bạn háo hức?</h3>
                  <p>Chọn những trải nghiệm bạn yêu thích.</p>
                  <div className="interest-options">
                    {interestsList.map((i) => (
                      <button
                        type="button"
                        aria-pressed={interests.includes(i)}
                        key={i}
                        onClick={() => toggle(i, interests, setInterests)}
                      >
                        {i}
                      </button>
                    ))}
                  </div>
                  <h3 className="planner-subheading">Nhịp đi của bạn</h3>
                  <div className="planner-options">
                    {["Thư giãn", "Cân bằng", "Năng động"].map((s) => (
                      <button
                        type="button"
                        aria-pressed={style === s}
                        key={s}
                        onClick={() => setStyle(s)}
                      >
                        {s}
                        {style === s && <Check size={16} />}
                      </button>
                    ))}
                  </div>
                </section>
                <section className="planner-group">
                  <h3>Bạn đi cùng ai?</h3>
                  <div className="planner-options companions">
                    {[
                      { label: "Một mình", icon: User },
                      { label: "Cặp đôi", icon: Heart },
                      { label: "Gia đình", icon: Users },
                      { label: "Bạn bè", icon: Users },
                    ].map(({ label, icon: Icon }) => (
                      <button
                        type="button"
                        aria-pressed={group === label}
                        key={label}
                        onClick={() => setGroup(label)}
                      >
                        <Icon size={20} />
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="planner-fields">
                    <label>
                      Người lớn
                      <input
                        type="number"
                        min={1}
                        max={100}
                        required
                        value={adults}
                        onChange={(e) => setAdults(Number(e.target.value))}
                      />
                    </label>
                    <label>
                      Trẻ em
                      <input
                        type="number"
                        min={0}
                        max={100}
                        required
                        value={children}
                        onChange={(e) => setChildren(Number(e.target.value))}
                      />
                    </label>
                  </div>
                </section>
                <section className="planner-group">
                  <h3>Ngân sách & mong muốn</h3>
                  <label>
                    Tổng ngân sách dự kiến (VND)
                    <input
                      type="number"
                      min={0}
                      max={999999999999}
                      step={1}
                      value={budget}
                      placeholder="Ví dụ: 3.000.000"
                      onChange={(e) => setBudget(e.target.value)}
                    />
                  </label>
                  <label>
                    Mô tả chuyến đi bạn mong muốn
                    <textarea
                      rows={3}
                      maxLength={3500}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Bạn muốn trải nghiệm gì? Có yêu cầu về ăn uống, di chuyển hay nghỉ ngơi không?"
                    />
                  </label>
                </section>
              </>
            )}
            {step === 2 && (
              <section className="planner-group planner-review">
                <span className="planner-eyebrow">
                  SẴN SÀNG CHO MỘT KHỞI ĐẦU MỚI
                </span>
                <h3>{selected.join(" · ")}</h3>
                <dl>
                  <div>
                    <dt>Thời gian</dt>
                    <dd>
                      {start.split("-").reverse().join("/")} —{" "}
                      {end.split("-").reverse().join("/")} · {days} ngày
                    </dd>
                  </div>
                  <div>
                    <dt>Người đồng hành</dt>
                    <dd>
                      {group} · {adults} người lớn
                      {children > 0 ? `, ${children} trẻ em` : ""}
                    </dd>
                  </div>
                  <div>
                    <dt>Trải nghiệm</dt>
                    <dd>
                      {style}
                      {interests.length ? ` · ${interests.join(", ")}` : ""}
                    </dd>
                  </div>
                  <div>
                    <dt>Ngân sách dự kiến</dt>
                    <dd>
                      {budget
                        ? `${Number(budget).toLocaleString("vi-VN")} VND`
                        : "Chưa xác định"}
                    </dd>
                  </div>
                  {description && (
                    <div>
                      <dt>Mong muốn của bạn</dt>
                      <dd>{description}</dd>
                    </div>
                  )}
                </dl>
                <p className="planner-ai-note">
                  <Sparkles size={18} />
                  Gợi ý bằng AI chưa được kích hoạt. Bạn có thể lưu nhu cầu
                  thành bản nháp; bước này chưa tạo lịch trình hay đặt dịch vụ.
                </p>
              </section>
            )}
            {message && (
              <p className="planner-message" role="status">
                {message}
              </p>
            )}
          </div>
          <div className="planner-actions">
            <span>Bước {step + 1} / 3</span>
            <div>
              {step > 0 && !saved && (
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy}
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
                  Hoàn tất <Check size={18} />
                </button>
              ) : (
                <button className="button primary" disabled={busy}>
                  {busy
                    ? "Đang lưu…"
                    : step === 2
                      ? "Xác nhận lưu bản nháp"
                      : "Tiếp tục"}
                  <ArrowRight size={18} />
                </button>
              )}
            </div>
          </div>
        </form>
      </dialog>
    </>
  );
}
