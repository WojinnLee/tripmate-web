"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { CatLoader } from "@/components/ui/cat-loader";
import { useMinLoading } from "@/components/ui/min-loading";
import { PlaceCard, type PlaceCardItem } from "./place-card";
import { useSession } from "./session-provider";
import type { RecommendationMode } from "@/lib/validations/personalization";

type RecommendedPlace = PlaceCardItem & {
  kind: "HOTEL" | "RESTAURANT" | "ATTRACTION";
  service: "hotels" | "restaurants" | "attractions";
  detailHref: string;
  score: number;
  reasons: string[];
};

type RecommendationsResponse = {
  success: boolean;
  data?: {
    mode: RecommendationMode;
    items: RecommendedPlace[];
  };
  error?: { message?: string };
};

export function PersonalizedSection() {
  const { user, favoriteIds } = useSession();
  const [items, setItems] = useState<RecommendedPlace[]>([]);
  const [mode, setMode] = useState<RecommendationMode>("COLD_START");
  const [errorMsg, setErrorMsg] = useState("");
  const [retry, setRetry] = useState(0);
  const [prefVersion, setPrefVersion] = useState(0);
  const [loadedKey, setLoadedKey] = useState("");

  const favoriteKey = [...favoriteIds].sort((a, b) => a - b).join(",");
  const requestKey = `${user?.id ?? "guest"}:${favoriteKey}:${retry}:${prefVersion}`;
  const showLoading = useMinLoading(loadedKey !== requestKey);

  useEffect(() => {
    const onUpdated = () => setPrefVersion((v) => v + 1);
    window.addEventListener("tripmate:preferences-updated", onUpdated);
    return () => {
      window.removeEventListener("tripmate:preferences-updated", onUpdated);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/recommendations?limit=6", {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((r) => r.json() as Promise<RecommendationsResponse>)
      .then((res) => {
        if (!res.success || !res.data) {
          throw new Error(res.error?.message || "Không thể tải gợi ý");
        }
        setMode(res.data.mode);
        setItems(res.data.items);
        setErrorMsg("");
        setLoadedKey(requestKey);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setErrorMsg("Không thể tải gợi ý cá nhân hóa");
          setLoadedKey(requestKey);
        }
      });
    return () => controller.abort();
  }, [requestKey]);

  const isPersonalized = mode === "PERSONALIZED" && Boolean(user);

  function handleActionClick() {
    if (!user) {
      window.dispatchEvent(new Event("tripmate:open-auth"));
      return;
    }
    window.dispatchEvent(
      new CustomEvent("tripmate:open-account", {
        detail: { mode: "preferences" },
      }),
    );
  }

  return (
    <section
      className="container discovery discovery-personalized"
      id="personalized-recommendations"
      aria-labelledby="personalized-title"
    >
      <div className="section-heading">
        <div>
          <h2 id="personalized-title">
            {isPersonalized
              ? "Gợi ý dành riêng cho bạn"
              : "Điểm dừng được đánh giá cao"}
          </h2>
          <p>
            {isPersonalized
              ? "Tổng hợp từ sở thích du lịch, danh sách yêu thích và đánh giá của bạn."
              : "Đăng nhập và thiết lập sở thích để TripMate gợi ý lịch trình và địa điểm sát gu hơn."}
          </p>
        </div>
        <button
          type="button"
          className="button secondary personalize-action-btn"
          onClick={handleActionClick}
        >
          <Icon name={user ? "filter" : "account"} size={16} />
          <span>
            {isPersonalized
              ? "Chỉnh sở thích"
              : user
                ? "Thiết lập sở thích"
                : "Đăng nhập"}
          </span>
        </button>
      </div>

      {showLoading ? (
        <CatLoader size={68} label="Đang tổng hợp gợi ý phù hợp…" />
      ) : errorMsg ? (
        <p role="status">
          {errorMsg}{" "}
          <button
            type="button"
            className="button secondary"
            onClick={() => {
              setErrorMsg("");
              setRetry((n) => n + 1);
            }}
          >
            Thử lại
          </button>
        </p>
      ) : !items.length ? (
        <p role="status">Chưa có địa điểm gợi ý</p>
      ) : (
        <div
          className="discovery-rail"
          tabIndex={0}
          role="region"
          aria-label={
            isPersonalized
              ? "Gợi ý dành riêng cho bạn"
              : "Điểm dừng được đánh giá cao"
          }
        >
          {items.map((place) => (
            <PlaceCard
              key={place.id}
              place={place}
              service={place.service}
              detailHref={place.detailHref}
              extraContent={
                place.reasons.length > 0 ? (
                  <div className="personalize-reasons">
                    {place.reasons.map((reason) => (
                      <span key={reason} className="personalize-reason-tag">
                        {reason}
                      </span>
                    ))}
                  </div>
                ) : null
              }
            />
          ))}
        </div>
      )}
    </section>
  );
}
