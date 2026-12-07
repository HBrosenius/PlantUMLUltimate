export function PlantUmlUltimateLogo() {
  return (
    <svg className="welcome-logo" viewBox="0 0 104 104" role="img" aria-label="PlantUML Ultimate logo">
      <defs>
        <linearGradient id="ultimate-logo-surface" x1="12" y1="8" x2="94" y2="98" gradientUnits="userSpaceOnUse">
          <stop stopColor="#2563eb" />
          <stop offset="0.58" stopColor="#4f46e5" />
          <stop offset="1" stopColor="#7c3aed" />
        </linearGradient>
        <linearGradient id="ultimate-logo-bar" x1="30" y1="0" x2="80" y2="0" gradientUnits="userSpaceOnUse">
          <stop stopColor="#7dd3fc" />
          <stop offset="1" stopColor="#fff" />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="96" height="96" rx="25" fill="url(#ultimate-logo-surface)" />
      <path
        d="M31 29 20 39l11 10M73 29l11 10-11 10"
        fill="none"
        stroke="white"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity=".92"
      />
      <path
        d="M37 39h28M27 59h30M42 78h35"
        fill="none"
        stroke="url(#ultimate-logo-bar)"
        strokeWidth="9"
        strokeLinecap="round"
      />
      <circle cx="70" cy="59" r="5" fill="#fbbf24" />
      <path d="M70 64v9h7" fill="none" stroke="#fbbf24" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
