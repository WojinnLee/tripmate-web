"use client";

import Image from "next/image";
import { type Ref, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Icon } from "./ui/icon";

export type GalleryPhoto = {
  id: number;
  url: string;
  contextLabel?: string;
  contextSpecs?: string;
  priceHint?: { label: string; value: string } | null;
  targetElementId?: string;
  ctaLabel?: string;
};

export type BentoGalleryHandle = {
  openByUrl: (url?: string | null) => void;
};

/** Normalize a photo URL to its filename stem (ignoring trailing -WxH size suffixes). */
export function normalizeGalleryImageKey(url?: string | null): string {
  if (!url) return "";
  const file = url.split("?")[0].split("/").pop() ?? "";
  return file.replace(/-\d+x\d+(?=\.[a-z0-9]+$)/i, "").toLowerCase();
}

type ServiceKind = "hotels" | "restaurants" | "attractions";

type BentoTileItem = {
  key: string;
  url: string;
  alt: string;
  isPlaceholder: boolean;
  contextLabel?: string;
  contextSpecs?: string;
  priceHint?: { label: string; value: string } | null;
  targetElementId?: string;
  ctaLabel?: string;
};

const servicePlaceholders: Record<ServiceKind, string[]> = {
  hotels: [
    "/images/demo/hotel-1.svg",
    "/images/demo/hotel-2.svg",
    "/images/demo/room-1.svg",
    "/images/demo/hotel-3.svg",
    "/images/demo/room-2.svg",
  ],
  restaurants: [
    "/images/demo/restaurant-1.svg",
    "/images/demo/restaurant-2.svg",
    "/images/demo/restaurant-3.svg",
    "/images/demo/restaurant-4.svg",
    "/images/demo/restaurant-1.svg",
  ],
  attractions: [
    "/images/demo/attraction-1.svg",
    "/images/demo/attraction-2.svg",
    "/images/demo/attraction-3.svg",
    "/images/demo/attraction-4.svg",
    "/images/demo/attraction-1.svg",
  ],
};

function destinationScenicUrl(destinationName?: string | null): string | null {
  if (!destinationName) return null;
  const lower = destinationName.toLowerCase();
  if (lower.includes("hạ long") || lower.includes("quảng ninh")) return "/images/travel/ha-long.jpg";
  if (lower.includes("đà nẵng")) return "/images/travel/da-nang.jpg";
  if (lower.includes("huế")) return "/images/travel/hue.jpg";
  return null;
}

