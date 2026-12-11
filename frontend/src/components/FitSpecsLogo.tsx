"use client";

import { useSyncExternalStore } from "react";
import ElectricLogo from "@/components/ElectricLogo";
import { useTheme } from "@/lib/theme";

const FIT_MARK_PATH = "M25 62V18H56M25 40H49";
const FIT_MARK = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80"><path d="${FIT_MARK_PATH}" fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round" stroke-width="10"/></svg>`,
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
  const dimensions = compact ? "h-[30px] w-[112px]" : "h-10 w-[148px]";
  const iconDimensions = compact ? "h-6 w-6 rounded-lg" : "h-10 w-10 rounded-xl";

  return (
    <span
      role="img"
      aria-label="FitSpecs"
      className={`inline-flex shrink-0 items-center gap-2 ${dimensions} ${className}`}
    >
      <span
        className={`relative grid shrink-0 place-items-center overflow-hidden bg-[#1769d2] text-white ring-1 ring-inset ring-white/20 dark:bg-[#16355a] ${iconDimensions}`}
      >
        {!prefersReducedMotion && (
          <ElectricLogo
            src={FIT_MARK}
            color={theme === "dark" ? "#9cc4f7" : "#ffffff"}
            glowColor="#5aa0f7"
            theme={theme}
            scale={compact ? 0.56 : 0.54}
            intensity={0.9}
            glow={0.85}
            thickness={1.3}
            strands={2}
            bend={0.45}
            crackle={0.8}
            arcs={0.75}
            flicker={0.35}
            fill={0.03}
            speed={1.5}
            interactive
            cursorIntensity={0.45}
            cursorRadius={36}
            className="pointer-events-none"
            style={{ position: "absolute", inset: 0 }}
          />
        )}
        <svg
          aria-hidden="true"
          viewBox="0 0 80 80"
          className={`relative z-10 ${compact ? "h-5 w-5" : "h-8 w-8"}`}
          fill="none"
        >
          <path
            d={FIT_MARK_PATH}
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="10"
          />
        </svg>
      </span>
      <span
        className={`font-bold tracking-[-0.04em] text-text-primary ${
          compact ? "text-lg" : "text-xl"
        }`}
      >
        FitSpecs
      </span>
    </span>
  );
}
