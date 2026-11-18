"use client";

import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { Icon } from "./ui/icon";

const WEEKDAYS_VN = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"] as const;
const MEAL_TIME_PRESETS = [
  "11:00",
  "11:30",
  "12:00",
  "12:30",
  "13:00",
  "17:30",
  "18:00",
  "18:30",
  "19:00",
  "19:30",
  "20:00",
  "20:30",
] as const;
const RESTAURANT_PARTY_PRESETS = [1, 2, 3, 4, 5, 6, 8, 10] as const;

function parseISOParts(iso: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function toISO(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function addDaysISO(iso: string, days: number): string {
  const parts = parseISOParts(iso);
  if (!parts) return "";
  const utc = Date.UTC(parts.year, parts.month - 1, parts.day + days);
  return new Date(utc).toISOString().slice(0, 10);
}

export function daysBetweenISO(start: string, end: string): number {
  const a = parseISOParts(start);
  const b = parseISOParts(end);
  if (!a || !b) return 0;
  const utcA = Date.UTC(a.year, a.month - 1, a.day);
  const utcB = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((utcB - utcA) / 86400000);
}

function formatDateShort(iso: string): string {
  const parts = parseISOParts(iso);
  if (!parts) return "";
  return `${pad2(parts.day)}/${pad2(parts.month)}/${parts.year}`;
}

function addMonths(year: number, month: number, delta: number): { year: number; month: number } {
  const total = year * 12 + (month - 1) + delta;
  return { year: Math.floor(total / 12), month: (total % 12) + 1 };
}

function buildMonthCells(year: number, month: number): Array<{ iso: string; day: number } | null> {
  const firstDay = new Date(Date.UTC(year, month - 1, 1));
  const leadingEmpty = (firstDay.getUTCDay() + 6) % 7; // Monday = 0
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: Array<{ iso: string; day: number } | null> = [];
  for (let i = 0; i < leadingEmpty; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ iso: toISO(year, month, d), day: d });
  }
  return cells;
}

function addOneHourTime(time: string): string {
  const match = /^(\d{2}):(\d{2})$/.exec(time);
  if (!match) return "13:00";
  const mins = Math.min(23 * 60 + 59, Number(match[1]) * 60 + Number(match[2]) + 60);
  return `${pad2(Math.floor(mins / 60))}:${pad2(mins % 60)}`;
}

function usePopover(
  rootRef: RefObject<HTMLDivElement | null>,
  triggerRef: RefObject<HTMLButtonElement | null>,
) {
  const [open, setOpen] = useState(false);
  const [above, setAbove] = useState(false);

  function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = rootRef.current?.getBoundingClientRect();
    if (rect) {
      const below = window.innerHeight - rect.bottom - 16;
      const top = rect.top - 16;
      setAbove(below < 280 && top > below);
    }
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(e: PointerEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, rootRef, triggerRef]);

  return { open, setOpen, above, toggle };
}

