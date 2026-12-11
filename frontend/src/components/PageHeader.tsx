"use client";

import Link from "next/link";
import { useTheme } from "@/lib/theme";
import { Moon, Sun, ArrowLeft } from "lucide-react";

interface PageHeaderProps {
  backHref?: string;
  backLabel?: string;
  children?: React.ReactNode;
}

export function PageHeader({ backHref = "/", backLabel = "Back to search", children }: PageHeaderProps) {
  const { theme, toggleTheme } = useTheme();

  return (
    <header className="border-b border-[#e8edf4] bg-white dark:border-[#1e3a5c] dark:bg-[#112440]">
      <nav className="mx-auto flex h-20 max-w-[1180px] items-center justify-between px-5 lg:px-8">
        <Link href="/" className="text-xl font-bold tracking-[-0.04em] text-[#0b1f3a] dark:text-[#f0f4fa]">FitSpecs</Link>
        <div className="flex items-center gap-4">
          {backHref && (
            <Link href={backHref} className="flex items-center gap-2 text-sm font-semibold text-[#66758b] dark:text-[#a8b4c7]">
              <ArrowLeft size={16} /> {backLabel}
            </Link>
          )}
          {children}
          <button
            onClick={toggleTheme}
            aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
            className="grid h-10 w-10 place-items-center rounded-lg border border-[#dfe6ef] bg-white text-[#66758b] hover:bg-[#f7f9fc] dark:border-[#3a5a7e] dark:bg-[#1a3254] dark:text-[#e8edf4] dark:hover:bg-[#224066] transition-colors"
            title={theme === "light" ? "Dark mode" : "Light mode"}
          >
            {theme === "light" ? <Moon size={20} strokeWidth={2} /> : <Sun size={20} strokeWidth={2} />}
          </button>
        </div>
      </nav>
    </header>
  );
}

export function CompactPageHeader({ backHref = "/", backLabel = "Back to search", children }: PageHeaderProps) {
  const { theme, toggleTheme } = useTheme();

  return (
    <header className="border-b border-[#e3e8ef] bg-white dark:border-[#1e3a5c] dark:bg-[#112440]">
      <nav className="mx-auto flex h-16 max-w-[1180px] items-center justify-between px-5 lg:px-8">
        <Link href="/" className="text-lg font-bold tracking-[-0.04em] text-[#0b1f3a] dark:text-[#f0f4fa]">FitSpecs <span className="font-normal text-[#8792a4] dark:text-[#728096]">Workspace</span></Link>
        <div className="flex items-center gap-4">
          {backHref && (
            <Link href={backHref} className="flex items-center gap-2 text-sm font-semibold text-[#66758b] dark:text-[#a8b4c7]">
              <ArrowLeft size={16} /> {backLabel}
            </Link>
          )}
          {children}
          <button
            onClick={toggleTheme}
            aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
            className="grid h-10 w-10 place-items-center rounded-lg border border-[#dfe6ef] bg-white text-[#66758b] hover:bg-[#f7f9fc] dark:border-[#3a5a7e] dark:bg-[#1a3254] dark:text-[#e8edf4] dark:hover:bg-[#224066] transition-colors"
            title={theme === "light" ? "Dark mode" : "Light mode"}
          >
            {theme === "light" ? <Moon size={20} strokeWidth={2} /> : <Sun size={20} strokeWidth={2} />}
          </button>
        </div>
      </nav>
    </header>
  );
}

export function IdentifyPageHeader() {
  const { theme, toggleTheme } = useTheme();

  return (
    <header className="border-b border-[#e8edf4] bg-white dark:border-[#1e3a5c] dark:bg-[#112440]">
      <nav className="mx-auto flex h-16 max-w-[1180px] items-center justify-between px-5 lg:px-8">
        <Link href="/" className="font-bold tracking-[-0.04em] text-[#0b1f3a] dark:text-[#f0f4fa]">FitSpecs</Link>
        <div className="flex items-center gap-4">
          <Link href="/" className="flex items-center gap-2 text-sm font-semibold text-[#66758b] dark:text-[#a8b4c7]">
            <ArrowLeft size={16} /> Back to search
          </Link>
          <button
            onClick={toggleTheme}
            aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
            className="grid h-10 w-10 place-items-center rounded-lg border border-[#dfe6ef] bg-white text-[#66758b] hover:bg-[#f7f9fc] dark:border-[#3a5a7e] dark:bg-[#1a3254] dark:text-[#e8edf4] dark:hover:bg-[#224066] transition-colors"
            title={theme === "light" ? "Dark mode" : "Light mode"}
          >
            {theme === "light" ? <Moon size={20} strokeWidth={2} /> : <Sun size={20} strokeWidth={2} />}
          </button>
        </div>
      </nav>
    </header>
  );
}

