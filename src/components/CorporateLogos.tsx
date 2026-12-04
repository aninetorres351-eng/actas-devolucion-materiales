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

export function PluspetrolLogo({ className = 'h-9 w-auto' }: { className?: string }) {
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