function CalendarMonth({
  year,
  month,
  minDate,
  startDate,
  endDate,
  hoverDate,
  onHoverDate,
  onSelectDate,
}: {
  year: number;
  month: number;
  minDate: string;
  startDate: string;
  endDate?: string;
  hoverDate?: string;
  onHoverDate?: (iso: string) => void;
  onSelectDate: (iso: string) => void;
}) {
  const cells = buildMonthCells(year, month);
  const previewEnd =
    startDate && !endDate && hoverDate && hoverDate > startDate ? hoverDate : endDate;

  return (
    <div className="calendar-month">
      <div className="calendar-month-title">
        Tháng {month}, {year}
      </div>
      <div className="calendar-weekdays" aria-hidden="true">
        {WEEKDAYS_VN.map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      <div className="calendar-days" role="grid" aria-label={`Tháng ${month} năm ${year}`}>
        {cells.map((cell, idx) => {
          if (!cell) return <span className="calendar-empty" key={`empty-${idx}`} />;
          const disabled = cell.iso < minDate;
          const isStart = cell.iso === startDate;
          const isEnd = Boolean(endDate && cell.iso === endDate);
          const isToday = cell.iso === minDate;
          const inRange = Boolean(
            startDate &&
              previewEnd &&
              cell.iso > startDate &&
              cell.iso < previewEnd,
          );
          return (
            <button
              key={cell.iso}
              type="button"
              disabled={disabled}
              aria-pressed={isStart || isEnd}
              aria-label={formatDateShort(cell.iso)}
              className={[
                "calendar-day",
                isToday ? "is-today" : "",
                isStart ? "is-selected is-range-start" : "",
                isEnd ? "is-selected is-range-end" : "",
                inRange ? "is-in-range" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              onMouseEnter={() => onHoverDate?.(cell.iso)}
              onClick={() => onSelectDate(cell.iso)}
            >
              {cell.day}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function initialViewMonth(startDate: string, minDate: string): { year: number; month: number } {
  const p = parseISOParts(startDate) ?? parseISOParts(minDate);
  return p ? { year: p.year, month: p.month } : { year: 2026, month: 11 };
}

export function HotelDateRangeField({
  startDate,
  endDate,
  minDate,
  onStartDateChange,
  onEndDateChange,
}: {
  startDate: string;
  endDate: string;
  minDate: string;
  onStartDateChange: (value: string) => void;
  onEndDateChange: (value: string) => void;
}) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const { open, setOpen, above, toggle } = usePopover(rootRef, triggerRef);
  const [view, setView] = useState(() => initialViewMonth(startDate, minDate));
  const [hoverDate, setHoverDate] = useState("");
  const [rangeHint, setRangeHint] = useState("");

  const nights = startDate && endDate ? daysBetweenISO(startDate, endDate) : 0;
  const secondMonth = addMonths(view.year, view.month, 1);
  const minParts = parseISOParts(minDate);
  const canPrev =
    !minParts ||
    view.year > minParts.year ||
    (view.year === minParts.year && view.month > minParts.month);

  function handleDayClick(iso: string) {
    setRangeHint("");
    if (!startDate || (startDate && endDate) || iso <= startDate) {
      onStartDateChange(iso);
      onEndDateChange("");
      return;
    }
    const diff = daysBetweenISO(startDate, iso);
    if (diff > 31) {
      setRangeHint("Tối đa 31 đêm mỗi lần tìm kiếm.");
      return;
    }
    onEndDateChange(iso);
    setHoverDate("");
    setOpen(false);
  }

  return (
    <div
      ref={rootRef}
      className={`search-segment date-range-field ${open ? "is-open" : ""}`}
    >
      <span className="segment-icon" aria-hidden="true">
        <Icon name="date" size={18} />
      </span>
      <div className="segment-content">
        <span className="segment-label" id={`${id}-label`}>
          Nhận phòng — Trả phòng
        </span>
        <button
          ref={triggerRef}
          type="button"
          className="segment-trigger"
          aria-labelledby={`${id}-label ${id}-value`}
          aria-expanded={open}
          aria-haspopup="dialog"
          onClick={toggle}
        >
          <span id={`${id}-value`} className="segment-trigger-text">
            {startDate && endDate ? (
              <>
                {formatDateShort(startDate)} — {formatDateShort(endDate)}
              </>
            ) : startDate ? (
              <>
                {formatDateShort(startDate)} —{" "}
                <span className="segment-placeholder">Chọn trả phòng</span>
              </>
            ) : (
              <span className="segment-placeholder">
                Chọn ngày nhận — trả phòng
              </span>
            )}
          </span>
          {nights > 0 && <span className="segment-badge">{nights} đêm</span>}
        </button>
        <input
          type="date"
          name="startDate"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          min={minDate}
          value={startDate}
          onChange={(e) => onStartDateChange(e.target.value)}
        />
        <input
          type="date"
          name="endDate"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          min={startDate ? addDaysISO(startDate, 1) : minDate}
          value={endDate}
          onChange={(e) => onEndDateChange(e.target.value)}
        />
      </div>

      {open && (
        <div
          role="dialog"
          aria-label="Chọn ngày nhận phòng và trả phòng"
          className="search-popover calendar-popover calendar-popover-dual"
          style={
            above ? { top: "auto", bottom: "calc(100% + 10px)" } : undefined
          }
          onMouseLeave={() => setHoverDate("")}
        >
          <div className="calendar-nav">
            <button
              type="button"
              className="calendar-nav-btn"
              aria-label="Tháng trước"
              disabled={!canPrev}
              onClick={() => setView((v) => addMonths(v.year, v.month, -1))}
            >
              <Icon name="previous" size={18} />
            </button>
            <span className="calendar-nav-hint">
              {!startDate
                ? "Chọn ngày nhận phòng"
                : !endDate
                  ? "Chọn ngày trả phòng"
                  : `${nights} đêm (${formatDateShort(startDate)} — ${formatDateShort(endDate)})`}
            </span>
            <button
              type="button"
              className="calendar-nav-btn"
              aria-label="Tháng sau"
              onClick={() => setView((v) => addMonths(v.year, v.month, 1))}
            >
              <Icon name="next" size={18} />
            </button>
          </div>
          <div className="calendar-months-grid">
            <CalendarMonth
              year={view.year}
              month={view.month}
              minDate={minDate}
              startDate={startDate}
              endDate={endDate}
              hoverDate={hoverDate}
              onHoverDate={setHoverDate}
              onSelectDate={handleDayClick}
            />
            <div className="calendar-second-month">
              <CalendarMonth
                year={secondMonth.year}
                month={secondMonth.month}
                minDate={minDate}
                startDate={startDate}
                endDate={endDate}
                hoverDate={hoverDate}
                onHoverDate={setHoverDate}
                onSelectDate={handleDayClick}
              />
            </div>
          </div>
          {rangeHint && (
            <p className="popover-hint is-error" role="status">
              {rangeHint}
            </p>
          )}
          <div className="popover-footer">
            <button
              type="button"
              className="popover-text-btn"
              onClick={() => {
                onStartDateChange("");
                onEndDateChange("");
                setRangeHint("");
              }}
            >
              Xóa ngày
            </button>
            <button
              type="button"
              className="button primary popover-done-btn"
              onClick={() => setOpen(false)}
            >
              Xong
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function RestaurantDateTimeField({
  startDate,
  startTime,
  endTime,
  minDate,
  onStartDateChange,
  onStartTimeChange,
  onEndTimeChange,
}: {
  startDate: string;
  startTime: string;
  endTime: string;
  minDate: string;
  onStartDateChange: (value: string) => void;
  onStartTimeChange: (value: string) => void;
  onEndTimeChange: (value: string) => void;
}) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const { open, setOpen, above, toggle } = usePopover(rootRef, triggerRef);
  const [view, setView] = useState(() => initialViewMonth(startDate, minDate));

  const minParts = parseISOParts(minDate);
  const canPrev =
    !minParts ||
    view.year > minParts.year ||
    (view.year === minParts.year && view.month > minParts.month);

  function pickPreset(time: string) {
    onStartTimeChange(time);
    onEndTimeChange(addOneHourTime(time));
  }

  return (
    <div
      ref={rootRef}
      className={`search-segment datetime-field ${open ? "is-open" : ""}`}
    >
      <span className="segment-icon" aria-hidden="true">
        <Icon name="date" size={18} />
      </span>
      <div className="segment-content">
        <span className="segment-label" id={`${id}-label`}>
          Ngày dùng bữa — Giờ
        </span>
        <button
          ref={triggerRef}
          type="button"
          className="segment-trigger"
          aria-labelledby={`${id}-label ${id}-value`}
          aria-expanded={open}
          aria-haspopup="dialog"
          onClick={toggle}
        >
          <span id={`${id}-value`} className="segment-trigger-text">
            {startDate ? (
              `${formatDateShort(startDate)} · ${startTime} – ${endTime}`
            ) : (
              <span className="segment-placeholder">
                Chọn ngày dùng bữa — {startTime}
              </span>
            )}
          </span>
          <Icon name="expand" size={16} className="segment-chevron" />
        </button>
        <input
          type="date"
          name="startDate"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          min={minDate}
          value={startDate}
          onChange={(e) => onStartDateChange(e.target.value)}
        />
        <input
          type="time"
          name="startTime"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          value={startTime}
          onChange={(e) => onStartTimeChange(e.target.value)}
        />
        <input
          type="time"
          name="endTime"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          value={endTime}
          onChange={(e) => onEndTimeChange(e.target.value)}
        />
      </div>

      {open && (
        <div
          role="dialog"
          aria-label="Chọn ngày và giờ dùng bữa"
          className="search-popover datetime-popover"
          style={
            above ? { top: "auto", bottom: "calc(100% + 10px)" } : undefined
          }
        >
          <div className="datetime-popover-grid">
            <div className="datetime-calendar-col">
              <div className="calendar-nav">
                <button
                  type="button"
                  className="calendar-nav-btn"
                  aria-label="Tháng trước"
                  disabled={!canPrev}
                  onClick={() => setView((v) => addMonths(v.year, v.month, -1))}
                >
                  <Icon name="previous" size={18} />
                </button>
                <span className="calendar-nav-hint">Ngày dùng bữa</span>
                <button
                  type="button"
                  className="calendar-nav-btn"
                  aria-label="Tháng sau"
                  onClick={() => setView((v) => addMonths(v.year, v.month, 1))}
                >
                  <Icon name="next" size={18} />
                </button>
              </div>
              <CalendarMonth
                year={view.year}
                month={view.month}
                minDate={minDate}
                startDate={startDate}
                onSelectDate={(iso) => onStartDateChange(iso)}
              />
            </div>

            <div className="datetime-time-col">
              <div className="time-col-heading">
                <Icon name="time" size={16} />
                <span>Giờ bắt đầu phổ biến</span>
              </div>
              <div className="time-preset-grid">
                {MEAL_TIME_PRESETS.map((slot) => (
                  <button
                    key={slot}
                    type="button"
                    aria-pressed={startTime === slot}
                    className={`time-preset-btn ${startTime === slot ? "is-selected" : ""}`}
                    onClick={() => pickPreset(slot)}
                  >
                    {slot}
                  </button>
                ))}
              </div>
              <div className="time-inputs-row">
                <label className="time-input-box">
                  <span>Bắt đầu</span>
                  <input
                    type="time"
                    value={startTime}
                    onChange={(e) => onStartTimeChange(e.target.value)}
                  />
                </label>
                <label className="time-input-box">
                  <span>Kết thúc</span>
                  <input
                    type="time"
                    value={endTime}
                    onChange={(e) => onEndTimeChange(e.target.value)}
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="popover-footer">
            <span className="popover-summary-note">
              {startDate
                ? `${formatDateShort(startDate)} · ${startTime} – ${endTime}`
                : "Chưa chọn ngày"}
            </span>
            <button
              type="button"
              className="button primary popover-done-btn"
              onClick={() => setOpen(false)}
            >
              Xong
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function AttractionDateField({
  startDate,
  minDate,
  onStartDateChange,
}: {
  startDate: string;
  minDate: string;
  onStartDateChange: (value: string) => void;
}) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const { open, setOpen, above, toggle } = usePopover(rootRef, triggerRef);
  const [view, setView] = useState(() => initialViewMonth(startDate, minDate));

  const minParts = parseISOParts(minDate);
  const canPrev =
    !minParts ||
    view.year > minParts.year ||
    (view.year === minParts.year && view.month > minParts.month);

  return (
    <div
      ref={rootRef}
      className={`search-segment date-field ${open ? "is-open" : ""}`}
    >
      <span className="segment-icon" aria-hidden="true">
        <Icon name="date" size={18} />
      </span>
      <div className="segment-content">
        <span className="segment-label" id={`${id}-label`}>
          Ngày tham quan
        </span>
        <button
          ref={triggerRef}
          type="button"
          className="segment-trigger"
          aria-labelledby={`${id}-label ${id}-value`}
          aria-expanded={open}
          aria-haspopup="dialog"
          onClick={toggle}
        >
          <span id={`${id}-value`} className="segment-trigger-text">
            {startDate ? (
              formatDateShort(startDate)
            ) : (
              <span className="segment-placeholder">Chọn ngày tham quan</span>
            )}
          </span>
          <Icon name="expand" size={16} className="segment-chevron" />
        </button>
        <input
          type="date"
          name="startDate"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          min={minDate}
          value={startDate}
          onChange={(e) => onStartDateChange(e.target.value)}
        />
      </div>

      {open && (
        <div
          role="dialog"
          aria-label="Chọn ngày tham quan"
          className="search-popover calendar-popover calendar-popover-single"
          style={
            above ? { top: "auto", bottom: "calc(100% + 10px)" } : undefined
          }
        >
          <div className="calendar-nav">
            <button
              type="button"
              className="calendar-nav-btn"
              aria-label="Tháng trước"
              disabled={!canPrev}
              onClick={() => setView((v) => addMonths(v.year, v.month, -1))}
            >
              <Icon name="previous" size={18} />
            </button>
            <span className="calendar-nav-hint">Chọn ngày tham quan</span>
            <button
              type="button"
              className="calendar-nav-btn"
              aria-label="Tháng sau"
              onClick={() => setView((v) => addMonths(v.year, v.month, 1))}
            >
              <Icon name="next" size={18} />
            </button>
          </div>
          <CalendarMonth
            year={view.year}
            month={view.month}
            minDate={minDate}
            startDate={startDate}
            onSelectDate={(iso) => {
              onStartDateChange(iso);
              setOpen(false);
            }}
          />
        </div>
      )}
    </div>
  );
}

function StepperRow({
  label,
  hint,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  onChange: (next: number) => void;
}) {
  return (
    <div className="stepper-row">
      <div className="stepper-label">
        <strong>{label}</strong>
        {hint && <small>{hint}</small>}
      </div>
      <div className="stepper-controls">
        <button
          type="button"
          className="stepper-btn"
          aria-label={`Giảm ${label}`}
          disabled={value <= min}
          onClick={() => onChange(Math.max(min, value - 1))}
        >
          <Icon name="minus" size={16} />
        </button>
        <span className="stepper-count" aria-live="polite">
          {value}
        </span>
        <button
          type="button"
          className="stepper-btn"
          aria-label={`Tăng ${label}`}
          disabled={value >= max}
          onClick={() => onChange(Math.min(max, value + 1))}
        >
          <Icon name="plus" size={16} />
        </button>
      </div>
    </div>
  );
}

function clampInt(raw: string, min: number, max: number, fallback: number): number {
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function HotelPartyField({
  rooms,
  adults,
  childrenCount,
  onRoomsChange,
  onAdultsChange,
  onChildrenChange,
}: {
  rooms: number;
  adults: number;
  childrenCount: number;
  onRoomsChange: (value: number) => void;
  onAdultsChange: (value: number) => void;
  onChildrenChange: (value: number) => void;
}) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const { open, setOpen, above, toggle } = usePopover(rootRef, triggerRef);

  const summary = `${rooms} Phòng, ${adults} Người lớn, ${childrenCount} Trẻ em`;

  return (
    <div
      ref={rootRef}
      className={`search-segment party-field ${open ? "is-open" : ""}`}
    >
      <span className="segment-icon" aria-hidden="true">
        <Icon name="members" size={18} />
      </span>
      <div className="segment-content">
        <span className="segment-label" id={`${id}-label`}>
          Phòng &amp; Khách
        </span>
        <button
          ref={triggerRef}
          type="button"
          className="segment-trigger"
          aria-labelledby={`${id}-label ${id}-value`}
          aria-expanded={open}
          aria-haspopup="dialog"
          onClick={toggle}
        >
          <span id={`${id}-value`} className="segment-trigger-text">
            {summary}
          </span>
          <Icon name="expand" size={16} className="segment-chevron" />
        </button>
        <input
          type="number"
          name="rooms"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          min={1}
          max={100}
          value={rooms}
          onChange={(e) => onRoomsChange(clampInt(e.target.value, 1, 100, 1))}
        />
        <input
          type="number"
          name="adults"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          min={1}
          max={1000}
          value={adults}
          onChange={(e) => onAdultsChange(clampInt(e.target.value, 1, 1000, 2))}
        />
        <input
          type="number"
          name="children"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          min={0}
          max={1000}
          value={childrenCount}
          onChange={(e) => onChildrenChange(clampInt(e.target.value, 0, 1000, 0))}
        />
      </div>

      {open && (
        <div
          role="dialog"
          aria-label="Chọn số phòng và số khách"
          className="search-popover party-popover"
          style={
            above ? { top: "auto", bottom: "calc(100% + 10px)" } : undefined
          }
        >
          <p className="choice-heading">Số phòng &amp; hành khách</p>
          <div className="stepper-list">
            <StepperRow
              label="Phòng"
              value={rooms}
              min={1}
              max={100}
              onChange={onRoomsChange}
            />
            <StepperRow
              label="Người lớn"
              hint="Từ 18 tuổi trở lên"
              value={adults}
              min={1}
              max={1000}
              onChange={onAdultsChange}
            />
            <StepperRow
              label="Trẻ em"
              hint="0 – 17 tuổi"
              value={childrenCount}
              min={0}
              max={1000}
              onChange={onChildrenChange}
            />
          </div>
          <div className="popover-footer">
            <span className="popover-summary-note">{summary}</span>
            <button
              type="button"
              className="button primary popover-done-btn"
              onClick={() => setOpen(false)}
            >
              Xong
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function RestaurantPartyField({
  guestCount,
  onGuestCountChange,
}: {
  guestCount: number;
  onGuestCountChange: (value: number) => void;
}) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const { open, setOpen, above, toggle } = usePopover(rootRef, triggerRef);

  return (
    <div
      ref={rootRef}
      className={`search-segment party-field ${open ? "is-open" : ""}`}
    >
      <span className="segment-icon" aria-hidden="true">
        <Icon name="members" size={18} />
      </span>
      <div className="segment-content">
        <span className="segment-label" id={`${id}-label`}>
          Số lượng khách
        </span>
        <button
          ref={triggerRef}
          type="button"
          className="segment-trigger"
          aria-label={`Số lượng khách (ví dụ: 2 người), đang chọn ${guestCount} người`}
          aria-expanded={open}
          aria-haspopup="dialog"
          onClick={toggle}
        >
          <span id={`${id}-value`} className="segment-trigger-text">
            {guestCount} người
          </span>
          <Icon name="expand" size={16} className="segment-chevron" />
        </button>
        <input
          type="number"
          name="guestCount"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          min={1}
          max={1000}
          value={guestCount}
          onChange={(e) => onGuestCountChange(clampInt(e.target.value, 1, 1000, 2))}
        />
      </div>

      {open && (
        <div
          role="dialog"
          aria-label="Số lượng khách (ví dụ: 2 người)"
          className="search-popover party-popover"
          style={
            above ? { top: "auto", bottom: "calc(100% + 10px)" } : undefined
          }
        >
          <p className="choice-heading">Số lượng khách (ví dụ: 2 người)</p>
          <div className="party-preset-grid">
            {RESTAURANT_PARTY_PRESETS.map((count) => (
              <button
                key={count}
                type="button"
                aria-pressed={guestCount === count}
                className={`party-preset-btn ${guestCount === count ? "is-selected" : ""}`}
                onClick={() => {
                  onGuestCountChange(count);
                  setOpen(false);
                }}
              >
                <span>{count} người</span>
                {guestCount === count && <Icon name="done" size={16} />}
              </button>
            ))}
          </div>
          <div className="stepper-list stepper-list-bordered">
            <StepperRow
              label="Tùy chỉnh số khách"
              value={guestCount}
              min={1}
              max={1000}
              onChange={onGuestCountChange}
            />
          </div>
          <div className="popover-footer">
            <span className="popover-summary-note">{guestCount} người</span>
            <button
              type="button"
              className="button primary popover-done-btn"
              onClick={() => setOpen(false)}
            >
              Xong
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function AttractionTicketField({
  adults,
  childrenCount,
  onAdultsChange,
  onChildrenChange,
}: {
  adults: number;
  childrenCount: number;
  onAdultsChange: (value: number) => void;
  onChildrenChange: (value: number) => void;
}) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const { open, setOpen, above, toggle } = usePopover(rootRef, triggerRef);

  const total = adults + childrenCount;
  const summary = `${total} vé (${adults} Người lớn, ${childrenCount} Trẻ em)`;

  function handleQuantityInput(nextTotal: number) {
    const safeTotal = Math.max(1, Math.min(1000, nextTotal));
    const nextAdults = Math.max(1, safeTotal - childrenCount);
    onAdultsChange(nextAdults);
  }

  return (
    <div
      ref={rootRef}
      className={`search-segment party-field ${open ? "is-open" : ""}`}
    >
      <span className="segment-icon" aria-hidden="true">
        <Icon name="booking" size={18} />
      </span>
      <div className="segment-content">
        <span className="segment-label" id={`${id}-label`}>
          Số lượng vé
        </span>
        <button
          ref={triggerRef}
          type="button"
          className="segment-trigger"
          aria-label={`Số lượng vé (Người lớn, Trẻ em), đang chọn ${summary}`}
          aria-expanded={open}
          aria-haspopup="dialog"
          onClick={toggle}
        >
          <span id={`${id}-value`} className="segment-trigger-text">
            {summary}
          </span>
          <Icon name="expand" size={16} className="segment-chevron" />
        </button>
        <input
          type="number"
          name="quantity"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          min={1}
          max={1000}
          value={total}
          onChange={(e) => handleQuantityInput(clampInt(e.target.value, 1, 1000, 1))}
        />
        <input
          type="number"
          name="adults"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          min={1}
          max={1000}
          value={adults}
          onChange={(e) => onAdultsChange(clampInt(e.target.value, 1, 1000, 1))}
        />
        <input
          type="number"
          name="children"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          min={0}
          max={1000}
          value={childrenCount}
          onChange={(e) => onChildrenChange(clampInt(e.target.value, 0, 1000, 0))}
        />
      </div>

      {open && (
        <div
          role="dialog"
          aria-label="Chọn số lượng vé (Người lớn, Trẻ em)"
          className="search-popover party-popover"
          style={
            above ? { top: "auto", bottom: "calc(100% + 10px)" } : undefined
          }
        >
          <p className="choice-heading">Số lượng vé (Người lớn, Trẻ em)</p>
          <div className="stepper-list">
            <StepperRow
              label="Người lớn"
              hint="Từ 12 tuổi trở lên"
              value={adults}
              min={1}
              max={1000}
              onChange={onAdultsChange}
            />
            <StepperRow
              label="Trẻ em"
              hint="Dưới 12 tuổi"
              value={childrenCount}
              min={0}
              max={1000}
              onChange={onChildrenChange}
            />
          </div>
          <div className="popover-footer">
            <span className="popover-summary-note">Tổng: {total} vé</span>
            <button
              type="button"
              className="button primary popover-done-btn"
              onClick={() => setOpen(false)}
            >
              Xong
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
