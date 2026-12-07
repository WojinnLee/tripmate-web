"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Icon, type IconName } from "@/components/ui/icon";
import { CatLoader } from "@/components/ui/cat-loader";
import { useMinLoading } from "@/components/ui/min-loading";
import { api, clearApiCache, messageOf } from "@/lib/client-api";
import {
  BUDGET_TIERS,
  BUDGET_TIER_LABELS,
  DEFAULT_TRAVEL_PREFERENCES,
  TRAVEL_DISLIKES,
  TRAVEL_GROUPS,
  TRAVEL_INTERESTS,
  TRAVEL_STYLES,
  type BudgetTier,
  type TravelDislike,
  type TravelGroup,
  type TravelInterest,
  type TravelPreferences,
  type TravelStyle,
} from "@/lib/validations/personalization";

const INTEREST_ICONS: Record<TravelInterest, IconName> = {
  "Ẩm thực": "restaurant",
  Biển: "explore",
  "Thiên nhiên": "language",
  "Văn hóa": "star",
  "Lịch sử": "map",
  "Nghỉ dưỡng": "hotel",
};

const GROUP_ICONS: Record<TravelGroup, IconName> = {
  "Một mình": "account",
  "Cặp đôi": "favorite",
  "Gia đình": "members",
  "Bạn bè": "chat",
};

const BUDGET_META: Record<BudgetTier, { symbol: string; sub: string }> = {
  ECONOMY: { symbol: "$", sub: "Vừa túi tiền" },
  MODERATE: { symbol: "$$", sub: "Tối ưu chi phí" },
  LUXURY: { symbol: "$$$$", sub: "Khách sạn, resort" },
};

const DISLIKE_META: Record<TravelDislike, { label: string; icon: IconName }> = {
  "Tránh chỗ quá đông đúc": { label: "Ít đông đúc", icon: "members" },
  "Tránh nơi ồn ào": { label: "Yên tĩnh", icon: "notification" },
  "Hạn chế di chuyển xa": { label: "Ít di chuyển xa", icon: "itinerary" },
};