function PhotoTile({
  url,
  fallbackUrl,
  alt,
  sizes,
  priority = false,
  className = "",
  onClick,
  badge,
  isPlaceholder,
  children,
}: {
  url: string;
  fallbackUrl: string;
  alt: string;
  sizes: string;
  priority?: boolean;
  className?: string;
  onClick?: () => void;
  badge?: string;
  isPlaceholder?: boolean;
  children?: React.ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  const activeUrl = failed ? fallbackUrl : url;

  return (
    <button
      type="button"
      className={`bento-photo-tile is-interactive ${className}`}
      onClick={onClick}
      aria-label={`Xem ảnh ${alt}`}
    >
      <Image
        src={activeUrl}
        alt={alt}
        fill
        sizes={sizes}
        priority={priority}
        unoptimized
        onError={() => {
          if (!failed) setFailed(true);
        }}
      />
      {badge ? <span className="bento-photo-badge">{badge}</span> : null}
      {isPlaceholder && !badge ? (
        <span className="bento-photo-placeholder-tag">Minh họa</span>
      ) : null}
      {children}
    </button>
  );
}

function LightboxStagePhoto({
  url,
  fallbackUrl,
  alt,
}: {
  url: string;
  fallbackUrl: string;
  alt: string;
}) {
  const [failed, setFailed] = useState(false);
  const [fillStage, setFillStage] = useState(true);
  const activeUrl = failed ? fallbackUrl : url;

  return (
    <>
      {!fillStage ? (
        <>
          <Image
            src={activeUrl}
            alt=""
            fill
            sizes="85vw"
            unoptimized
            aria-hidden="true"
            className="bento-lightbox-ambient"
            onError={() => {
              if (!failed) setFailed(true);
            }}
          />
          <div className="bento-lightbox-ambient-scrim" aria-hidden="true" />
        </>
      ) : null}
      <Image
        src={activeUrl}
        alt={alt}
        fill
        sizes="85vw"
        unoptimized
        className={`bento-lightbox-foreground ${fillStage ? "is-cover" : "is-contain"}`}
        onLoad={(e) => {
          const img = e.currentTarget;
          const { naturalWidth: w, naturalHeight: h } = img;
          const stage = img.parentElement;
          if (w > 0 && h > 0 && stage && stage.clientHeight > 0) {
            const imgRatio = w / h;
            const stageRatio = stage.clientWidth / stage.clientHeight;
            const diff = Math.max(imgRatio / stageRatio, stageRatio / imgRatio);
            setFillStage(diff <= 1.28);
          }
        }}
        onError={() => {
          if (!failed) setFailed(true);
        }}
      />
    </>
  );
}

export function BentoGallery({
  images,
  service,
  name,
  categoryLabel,
  destinationName,
  highlights = [],
  priceHint,
  ctaLabel,
  onBookAction,
  galleryRef,
}: {
  images: GalleryPhoto[];
  service: ServiceKind;
  name: string;
  categoryLabel: string;
  destinationName?: string | null;
  highlights?: string[];
  priceHint?: { label: string; value: string } | null;
  ctaLabel?: string;
  onBookAction?: (targetElementId?: string) => void;
  galleryRef?: Ref<BentoGalleryHandle>;
}) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [viewMode, setViewMode] = useState<"theater" | "album">("theater");
  const [activeIndex, setActiveIndex] = useState(0);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const thumbRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const scenic = destinationScenicUrl(destinationName);
  const placeholders = useMemo(() => {
    const base = [...servicePlaceholders[service]];
    if (scenic) {
      base.splice(1, 0, scenic);
    }
    return base;
  }, [service, scenic]);

  const bentoTiles = useMemo<BentoTileItem[]>(() => {
    const realTiles: BentoTileItem[] = images.slice(0, 5).map((img, idx) => ({
      key: `real-${img.id}`,
      url: img.url,
      alt: img.contextLabel ? `${name} — ${img.contextLabel}` : `${name} — ảnh ${idx + 1}`,
      isPlaceholder: false,
      contextLabel: img.contextLabel,
      contextSpecs: img.contextSpecs,
      priceHint: img.priceHint,
      targetElementId: img.targetElementId,
      ctaLabel: img.ctaLabel,
    }));

    const usedUrls = new Set(realTiles.map((t) => t.url));
    const result = [...realTiles];
    let pIdx = 0;
    while (result.length < 5) {
      const candidate = placeholders[pIdx % placeholders.length];
      pIdx += 1;
      if (usedUrls.has(candidate) && pIdx <= placeholders.length) continue;
      usedUrls.add(candidate);
      result.push({
        key: `ph-${result.length}-${pIdx}`,
        url: candidate,
        alt: `${name} — ảnh minh họa chủ đề ${result.length + 1}`,
        isPlaceholder: true,
      });
    }
    return result;
  }, [images, name, placeholders]);

  const lightboxItems = useMemo<BentoTileItem[]>(() => {
    if (images.length >= 5) {
      return images.map((img, idx) => ({
        key: `real-${img.id}`,
        url: img.url,
        alt: img.contextLabel ? `${name} — ${img.contextLabel}` : `${name} — ảnh ${idx + 1}`,
        isPlaceholder: false,
        contextLabel: img.contextLabel,
        contextSpecs: img.contextSpecs,
        priceHint: img.priceHint,
        targetElementId: img.targetElementId,
        ctaLabel: img.ctaLabel,
      }));
    }
    return bentoTiles;
  }, [images, bentoTiles, name]);

  const count = lightboxItems.length;

  useImperativeHandle(
    galleryRef,
    () => ({
      openByUrl(url) {
        if (count === 0) return;
        const targetKey = normalizeGalleryImageKey(url);
        const foundIdx = targetKey
          ? lightboxItems.findIndex(
              (item) =>
                item.url === url ||
                normalizeGalleryImageKey(item.url) === targetKey,
            )
          : -1;
        setActiveIndex(foundIdx >= 0 ? foundIdx : 0);
        setViewMode("theater");
        setLightboxOpen(true);
        dialogRef.current?.showModal();
      },
    }),
    [count, lightboxItems],
  );

  function openLightbox(index: number, mode: "theater" | "album" = "theater") {
    if (count === 0) return;
    setActiveIndex(Math.max(0, Math.min(index, count - 1)));
    setViewMode(mode);
    setLightboxOpen(true);
    dialogRef.current?.showModal();
  }

  function closeLightbox() {
    setLightboxOpen(false);
    dialogRef.current?.close();
  }

  useEffect(() => {
    if (!lightboxOpen || count <= 1 || viewMode !== "theater") return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "ArrowRight") {
        e.preventDefault();
        setActiveIndex((i) => (i + 1) % count);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setActiveIndex((i) => (i - 1 + count) % count);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxOpen, count, viewMode]);

  useEffect(() => {
    if (!lightboxOpen || viewMode !== "theater") return;
    thumbRefs.current[activeIndex]?.scrollIntoView({
      block: "nearest",
      inline: "center",
      behavior: "smooth",
    });
  }, [activeIndex, lightboxOpen, viewMode]);

  const activePhoto = lightboxItems[activeIndex] ?? lightboxItems[0];
  const fallbackPool = servicePlaceholders[service];

  return (
    <>
      <section
        className="bento-gallery bento-gallery-mosaic is-count-5"
        aria-label={`Thư viện ảnh ${name}`}
      >
        {bentoTiles.map((tile, idx) => {
          const isLast = idx === 4;
          return (
            <PhotoTile
              key={tile.key}
              url={tile.url}
              fallbackUrl={fallbackPool[idx % fallbackPool.length]}
              alt={tile.alt}
              sizes={
                idx === 0
                  ? "(max-width: 760px) 100vw, 55vw"
                  : "(max-width: 760px) 50vw, 25vw"
              }
              priority={idx === 0}
              className={idx === 0 ? "bento-tile-main" : `bento-tile-sub bento-tile-sub-${idx}`}
              badge={idx === 0 ? categoryLabel : undefined}
              isPlaceholder={tile.isPlaceholder}
              onClick={() => openLightbox(idx, "theater")}
            >
              {isLast ? (
                <span className="bento-gallery-more-pill">
                  <Icon name="gallery" size={16} />
                  <span>
                    {images.length > 5
                      ? `Xem tất cả ${images.length} ảnh`
                      : `Xem thư viện (${count})`}
                  </span>
                </span>
              ) : null}
            </PhotoTile>
          );
        })}
      </section>

      <dialog
        ref={dialogRef}
        className="tm-dialog bento-lightbox-dialog"
        aria-label={`Thư viện ảnh ${name}`}
        onClose={() => setLightboxOpen(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) closeLightbox();
        }}
      >
        <svg width="0" height="0" aria-hidden="true" style={{ position: "absolute" }}>
          <defs>
            <filter id="bento-stage-sharpen" colorInterpolationFilters="sRGB">
              <feConvolveMatrix
                order="3"
                kernelMatrix="0 -0.12 0  -0.12 1.48 -0.12  0 -0.12 0"
                preserveAlpha="true"
              />
            </filter>
          </defs>
        </svg>
        {lightboxOpen && activePhoto ? (
          <div className="bento-lightbox-pro-layout">
            {/* Left / Main Theater or Album Column */}
            <div className="bento-lightbox-main-col">
              <div className="bento-lightbox-topbar">
                {viewMode === "theater" ? (
                  <button
                    type="button"
                    className="bento-lightbox-album-link"
                    onClick={() => setViewMode("album")}
                  >
                    <Icon name="previous" size={16} />
                    <span>Quay lại Album ({count} ảnh)</span>
                  </button>
                ) : (
                  <div className="bento-lightbox-album-title">
                    <strong>Tất cả hình ảnh ({count})</strong>
                    <span>{name}</span>
                  </div>
                )}

                <button
                  type="button"
                  className="bento-lightbox-close is-mobile-only"
                  aria-label="Đóng trình xem ảnh"
                  onClick={closeLightbox}
                >
                  <Icon name="close" size={20} />
                </button>
              </div>

              {viewMode === "album" ? (
                <div className="bento-lightbox-album-grid">
                  {lightboxItems.map((img, idx) => (
                    <button
                      key={img.key}
                      type="button"
                      className={`bento-album-card ${idx === activeIndex ? "is-active" : ""}`}
                      onClick={() => {
                        setActiveIndex(idx);
                        setViewMode("theater");
                      }}
                    >
                      <Image
                        src={img.url}
                        alt={img.alt}
                        fill
                        sizes="(max-width: 760px) 45vw, 240px"
                        unoptimized
                      />
                      <span className="bento-album-idx">{idx + 1}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <>
                  <div className="bento-lightbox-stage">
                    <LightboxStagePhoto
                      key={activePhoto.key}
                      url={activePhoto.url}
                      fallbackUrl={fallbackPool[activeIndex % fallbackPool.length]}
                      alt={activePhoto.alt}
                    />
                    {count > 1 ? (
                      <button
                        type="button"
                        className="bento-lightbox-nav is-prev"
                        aria-label="Ảnh trước"
                        onClick={() => setActiveIndex((i) => (i - 1 + count) % count)}
                      >
                        <Icon name="previous" size={20} />
                      </button>
                    ) : null}
                    {count > 1 ? (
                      <button
                        type="button"
                        className="bento-lightbox-nav is-next"
                        aria-label="Ảnh tiếp theo"
                        onClick={() => setActiveIndex((i) => (i + 1) % count)}
                      >
                        <Icon name="next" size={20} />
                      </button>
                    ) : null}
                    <div className="bento-lightbox-counter">
                      {activeIndex + 1}/{count}
                      {activePhoto.isPlaceholder ? " · Minh họa" : ""}
                    </div>
                  </div>

                  {count > 1 ? (
                    <div className="bento-lightbox-strip-bar">
                      <button
                        type="button"
                        className="bento-lightbox-grid-btn"
                        aria-label={`Xem lưới tất cả ${count} ảnh`}
                        onClick={() => setViewMode("album")}
                      >
                        <Icon name="albumGrid" size={18} />
                        <span>{count}</span>
                      </button>
                      <div className="bento-lightbox-thumbs" role="list" aria-label="Danh sách ảnh nhỏ">
                        {lightboxItems.map((img, idx) => (
                          <button
                            key={img.key}
                            ref={(el) => {
                              thumbRefs.current[idx] = el;
                            }}
                            type="button"
                            className={`bento-lightbox-thumb ${idx === activeIndex ? "is-active" : ""}`}
                            aria-label={`Chọn ảnh ${idx + 1}`}
                            aria-current={idx === activeIndex ? "true" : undefined}
                            onClick={() => setActiveIndex(idx)}
                          >
                            <Image
                              src={img.url}
                              alt=""
                              fill
                              sizes="88px"
                              unoptimized
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </div>

            {/* Right Sidebar (Trip.com Highlights + Action CTA) */}
            <aside className="bento-lightbox-sidebar" aria-label="Thông tin nổi bật">
              <div className="bento-lightbox-sidebar-top">
                <div className="bento-lightbox-sidebar-head">
                  <strong>Nổi bật</strong>
                  <button
                    type="button"
                    className="bento-lightbox-close"
                    aria-label="Đóng trình xem ảnh"
                    onClick={closeLightbox}
                  >
                    <Icon name="close" size={20} />
                  </button>
                </div>
                <p className="bento-lightbox-place-name">{name}</p>
                {destinationName ? (
                  <p className="bento-lightbox-place-dest">
                    <Icon name="place" size={16} />
                    <span>{destinationName}</span>
                  </p>
                ) : null}

                {activePhoto?.contextLabel ? (
                  <div className="bento-lightbox-room-match">
                    <span className="bento-lightbox-room-kicker">Hạng phòng trong ảnh</span>
                    <strong>{activePhoto.contextLabel}</strong>
                    {activePhoto.contextSpecs ? (
                      <span className="bento-lightbox-room-specs">{activePhoto.contextSpecs}</span>
                    ) : null}
                  </div>
                ) : null}

                {highlights.length > 0 ? (
                  <ul className="bento-lightbox-highlights">
                    {highlights.map((item) => (
                      <li key={item}>
                        <Icon name="verified" size={16} />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>

              <div className="bento-lightbox-sidebar-foot">
                {(activePhoto?.priceHint ?? priceHint) ? (
                  <div className="bento-lightbox-price">
                    <span>{(activePhoto?.priceHint ?? priceHint)!.label}</span>
                    <strong>{(activePhoto?.priceHint ?? priceHint)!.value}</strong>
                  </div>
                ) : null}
                {onBookAction ? (
                  <button
                    type="button"
                    className="button primary bento-lightbox-cta"
                    onClick={() => {
                      const targetId = activePhoto?.targetElementId;
                      closeLightbox();
                      onBookAction(targetId);
                    }}
                  >
                    {activePhoto?.ctaLabel ?? ctaLabel ?? "Kiểm tra còn chỗ"}
                  </button>
                ) : null}
              </div>
            </aside>
          </div>
        ) : null}
      </dialog>
    </>
  );
}
