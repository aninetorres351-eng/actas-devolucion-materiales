import { useEffect, useState } from 'react';

export function SepconLogo({ className = 'h-9 w-auto' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 132 42"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="SEPCON"
    >
      <rect width="132" height="42" rx="2" fill="#003366" />
      <rect x="0" y="34" width="132" height="8" fill="#0066B3" />
      <line x1="6" y1="8" x2="126" y2="8" stroke="#EBF3FA" strokeWidth="1" strokeOpacity="0.35" />
      <text
        x="66"
        y="27"
        textAnchor="middle"
        fill="#FFFFFF"
        fontFamily="'Plus Jakarta Sans', Arial, sans-serif"
        fontWeight="800"
        fontStyle="italic"
        fontSize="23"
        letterSpacing="-0.5"
      >
        Sepcon
      </text>
    </svg>
  );
}

export function PluspetrolLogo({
  className = 'h-9 w-auto',
  src,
}: {
  className?: string;
  src?: string | null;
}) {
  const cleanSrc = (src || '').trim();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [cleanSrc]);

  if (cleanSrc && !failed) {
    return (
      <img
        src={cleanSrc}
        alt="Pluspetrol"
        crossOrigin="anonymous"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${className} object-contain`}
      />
    );
  }

  return (
    <svg
      viewBox="0 0 156 42"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Pluspetrol"
    >
      <rect width="156" height="42" rx="2" fill="#F4F8FC" stroke="#D5E3F0" strokeWidth="1" />
      {/* Emblema geométrico */}
      <path d="M22 8C24.2 8 26 9.8 26 12V17H31C33.2 17 35 18.8 35 21C35 23.2 33.2 25 31 25H26V30C26 32.2 24.2 34 22 34C19.8 34 18 32.2 18 30V25H13C10.8 25 9 23.2 9 21C9 18.8 10.8 17 13 17H18V12C18 9.8 19.8 8 22 8Z" fill="#0066B3" />
      <circle cx="22" cy="21" r="3.2" fill="#003366" />
      <text
        x="43"
        y="26"
        fill="#002244"
        fontFamily="'Plus Jakarta Sans', Arial, sans-serif"
        fontWeight="700"
        fontSize="17"
        letterSpacing="-0.3"
      >
        pluspetrol
      </text>
    </svg>
  );
}

export function LtorresShieldLogo({ className = 'h-8 w-auto' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 80 90"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Ltorres App ADB"
    >
      <defs>
        <linearGradient id="ltBrandShieldRim" x1="10" y1="4" x2="70" y2="86" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F1F5F9" />
          <stop offset="35%" stopColor="#38BDF8" />
          <stop offset="70%" stopColor="#0284C7" />
          <stop offset="100%" stopColor="#94A3B8" />
        </linearGradient>
        <linearGradient id="ltBrandShieldCore" x1="40" y1="8" x2="40" y2="82" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#12355B" />
          <stop offset="55%" stopColor="#071B33" />
          <stop offset="100%" stopColor="#030D1A" />
        </linearGradient>
        <linearGradient id="ltBrandTextGrad" x1="20" y1="28" x2="60" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="50%" stopColor="#BAE6FD" />
          <stop offset="100%" stopColor="#7DD3FC" />
        </linearGradient>
      </defs>

      <path
        d="M40 4L73 16.5V43C73 63.2 59.1 79.4 40 86C20.9 79.4 7 63.2 7 43V16.5L40 4Z"
        fill="url(#ltBrandShieldCore)"
        stroke="url(#ltBrandShieldRim)"
        strokeWidth="2.6"
      />

      <path
        d="M40 10L67 20.3V43C67 59.8 55.6 73.5 40 79.5C24.4 73.5 13 59.8 13 43V20.3L40 10Z"
        stroke="#38BDF8"
        strokeOpacity="0.4"
        strokeWidth="1"
      />

      <text
        x="40"
        y="53"
        textAnchor="middle"
        fill="url(#ltBrandTextGrad)"
        fontFamily="'Plus Jakarta Sans', system-ui, sans-serif"
        fontWeight="800"
        fontSize="26"
        letterSpacing="-1"
      >
        LT
      </text>
    </svg>
  );
}
