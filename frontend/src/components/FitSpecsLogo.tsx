"use client";

import { useSyncExternalStore } from "react";
import { Cpu } from "lucide-react";
import ElectricLogo from "@/components/ElectricLogo";
import { useTheme } from "@/lib/theme";

const LOGO_SOURCE = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="80" viewBox="0 0 300 80"><rect x="4" y="8" width="64" height="64" rx="14" fill="#1769d2"/><g fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round" stroke-width="3"><rect x="22" y="25" width="28" height="30" rx="5"/><path d="M29 32h14v16H29zM29 37h14M16 33h6m-6 7h6m-6 7h6m34-14h6m-6 7h6m-6 7h6M29 19v6m7-6v6m7-6v6m-14 30v6m7-6v6m7-6v6"/></g><text x="82" y="59" font-family="Arial,Helvetica,sans-serif" font-size="44" font-weight="700" letter-spacing="-2" fill="#0b1f3a">FitSpecs</text></svg>',
)}`;

const subscribeToMotionPreference = (listener: () => void) => {
  const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
  preference.addEventListener("change", listener);
  return () => preference.removeEventListener("change", listener);
};

const getMotionPreference = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const getServerMotionPreference = () => true;

interface FitSpecsLogoProps {
  size?: "regular" | "compact";
  className?: string;
}

export default function FitSpecsLogo({
  size = "regular",
  className = "",
}: FitSpecsLogoProps) {
  const { theme } = useTheme();
  const prefersReducedMotion = useSyncExternalStore(
    subscribeToMotionPreference,
    getMotionPreference,
    getServerMotionPreference,
  );
  const compact = size === "compact";
  const dimensions = compact ? "h-[30px] w-[112px]" : "h-9 w-[136px]";

  return (
    <span
      role="img"
      aria-label="FitSpecs"
      className={`inline-flex shrink-0 ${dimensions} ${className}`}
    >
      {prefersReducedMotion ? (
        <span className={`inline-flex h-full items-center ${compact ? "gap-1.5" : "gap-2"}`}>
          <span
            className={`grid shrink-0 place-items-center bg-brand-primary text-text-inverse ${
              compact ? "h-6 w-6 rounded-lg" : "h-8 w-8 rounded-xl"
            }`}
          >
            <Cpu size={compact ? 16 : 20} strokeWidth={2.2} />
          </span>
          <span
            className={`font-bold tracking-[-0.04em] text-text-primary ${
              compact ? "text-lg" : "text-xl"
            }`}
          >
            FitSpecs
          </span>
        </span>
      ) : (
        <ElectricLogo
          src={LOGO_SOURCE}
          color={theme === "dark" ? "#5aa0f7" : "#1769d2"}
          glowColor={theme === "dark" ? "#9cc4f7" : "#5aa0f7"}
          theme={theme}
          scale={0.72}
          intensity={1}
          glow={0.85}
          thickness={1.4}
          strands={3}
          bend={0.5}
          crackle={0.85}
          arcs={0.75}
          flicker={0.4}
          fill={0.12}
          speed={1.5}
          interactive
          cursorIntensity={0.5}
          cursorRadius={42}
          className="h-full w-full"
        />
      )}
    </span>
  );
}
