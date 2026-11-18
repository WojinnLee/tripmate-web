"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import { PlaceCard, type PlaceCardItem } from "./place-card";
export function DiscoverySection({
  service,
  title,
}: {
  service: string;
  title: string;
}) {
  const [places, setPlaces] = useState<PlaceCardItem[]>([]),
    [status, setStatus] = useState("Đang tải…"),
    [retry, setRetry] = useState(0);

  useEffect(() => {
    const c = new AbortController();
    fetch(`/api/${service}?limit=12`, { signal: c.signal })
      .then((r) => r.json())
      .then((b) => {
        if (!b.success) throw Error();
        setPlaces(b.data);
        setStatus(b.data.length ? "" : "Chưa có địa điểm");
      })
      .catch(() => {
        if (!c.signal.aborted) setStatus("Không thể tải danh mục");
      });
    return () => c.abort();
  }, [service, retry]);
  return (
    <section
      className={"container discovery discovery-" + service}
      id={service}
    >
      <div className="section-heading">
        <div>
          <h2>{title}</h2>
          <p>
            {service === "hotels"
              ? "Một chốn nghỉ chân, nhiều điều để khám phá."
              : service === "restaurants"
                ? "Những hương vị đáng dành thời gian thưởng thức."
                : "Thêm những điểm dừng thú vị vào hành trình."}
          </p>
        </div>
        <Link
          className="text-link discovery-more-link"
          href={`/?service=${service}&submitted=1#catalog`}
        >
          Xem tất cả <Icon name="forward" size={16} />
        </Link>
      </div>
      {status && (
        <p role="status">
          {status}{" "}
          {status.includes("Không") && (
            <button onClick={() => setRetry((x) => x + 1)}>Thử lại</button>
          )}
        </p>
      )}
      <div
        className="discovery-rail"
        tabIndex={0}
        role="region"
        aria-label={title}
      >
        {places.map((p) => (
          <PlaceCard
            key={p.id}
            place={p}
            service={service}
            detailHref={`/services/${service}/${p.id}`}
          />
        ))}
      </div>
    </section>
  );
}
