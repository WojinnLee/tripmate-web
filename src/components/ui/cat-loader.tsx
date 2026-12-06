type Props = {
  label?: string;
  size?: number;
  fullPage?: boolean;
  className?: string;
};

/** Pure-SVG + CSS stretching cat loader — Server Component compatible. */
export function CatLoader({ label, size, fullPage = false, className }: Props) {
  const px = size ?? (fullPage ? 108 : label ? 76 : 44);
  const svg = (
    <svg
      viewBox="0 0 240 240"
      width={px}
      height={px}
      className={`tm-cat-svg${!label && className ? ` ${className}` : ""}`}
      aria-hidden="true"
    >
      <g className="tm-cat-tail">
        <path
          d="M 188 124 Q 191 143 185 150"
          fill="none"
          stroke="#2d343e"
          strokeWidth="13"
          strokeLinecap="round"
        />
        <path
          d="M 188 124 Q 191 143 185 150"
          fill="none"
          stroke="#c87d32"
          strokeWidth="6.5"
          strokeLinecap="round"
        />
        <path
          d="M 197 118 Q 200 134 196 141"
          fill="none"
          stroke="#2d343e"
          strokeWidth="14"
          strokeLinecap="round"
        />
        <path
          d="M 179 118 Q 176 133 180 139"
          fill="none"
          stroke="#2d343e"
          strokeWidth="14"
          strokeLinecap="round"
        />
        <path
          d="M 197 116 Q 200 134 196 141"
          fill="none"
          stroke="#eea14c"
          strokeWidth="7.5"
          strokeLinecap="round"
        />
        <path
          d="M 179 116 Q 176 133 180 139"
          fill="none"
          stroke="#eea14c"
          strokeWidth="7.5"
          strokeLinecap="round"
        />
      </g>

      <circle
        cx="120"
        cy="120"
        r="68"
        fill="none"
        stroke="#2d343e"
        strokeWidth="35"
        strokeLinecap="round"
        className="tm-cat-body"
      />
      <circle
        cx="120"
        cy="120"
        r="68"
        fill="none"
        stroke="#eea14c"
        strokeWidth="27.5"
        strokeLinecap="round"
        className="tm-cat-body"
      />
      <circle
        cx="120"
        cy="120"
        r="64.5"
        fill="none"
        stroke="#f6c684"
        strokeWidth="13"
        strokeLinecap="round"
        className="tm-cat-belly"
      />

      <g className="tm-cat-head">
        <path
          d="M 174.5 123 C 173 111, 174 103, 175 96 L 168 86 L 181 89 Q 188 86 195 89 L 206 84 L 201 96 C 202.5 103, 203 112, 201.5 123 Z"
          fill="#eea14c"
          stroke="#2d343e"
          strokeWidth="3.8"
          strokeLinejoin="round"
        />
        <ellipse cx="188" cy="122" rx="12.5" ry="7" fill="#eea14c" />
        <ellipse cx="185" cy="127" rx="6.5" ry="8" fill="#f6c684" />

        <g stroke="#2d343e" strokeWidth="2.6" strokeLinecap="round">
          <line x1="176" y1="101" x2="167" y2="99" />
          <line x1="175.5" y1="105" x2="166.5" y2="105" />
          <line x1="176" y1="109" x2="167.5" y2="111" />
          <line x1="200" y1="101" x2="209" y2="99" />
          <line x1="200.5" y1="105" x2="209.5" y2="105" />
          <line x1="200" y1="109" x2="208.5" y2="111" />
        </g>

        <circle cx="182.5" cy="100.5" r="2.4" fill="#2d343e" />
        <circle cx="193.5" cy="100.5" r="2.4" fill="#2d343e" />

        <path
          d="M 186 105.5 Q 188 111 190 105.5 Z"
          fill="#e97272"
          stroke="#2d343e"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path
          d="M 184.5 104.5 Q 186.3 106.8 188 104.5 Q 189.7 106.8 191.5 104.5"
          fill="none"
          stroke="#2d343e"
          strokeWidth="2"
          strokeLinecap="round"
        />

        <path
          d="M 178 122 Q 176 135 179 140"
          fill="none"
          stroke="#2d343e"
          strokeWidth="10.5"
          strokeLinecap="round"
        />
        <path
          d="M 178 121 Q 176 135 179 140"
          fill="none"
          stroke="#eea14c"
          strokeWidth="5.2"
          strokeLinecap="round"
        />
        <path
          d="M 196 122 Q 198 135 195 140"
          fill="none"
          stroke="#2d343e"
          strokeWidth="10.5"
          strokeLinecap="round"
        />
        <path
          d="M 196 121 Q 198 135 195 140"
          fill="none"
          stroke="#eea14c"
          strokeWidth="5.2"
          strokeLinecap="round"
        />
      </g>
    </svg>
  );

  if (!label) return svg;

  return (
    <div
      className={`tm-cat-loader${fullPage ? " is-page" : ""}${className ? ` ${className}` : ""}`}
      role="status"
      aria-live="polite"
    >
      {svg}
      <p className="tm-cat-loader-text">{label}</p>
    </div>
  );
}
