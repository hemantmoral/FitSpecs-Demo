"use client";

import { useEffect, useState } from "react";
import PixelSnow from "@/components/PixelSnow";
import { useTheme } from "@/lib/theme";

export default function PixelSnowBackground() {
  const { theme } = useTheme();
  const [reducedMotion, setReducedMotion] = useState(true);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncPreference = () => setReducedMotion(preference.matches);

    syncPreference();
    preference.addEventListener("change", syncPreference);
    return () => preference.removeEventListener("change", syncPreference);
  }, []);

  return (
    <PixelSnow
      aria-hidden="true"
      color={theme === "dark" ? "#9cc4f7" : "#1769d2"}
      variant="snowflake"
      density={0.14}
      speed={0.48}
      wind={0.04}
      sway={0.2}
      flakeSize={0.72}
      pixelSize={3}
      depth={0.3}
      brightness={0.62}
      glow={0.05}
      twinkle={0.08}
      mouseInteraction={false}
      intro
      fade={0.2}
      opacity={0.16}
      lightMode={theme === "light"}
      paused={reducedMotion}
      dpr={1.25}
      className="pointer-events-none"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1,
        pointerEvents: "none",
      }}
    />
  );
}