export function TravelPreferencesView() {
  const [prefs, setPrefs] = useState<TravelPreferences>(DEFAULT_TRAVEL_PREFERENCES);
  const [retry, setRetry] = useState(0);
  const [loadedRetry, setLoadedRetry] = useState(-1);
  const loading = useMinLoading(loadedRetry !== retry);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    api<TravelPreferences>("/api/users/me/preferences", {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) {
          setPrefs(data);
          setLoadError("");
          setLoadedRetry(retry);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setLoadError(messageOf(err));
          setLoadedRetry(retry);
        }
      });
    return () => controller.abort();
  }, [retry]);

  function toggleInterest(interest: TravelInterest) {
    setNotice("");
    setPrefs((cur) => ({
      ...cur,
      preferredInterests: cur.preferredInterests.includes(interest)
        ? cur.preferredInterests.filter((item) => item !== interest)
        : [...cur.preferredInterests, interest],
    }));
  }

  function toggleDislike(dislike: TravelDislike) {
    setNotice("");
    setPrefs((cur) => ({
      ...cur,
      dislikes: cur.dislikes.includes(dislike)
        ? cur.dislikes.filter((item) => item !== dislike)
        : [...cur.dislikes, dislike],
    }));
  }

  function handleReset() {
    setNotice("");
    setSaveError("");
    setPrefs({ ...DEFAULT_TRAVEL_PREFERENCES });
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setSaveError("");
    setNotice("");
    try {
      const saved = await api<TravelPreferences>("/api/users/me/preferences", {
        method: "PATCH",
        body: JSON.stringify({
          preferredInterests: prefs.preferredInterests,
          travelStyle: prefs.travelStyle,
          defaultGroup: prefs.defaultGroup,
          budgetTier: prefs.budgetTier,
          dislikes: prefs.dislikes,
          preferredDestinationIds: prefs.preferredDestinationIds,
        }),
      });
      clearApiCache();
      setPrefs(saved);
      setNotice(
        "Đã lưu sở thích du lịch. Gợi ý trên trang chủ và Trợ lý AI sẽ cập nhật theo hồ sơ này.",
      );
      window.dispatchEvent(new Event("tripmate:preferences-updated"));
    } catch (err) {
      setSaveError(messageOf(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="pf-sheet pref-sheet">
      <div className="pref-header">
        <h2>Sở thích du lịch</h2>
        <p>Cá nhân hóa gợi ý địa điểm và lịch trình AI.</p>
      </div>

      {notice && (
        <div className="acc-banner is-success" role="status">
          <Icon name="verified" size={18} />
          <span>{notice}</span>
        </div>
      )}

      {saveError && (
        <div className="acc-banner is-error" role="alert">
          <Icon name="info" size={18} />
          <span>{saveError}</span>
        </div>
      )}

      {loading ? (
        <CatLoader label="Đang tải sở thích du lịch…" />
      ) : loadError ? (
        <div className="acc-error-state">
          <p role="alert">{loadError}</p>
          <button
            type="button"
            className="button secondary"
            onClick={() => {
              setLoadError("");
              setRetry((n) => n + 1);
            }}
          >
            <Icon name="retry" size={16} /> Thử lại
          </button>
        </div>
      ) : (
        <form className="pref-form" onSubmit={handleSubmit}>
          <div className="pref-group">
            <h3 className="pref-section-label">Chủ đề quan tâm</h3>
            <div className="pref-chips" role="group" aria-label="Chủ đề quan tâm">
              {TRAVEL_INTERESTS.map((interest) => {
                const active = prefs.preferredInterests.includes(interest);
                return (
                  <button
                    key={interest}
                    type="button"
                    className={`pref-chip ${active ? "is-selected" : ""}`}
                    aria-pressed={active}
                    onClick={() => toggleInterest(interest)}
                  >
                    <Icon name={INTEREST_ICONS[interest]} size={16} />
                    <span>{interest}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pref-split-grid">
            <div className="pref-group">
              <h3 className="pref-section-label">Đồng hành</h3>
              <div className="pref-chips" role="group" aria-label="Đồng hành">
                {TRAVEL_GROUPS.map((group: TravelGroup) => {
                  const active = prefs.defaultGroup === group;
                  return (
                    <button
                      key={group}
                      type="button"
                      className={`pref-chip ${active ? "is-selected" : ""}`}
                      aria-pressed={active}
                      onClick={() => {
                        setNotice("");
                        setPrefs((cur) => ({ ...cur, defaultGroup: group }));
                      }}
                    >
                      <Icon name={GROUP_ICONS[group]} size={16} />
                      <span>{group}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pref-group">
              <h3 className="pref-section-label">Nhịp độ</h3>
              <div className="pref-segmented" role="group" aria-label="Nhịp độ">
                {TRAVEL_STYLES.map((style: TravelStyle) => {
                  const active = prefs.travelStyle === style;
                  return (
                    <button
                      key={style}
                      type="button"
                      className={`pref-seg-btn ${active ? "is-selected" : ""}`}
                      aria-pressed={active}
                      onClick={() => {
                        setNotice("");
                        setPrefs((cur) => ({ ...cur, travelStyle: style }));
                      }}
                    >
                      {style}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="pref-group">
            <h3 className="pref-section-label">Tầm ngân sách</h3>
            <div className="pref-tier-grid" role="group" aria-label="Tầm ngân sách">
              {BUDGET_TIERS.map((tier: BudgetTier) => {
                const active = prefs.budgetTier === tier;
                const meta = BUDGET_META[tier];
                return (
                  <button
                    key={tier}
                    type="button"
                    className={`pref-tier-card ${active ? "is-selected" : ""}`}
                    aria-pressed={active}
                    onClick={() => {
                      setNotice("");
                      setPrefs((cur) => ({ ...cur, budgetTier: tier }));
                    }}
                  >
                    <strong className="pref-tier-title">
                      <span className="pref-tier-symbol">{meta.symbol}</span>{" "}
                      <span>{BUDGET_TIER_LABELS[tier]}</span>
                    </strong>
                    <span className="pref-tier-sub">{meta.sub}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pref-group">
            <h3 className="pref-section-label">Muốn hạn chế</h3>
            <div className="pref-chips" role="group" aria-label="Muốn hạn chế">
              {TRAVEL_DISLIKES.map((dislike) => {
                const active = prefs.dislikes.includes(dislike);
                const meta = DISLIKE_META[dislike];
                return (
                  <button
                    key={dislike}
                    type="button"
                    className={`pref-chip ${active ? "is-selected" : ""}`}
                    aria-pressed={active}
                    onClick={() => toggleDislike(dislike)}
                  >
                    <Icon name={meta.icon} size={16} />
                    <span>{meta.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pref-footer">
            <button
              type="button"
              className="pref-reset-btn"
              onClick={handleReset}
              disabled={saving}
            >
              Đặt lại mặc định
            </button>
            <button type="submit" className="button primary" disabled={saving}>
              <Icon name="done" size={16} />
              <span>{saving ? "Đang lưu…" : "Lưu sở thích"}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
