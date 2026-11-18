"use client";
import { useEffect, useId, useRef, useState } from "react";
import { Icon, type IconName } from "./ui/icon";
import { api } from "@/lib/client-api";

type Option = { value: string; label: string };

const destinationCopy: Record<
  string,
  { label: string; placeholder: string }
> = {
  hotels: {
    label: "Điểm đến",
    placeholder: "Thành phố, khu vực...",
  },
  restaurants: {
    label: "Địa điểm & món ăn",
    placeholder: "Khu vực, món ăn, hoặc tên nhà hàng...",
  },
  attractions: {
    label: "Điểm đến",
    placeholder: "Thành phố hoặc điểm tham quan...",
  },
};

function Choice({
  name,
  label,
  placeholder,
  initialValue,
  options,
  editable = false,
  loading = false,
  error = false,
  retry,
  onValueChange,
  icon,
  className = "",
}: {
  name: string;
  label: string;
  placeholder?: string;
  initialValue: string;
  options: Option[];
  editable?: boolean;
  loading?: boolean;
  error?: boolean;
  retry?: () => void;
  onValueChange: (value: string) => void;
  icon?: IconName;
  className?: string;
}) {
  const id = useId(),
    root = useRef<HTMLDivElement>(null),
    inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(initialValue),
    [open, setOpen] = useState(false),
    [active, setActive] = useState(-1),
    [filtering, setFiltering] = useState(false);
  const [placement, setPlacement] = useState({ above: false, height: 240 });

  function reveal() {
    const rect = root.current?.getBoundingClientRect();
    if (rect) {
      const below = window.innerHeight - rect.bottom - 20;
      const above = rect.top - 20;
      const flip = below < 200 && above > below;
      setPlacement({
        above: flip,
        height: Math.min(240, Math.max(88, (flip ? above : below) - 52)),
      });
    }
    setOpen(true);
  }

  const display = editable
    ? value
    : (options.find((o) => o.value === value)?.label ??
      options[0]?.label ??
      "");
  const normalize = (s: string) =>
    s
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .replace(/đ/gi, "d")
      .toLowerCase();
  const visible =
    editable && filtering
      ? options.filter((o) => normalize(o.label).includes(normalize(value)))
      : options;

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  useEffect(() => {
    if (open && active >= 0)
      document
        .getElementById(`${id}-option-${active}`)
        ?.scrollIntoView({ block: "nearest" });
  }, [open, active, id]);

  function select(option: Option) {
    setValue(option.value);
    onValueChange(option.value);
    setOpen(false);
    setFiltering(false);
    setActive(-1);
  }

  function clearValue() {
    setValue("");
    onValueChange("");
    setFiltering(false);
    setActive(-1);
    inputRef.current?.focus();
    reveal();
  }

  return (
    <div
      className={`search-segment search-choice ${open ? "is-open" : ""} ${className}`}
      ref={root}
      onClick={() => inputRef.current?.focus()}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      {icon && (
        <span className="segment-icon" aria-hidden="true">
          <Icon name={icon} size={18} />
        </span>
      )}
      <div className="segment-content">
        <label className="segment-label" htmlFor={id}>
          {label}
        </label>
        <input type="hidden" name={name} value={value} />
        <div className="choice-input-row">
          <input
            ref={inputRef}
            id={id}
            role="combobox"
            aria-expanded={open}
            aria-controls={`${id}-list`}
            aria-autocomplete={editable ? "list" : "none"}
            aria-activedescendant={
              open && active >= 0 && visible[active]
                ? `${id}-option-${active}`
                : undefined
            }
            autoComplete="off"
            readOnly={!editable}
            value={display}
            placeholder={editable ? placeholder : undefined}
            maxLength={255}
            onFocus={() => {
              reveal();
              setFiltering(false);
            }}
            onClick={(e) => {
              e.stopPropagation();
              reveal();
              setFiltering(false);
            }}
            onChange={(e) => {
              e.stopPropagation();
              setValue(e.target.value);
              onValueChange(e.target.value);
              setFiltering(true);
              reveal();
              setActive(-1);
            }}
            onKeyDown={(e) => {
              if (!editable && !open && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                reveal();
                setActive(0);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                setOpen(false);
                setActive(-1);
              }
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                reveal();
                setActive((a) =>
                  visible.length
                    ? a < 0
                      ? e.key === "ArrowDown"
                        ? 0
                        : visible.length - 1
                      : (a +
                          (e.key === "ArrowDown" ? 1 : -1) +
                          visible.length) %
                        visible.length
                    : -1,
                );
              }
              if (open && (e.key === "Home" || e.key === "End") && !editable) {
                e.preventDefault();
                setActive(e.key === "Home" ? 0 : visible.length - 1);
              }
              if (open && e.key === "Enter") {
                e.preventDefault();
                if (active >= 0 && visible[active]) select(visible[active]);
                else setOpen(false);
              }
            }}
          />
          {editable && value ? (
            <button
              type="button"
              className="segment-clear-btn"
              aria-label="Xóa điểm đến"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.stopPropagation();
                clearValue();
              }}
            >
              <Icon name="close" size={16} />
            </button>
          ) : (
            !editable && <Icon name="expand" size={16} />
          )}
        </div>
      </div>
      {open && (
        <div
          className="choice-popover"
          style={
            placement.above
              ? { top: "auto", bottom: "calc(100% + 10px)" }
              : undefined
          }
        >
          <p className="choice-heading">
            {editable ? "Điểm đến phổ biến trên TripMate" : "Chọn hạng khách sạn"}
          </p>
          {loading && (
            <p className="choice-status" role="status">
              Đang tải điểm đến…
            </p>
          )}
          {error && (
            <div className="choice-status" role="status">
              Chưa tải được điểm đến.{" "}
              <button
                type="button"
                onClick={retry}
                onMouseDown={(e) => e.preventDefault()}
              >
                Thử lại
              </button>
            </div>
          )}
          <div
            id={`${id}-list`}
            role="listbox"
            aria-label={label}
            className="choice-options"
            style={{ maxHeight: placement.height }}
          >
            {visible.map((option, i) => (
              <button
                type="button"
                role="option"
                aria-selected={value === option.value}
                id={`${id}-option-${i}`}
                key={option.value}
                tabIndex={-1}
                className={active === i ? "keyboard-active" : ""}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => select(option)}
              >
                <span>
                  {editable && <Icon name="place" size={18} />}
                  {option.label}
                </span>
                {value === option.value && <Icon name="done" size={18} />}
              </button>
            ))}
          </div>
          {!loading && !error && !visible.length && (
            <p className="choice-status" role="status">
              Không có điểm đến phù hợp. Bạn vẫn có thể nhập khu vực để tìm
              kiếm.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function DestinationChoice({
  service,
  initialValue,
  onValueChange,
}: {
  service: string;
  initialValue: string;
  onValueChange: (value: string) => void;
}) {
  const [data, setData] = useState<{
      service: string;
      options: Option[];
      error?: boolean;
    } | null>(null),
    [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api<{ id: number; name: string }[]>(
      `/api/destinations?service=${encodeURIComponent(service)}`,
      { signal: controller.signal },
    )
      .then((rows) =>
        setData({
          service,
          options: rows.map((row) => ({ value: row.name, label: row.name })),
        }),
      )
      .catch(() => {
        if (!controller.signal.aborted)
          setData({ service, options: [], error: true });
      });
    return () => controller.abort();
  }, [service, retry]);

  const current = data?.service === service ? data : null;
  const copy = destinationCopy[service] ?? destinationCopy.hotels;

  return (
    <Choice
      name="region"
      label={copy.label}
      placeholder={copy.placeholder}
      icon="place"
      className="destination-field"
      editable
      initialValue={initialValue}
      options={current?.options ?? []}
      loading={!current}
      error={current?.error}
      retry={() => setRetry((r) => r + 1)}
      onValueChange={onValueChange}
    />
  );
}

export function StarChoice({
  initialValue,
  onValueChange,
}: {
  initialValue: string;
  onValueChange: (value: string) => void;
}) {
  return (
    <Choice
      name="stars"
      label="Hạng khách sạn"
      className="star-field"
      initialValue={initialValue}
      options={[
        { value: "", label: "Tất cả hạng sao" },
        ...[5, 4, 3, 2, 1].map((n) => ({
          value: String(n),
          label: `${n} sao`,
        })),
      ]}
      onValueChange={onValueChange}
    />
  );
}
