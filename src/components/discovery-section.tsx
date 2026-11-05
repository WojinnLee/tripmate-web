"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
type Place = {
  id: number;
  name: string;
  thumbnail: string | null;
  address_full: string | null;
  source_url: string | null;
};
function Photo({ place }: { place: Place }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="place-image">
      {place.thumbnail && !failed ? (
        <Image
          src={place.thumbnail}
          alt={place.name}
          fill
          unoptimized
          sizes="300px"
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="image-fallback">Chưa có ảnh</span>
      )}
    </div>
  );
}
export function DiscoverySection({
  service,
  title,
}: {
  service: string;
  title: string;
}) {
  const [places, setPlaces] = useState<Place[]>([]),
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
          <article className="place-card" key={p.id}>
            <Photo place={p} />
            <div className="place-body">
              <h3 title={p.name}><Link href={`/services/${service}/${p.id}`}>{p.name}</Link></h3>
              <p title={p.address_full ?? undefined}>
                {p.address_full ?? "Địa chỉ đang cập nhật"}
              </p>
              <Link className="text-link service-detail-link" href={`/services/${service}/${p.id}`}>Xem chi tiết và đặt</Link>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
