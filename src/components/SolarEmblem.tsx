import React from "react";

interface SolarEmblemProps {
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  animated?: boolean;
  className?: string;
}

const SIZE_MAP = {
  xs: "w-4 h-4",
  sm: "w-5 h-5",
  md: "w-7 h-7",
  lg: "w-11 h-11",
  xl: "w-14 h-14",
};

export const SolarEmblem: React.FC<SolarEmblemProps> = ({
  size = "md",
  animated = false,
  className = "",
}) => {
  return (
    <span className={`relative inline-flex items-center justify-center shrink-0 ${SIZE_MAP[size]} ${className}`}>
      <span className={`flex items-center justify-center w-full h-full ${animated ? "solar-sun-animation" : ""}`}>
        <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-full h-full">
          <defs>
            <radialGradient id="ultimateSunCore" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="var(--accent-300)" />
              <stop offset="65%" stopColor="var(--accent-400)" />
              <stop offset="100%" stopColor="var(--accent-600)" />
            </radialGradient>
          </defs>
          <g stroke="var(--accent-400)" strokeWidth="1.9" strokeLinecap="round">
            <line x1="12" y1="2.2" x2="12" y2="4.8" />
            <line x1="12" y1="19.2" x2="12" y2="21.8" />
            <line x1="2.2" y1="12" x2="4.8" y2="12" />
            <line x1="19.2" y1="12" x2="21.8" y2="12" />
            <line x1="5.07" y1="5.07" x2="6.9" y2="6.9" />
            <line x1="17.1" y1="17.1" x2="18.93" y2="18.93" />
            <line x1="18.93" y1="5.07" x2="17.1" y2="6.9" />
            <line x1="6.9" y1="17.1" x2="5.07" y2="18.93" />
          </g>
          <circle cx="12" cy="12" r="4.6" fill="url(#ultimateSunCore)" />
          <circle cx="12" cy="12" r="6.3" fill="none" stroke="var(--accent-400)" strokeOpacity="0.32" strokeWidth="0.8" />
        </svg>
      </span>
    </span>
  );
};
