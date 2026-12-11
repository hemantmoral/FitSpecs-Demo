"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Menu, X } from "lucide-react";
import BranchedMenu, { type BranchedMenuItem } from "@/components/BranchedMenu";
import { useTheme } from "@/lib/theme";

const menuItems: BranchedMenuItem[] = [
  {
    label: "Explore",
    children: [
      { value: "#explore", label: "Explore laptops" },
      { value: "#components", label: "Components" },
      { value: "#search", label: "Search" },
      { value: "#how", label: "How it works" },
      { value: "#about", label: "About" },
    ],
  },
  {
    label: "Tools",
    children: [
      { value: "/identify", label: "Identify from photo" },
      { value: "/components/compare", label: "Compare parts" },
      { value: "/repair-reports", label: "Repair reports" },
    ],
  },
  { label: "Workspace", value: "/workspace" },
];

export default function HomeHeaderMenu() {
  const router = useRouter();
  const { theme } = useTheme();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;

    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };

    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  const selectItem = (value: string) => {
    setOpen(false);
    if (value.startsWith("#")) {
      const section = document.querySelector<HTMLElement>(value);
      if (!section) return;
      window.history.pushState(null, "", value);
      const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      section.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth" });
      return;
    }
    router.push(value);
  };

  return (
    <div
      ref={menuRef}
      className="relative flex min-w-0 flex-1 justify-end xl:justify-start"
    >
      <div className="relative shrink-0">
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen((current) => !current)}
          aria-label={open ? "Close main navigation" : "Open main navigation"}
          aria-expanded={open}
          aria-controls="home-branched-menu"
          className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-border-input bg-bg-secondary text-text-secondary transition-colors hover:bg-bg-primary xl:flex xl:w-auto xl:items-center xl:gap-2 xl:px-3"
        >
          {open ? <X size={20} /> : <Menu size={20} />}
          <span className="sr-only xl:not-sr-only">Browse</span>
        </button>
        {open && (
          <div
            id="home-branched-menu"
            className="absolute top-full right-0 z-50 mt-2 max-h-[calc(100dvh-6.5rem)] w-[min(290px,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-border-primary bg-bg-secondary p-4 shadow-xl xl:right-auto xl:left-0"
          >
            <BranchedMenu
              items={menuItems}
              defaultOpen={0}
              defaultActive="#explore"
              onSelect={selectItem}
              ariaLabel="Main page navigation"
              color={theme === "dark" ? "#f0f4fa" : "#0b1f3a"}
              accentColor={theme === "dark" ? "#5aa0f7" : "#1769d2"}
              lineColor={theme === "dark" ? "#2a4a6e" : "#dfe6ef"}
              width={252}
              rowHeight={34}
              indent={34}
              trunk={12}
              radius={8}
              lineWidth={1.5}
              fontSize={13}
              drawDuration={360}
              foldDuration={240}
            />
          </div>
        )}
      </div>
    </div>
  );
}