export function RepairReportsPageHeader() {
  const { theme, toggleTheme } = useTheme();

  return (
    <header className="border-b border-[#e8edf4] bg-white dark:border-[#1e3a5c] dark:bg-[#112440]">
      <nav className="mx-auto flex h-16 max-w-[900px] items-center justify-between px-5">
        <Link href="/" className="font-bold tracking-[-0.04em] text-[#0b1f3a] dark:text-[#f0f4fa]">FitSpecs</Link>
        <div className="flex items-center gap-4">
          <Link href="/" className="flex items-center gap-2 text-sm font-semibold text-[#66758b] dark:text-[#a8b4c7]">
            <ArrowLeft size={16} /> Back to search
          </Link>
          <button
            onClick={toggleTheme}
            aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
            className="grid h-10 w-10 place-items-center rounded-lg border border-[#dfe6ef] bg-white text-[#66758b] hover:bg-[#f7f9fc] dark:border-[#3a5a7e] dark:bg-[#1a3254] dark:text-[#e8edf4] dark:hover:bg-[#224066] transition-colors"
            title={theme === "light" ? "Dark mode" : "Light mode"}
          >
            {theme === "light" ? <Moon size={20} strokeWidth={2} /> : <Sun size={20} strokeWidth={2} />}
          </button>
        </div>
      </nav>
    </header>
  );
}

export function JoinWorkspaceHeader() {
  const { theme, toggleTheme } = useTheme();

  return (
    <header className="absolute top-5 left-5 right-5 z-10">
      <nav className="mx-auto flex max-w-lg justify-end">
        <button
          onClick={toggleTheme}
          aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
          className="grid h-10 w-10 place-items-center rounded-lg border border-[#dfe6ef] bg-white hover:bg-[#f7f9fc] dark:border-[#2a4a6e] dark:bg-[#112440] dark:hover:bg-[#1a3254] transition-colors"
          title={theme === "light" ? "Dark mode" : "Light mode"}
        >
          {theme === "light" ? <Moon size={20} /> : <Sun size={20} />}
        </button>
      </nav>
    </header>
  );
}

export function ComparePageHeader() {
  const { theme, toggleTheme } = useTheme();

  return (
    <header className="border-b border-[#e8edf4] bg-white dark:border-[#1e3a5c] dark:bg-[#112440]">
      <nav className="mx-auto flex h-16 max-w-[1180px] items-center justify-between px-5 lg:px-8">
        <Link href="/" className="font-bold tracking-[-0.04em] text-[#0b1f3a] dark:text-[#f0f4fa]">FitSpecs</Link>
        <div className="flex items-center gap-4">
          <Link href="/" className="flex items-center gap-2 text-sm font-semibold text-[#66758b] dark:text-[#a8b4c7]">
            <ArrowLeft size={16} /> Back to search
          </Link>
          <button
            onClick={toggleTheme}
            aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
            className="grid h-10 w-10 place-items-center rounded-lg border border-[#dfe6ef] bg-white text-[#66758b] hover:bg-[#f7f9fc] dark:border-[#3a5a7e] dark:bg-[#1a3254] dark:text-[#e8edf4] dark:hover:bg-[#224066] transition-colors"
            title={theme === "light" ? "Dark mode" : "Light mode"}
          >
            {theme === "light" ? <Moon size={20} strokeWidth={2} /> : <Sun size={20} strokeWidth={2} />}
          </button>
        </div>
      </nav>
    </header>
  );
}