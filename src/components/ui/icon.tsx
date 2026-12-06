/** Functional UI icons powered by Font Awesome 6 Free CDN. */
export const iconMap = {
  ai: "fa-solid fa-wand-magic-sparkles",
  hotel: "fa-solid fa-bed",
  restaurant: "fa-solid fa-utensils",
  place: "fa-solid fa-location-dot",
  explore: "fa-solid fa-compass",
  itinerary: "fa-solid fa-route",
  date: "fa-regular fa-calendar-days",
  budget: "fa-solid fa-wallet",
  booking: "fa-solid fa-ticket",
  favorite: "fa-solid fa-heart",
  star: "fa-solid fa-star",
  members: "fa-solid fa-users",
  chat: "fa-regular fa-comment-dots",
  search: "fa-solid fa-magnifying-glass",
  filter: "fa-solid fa-sliders",
  account: "fa-regular fa-user",
  notification: "fa-regular fa-bell",
  settings: "fa-solid fa-gear",
  edit: "fa-solid fa-pen",
  delete: "fa-regular fa-trash-can",
  forward: "fa-solid fa-arrow-right",
  external: "fa-solid fa-arrow-up-right-from-square",
  done: "fa-solid fa-check",
  close: "fa-solid fa-xmark",
  expand: "fa-solid fa-chevron-down",
  previous: "fa-solid fa-chevron-left",
  next: "fa-solid fa-chevron-right",
  missingImage: "fa-regular fa-image",
  retry: "fa-solid fa-arrows-rotate",
  language: "fa-solid fa-earth-asia",
  time: "fa-regular fa-clock",
  plus: "fa-solid fa-plus",
  minus: "fa-solid fa-minus",
  phone: "fa-solid fa-phone",
  globe: "fa-solid fa-globe",
  verified: "fa-solid fa-circle-check",
  info: "fa-solid fa-circle-info",
  gallery: "fa-regular fa-images",
  expandImage: "fa-solid fa-up-right-and-down-left-from-center",
  shield: "fa-solid fa-shield-halved",
  qr: "fa-solid fa-qrcode",
  map: "fa-regular fa-map",
  albumGrid: "fa-solid fa-border-all",
  eye: "fa-regular fa-eye",
  eyeOff: "fa-regular fa-eye-slash",
  lock: "fa-solid fa-lock",
  key: "fa-solid fa-key",
  mail: "fa-regular fa-envelope",
  sort: "fa-solid fa-arrow-up-wide-short",
} as const;

export type IconName = keyof typeof iconMap;

type Props = {
  name: IconName;
  size?: 16 | 18 | 20 | 22 | 24;
  className?: string;
};

/** Icons accompany text or a labeled button; the parent owns the accessible name. */
export function Icon({ name, size = 18, className }: Props) {
  const faClass = iconMap[name];
  return (
    <i
      data-tripmate-icon={name}
      aria-hidden="true"
      className={`tm-fa-icon ${faClass}${className ? ` ${className}` : ""}`}
      style={{
        fontSize: `${size - 2}px`,
        width: `${size}px`,
        height: `${size}px`,
      }}
    />
  );
}
