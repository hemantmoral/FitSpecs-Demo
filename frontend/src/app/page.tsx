"use client";

import { useEffect, useState } from "react";
import {
  ArrowRight,
  BatteryCharging,
  ChevronDown,
  Cpu,
  HardDrive,
  Laptop,
  MemoryStick,
  Menu,
  Monitor,
  Save,
  Search,
  ShieldCheck,
  Sun,
  Moon,
  Wifi,
  X,
} from "lucide-react";
import Link from "next/link";
import { readApiError, workspaceFetch } from "@/lib/workspace";
import { sampleLaptopRecords } from "@/lib/sample-laptops";
import { useTheme } from "@/lib/theme";

type LaptopResult = {
  id: number;
  brand: string;
  model_name: string;
  machine_type: string | null;
};

type Brand = {
  id: number;
  name: string;
};

function navigateToStaticRoute(event: React.MouseEvent<HTMLAnchorElement>) {
  if (
    event.defaultPrevented
    || event.button !== 0
    || event.metaKey
    || event.ctrlKey
    || event.shiftKey
    || event.altKey
  ) return;
  event.preventDefault();
  window.location.assign(event.currentTarget.href);
}

const popularLaptops = sampleLaptopRecords.map(({ laptop }) => ({
  id: laptop.id,
  brand: laptop.brand,
  model_name: laptop.model_name,
  machine_type: laptop.machine_type,
  family_name: laptop.family_name,
}));

export default function Home() {
  const { theme, toggleTheme } = useTheme();
  const [manufacturer, setManufacturer] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("Storage");
  const [results, setResults] = useState<LaptopResult[]>([]);
  const [mobileOpen, setMobileOpen] = useState(false);
  const brands: Brand[] = Array.from(new Set(popularLaptops.map((laptop) => laptop.brand)))
    .map((name, index) => ({ id: index + 1, name }));
  const [savedSearchMessage, setSavedSearchMessage] = useState("");
  const [savedSearchError, setSavedSearchError] = useState("");

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      const params = new URLSearchParams(window.location.search);
      if (params.has("q")) setQuery(params.get("q") ?? "");
      if (params.has("brand")) setManufacturer(params.get("brand") ?? "");
      if (params.has("category")) setCategory(params.get("category") ?? "Storage");
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(async () => {
      if (!query.trim()) {
        setResults([]);
        return;
      }
      const normalizedQuery = query.trim().toLocaleLowerCase();
      setResults(popularLaptops.filter((laptop) => (
        (!manufacturer || laptop.brand === manufacturer)
        && `${laptop.brand} ${laptop.family_name} ${laptop.model_name} ${laptop.machine_type ?? ""}`
          .toLocaleLowerCase()
          .includes(normalizedQuery)
      )));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query, manufacturer]);

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
  };

  const saveSearch = async () => {
    setSavedSearchError("");
    setSavedSearchMessage("");
    if (!query.trim()) {
      setSavedSearchError("Enter a laptop model or part number before saving this search.");
      return;
    }
    try {
      const response = await workspaceFetch("/api/workspace/saved-searches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: query.trim(),
          brand: manufacturer || null,
          component_category: category || null,
        }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "Could not save search."));
      setSavedSearchMessage("Search saved to your repair-shop workspace.");
    } catch (reason) {
      setSavedSearchError(reason instanceof Error ? reason.message : "Could not save search.");
    }
  };

  return (
    <main className="min-h-screen overflow-hidden bg-[#f7f9fc] text-[#0b1f3a] dark:bg-[#0b1f3a] dark:text-[#f0f4fa]">
      <header className="relative z-40 border-b border-[#e8edf4] bg-white/95 dark:border-[#1e3a5c] dark:bg-[#112440]/95">
        <nav className="mx-auto flex h-20 max-w-[1180px] items-center gap-4 px-5 lg:px-8">
          <Link href="/" prefetch={false} onClick={navigateToStaticRoute} className="flex shrink-0 items-center gap-2.5" aria-label="FitSpecs home">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#1769d2] text-white">
              <Cpu size={20} strokeWidth={2.2} />
            </span>
            <span className="text-xl font-bold tracking-[-0.04em] text-[#0b1f3a] dark:text-[#f0f4fa]">FitSpecs</span>
          </Link>

          <div className="hidden min-w-0 flex-1 items-center justify-between px-4 text-[14px] font-semibold text-[#53627a] xl:flex">
            <a className="nav-link text-[#53627a] dark:text-[#a8b4c7]" href="#explore">Explore laptops</a>
            <a className="nav-link text-[#53627a] dark:text-[#a8b4c7]" href="#components">Components</a>
            <Link className="nav-link text-[#53627a] dark:text-[#a8b4c7]" href="/identify" prefetch={false} onClick={navigateToStaticRoute}>Identify from photo</Link>
            <Link className="nav-link text-[#53627a] dark:text-[#a8b4c7]" href="/components/compare" prefetch={false} onClick={navigateToStaticRoute}>Compare parts</Link>
            <Link className="nav-link text-[#53627a] dark:text-[#a8b4c7]" href="/repair-reports" prefetch={false} onClick={navigateToStaticRoute}>Repair reports</Link>
            <Link className="nav-link text-[#53627a] dark:text-[#a8b4c7]" href="/workspace" prefetch={false} onClick={navigateToStaticRoute}>Workspace</Link>
            <a className="nav-link text-[#53627a] dark:text-[#a8b4c7]" href="#how">How it works</a>
            <a className="nav-link text-[#53627a] dark:text-[#a8b4c7]" href="#about">About</a>
          </div>

          <a href="#search" className="hidden h-10 shrink-0 items-center gap-2 rounded-lg border border-[#dfe6ef] bg-white px-4 text-sm font-semibold text-[#66758b] hover:bg-[#f7f9fc] dark:border-[#2a4a6e] dark:bg-[#112440] dark:text-[#a8b4c7] dark:hover:bg-[#1a3254] xl:flex">
            <Search size={16} /> Search
          </a>
          <button
            onClick={toggleTheme}
            aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
            className="grid h-10 w-10 place-items-center rounded-lg border border-[#dfe6ef] bg-white text-[#66758b] hover:bg-[#f7f9fc] dark:border-[#3a5a7e] dark:bg-[#1a3254] dark:text-[#e8edf4] dark:hover:bg-[#224066] transition-colors"
            title={theme === "light" ? "Dark mode" : "Light mode"}
          >
            {theme === "light" ? <Moon size={20} strokeWidth={2} /> : <Sun size={20} strokeWidth={2} />}
          </button>
          <button
            className="grid h-10 w-10 place-items-center rounded-lg border border-[#e3e8ef] text-[#53627a] dark:border-[#2a4a6e] dark:text-[#a8b4c7] xl:hidden"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label="Toggle navigation"
          >
            {mobileOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </nav>
        {mobileOpen && (
          <div className="absolute left-0 right-0 border-b border-[#e8edf4] bg-white dark:border-[#1e3a5c] dark:bg-[#112440] px-5 py-5 shadow-lg xl:hidden">
            <div className="mx-auto flex max-w-[1180px] flex-col gap-4 text-sm font-semibold text-[#0b1f3a] dark:text-[#f0f4fa]">
              <a className="text-[#0b1f3a] dark:text-[#f0f4fa]" href="#explore" onClick={() => setMobileOpen(false)}>Explore laptops</a>
              <a className="text-[#0b1f3a] dark:text-[#f0f4fa]" href="#components" onClick={() => setMobileOpen(false)}>Components</a>
              <Link className="text-[#0b1f3a] dark:text-[#f0f4fa]" href="/identify" prefetch={false} onClick={(event) => { setMobileOpen(false); navigateToStaticRoute(event); }}>Identify from photo</Link>
              <Link className="text-[#0b1f3a] dark:text-[#f0f4fa]" href="/components/compare" prefetch={false} onClick={(event) => { setMobileOpen(false); navigateToStaticRoute(event); }}>Compare parts</Link>
              <Link className="text-[#0b1f3a] dark:text-[#f0f4fa]" href="/repair-reports" prefetch={false} onClick={(event) => { setMobileOpen(false); navigateToStaticRoute(event); }}>Repair reports</Link>
              <Link className="text-[#0b1f3a] dark:text-[#f0f4fa]" href="/workspace" prefetch={false} onClick={(event) => { setMobileOpen(false); navigateToStaticRoute(event); }}>Workspace</Link>
              <a className="text-[#0b1f3a] dark:text-[#f0f4fa]" href="#search" onClick={() => setMobileOpen(false)}>Search</a>
              <a className="text-[#0b1f3a] dark:text-[#f0f4fa]" href="#how" onClick={() => setMobileOpen(false)}>How it works</a>
              <a className="text-[#0b1f3a] dark:text-[#f0f4fa]" href="#about" onClick={() => setMobileOpen(false)}>About</a>
            </div>
          </div>
        )}
      </header>

      <section id="search" className="relative border-b border-[#edf1f6] bg-white dark:border-[#1e3a5c] dark:bg-[#112440]">
        <div className="hero-grid absolute inset-0 opacity-50" />
        <div className="relative mx-auto max-w-[1180px] px-5 pb-24 pt-20 text-center lg:px-8 lg:pb-28 lg:pt-24">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-[#dce8f7] bg-[#f7fbff] px-3 py-1.5 text-xs font-bold uppercase tracking-[0.12em] text-[#1769d2] dark:border-[#2a4a6e] dark:bg-[#1a3254] dark:text-[#5aa0f7]">
            <ShieldCheck size={14} /> Source-backed hardware data
          </div>
          <h1 className="mx-auto max-w-[790px] text-[42px] font-bold leading-[1.08] tracking-[-0.045em] sm:text-[56px] lg:text-[68px] text-[#0b1f3a] dark:text-[#f0f4fa]">
            Find the right upgrade<br className="hidden sm:block" /> for your laptop.
          </h1>
          <p className="mx-auto mt-6 max-w-[660px] text-base leading-7 text-[#66758b] dark:text-[#a8b4c7] sm:text-lg">
            Discover hardware compatibility backed by technical documentation and transparent evidence.
          </p>

          <form
            onSubmit={submitSearch}
            className="mx-auto mt-10 grid max-w-[980px] grid-cols-1 rounded-2xl border border-[#dde5ef] bg-white p-2 text-left shadow-[0_18px_50px_rgba(25,55,95,0.10)] dark:border-[#2a4a6e] dark:bg-[#112440] dark:shadow-[0_18px_50px_rgba(0,0,0,0.30)] md:grid-cols-[1fr_1.35fr_1fr_165px]"
          >
            <label className="relative border-b border-[#edf1f5] px-4 py-3 md:border-b-0 md:border-r dark:border-[#1e3a5c]">
              <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-[#8792a4] dark:text-[#728096]">Manufacturer</span>
              <select value={manufacturer} onChange={(e) => setManufacturer(e.target.value)} className="mt-1 w-full appearance-none bg-transparent text-sm font-semibold outline-none text-[#0b1f3a] dark:text-[#f0f4fa]">
                <option value="">All manufacturers</option>
                {brands.map((brand) => (
                  <option key={brand.id} value={brand.name}>{brand.name}</option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute bottom-5 right-4 text-[#8a96a8] dark:text-[#728096]" size={14} />
            </label>
            <label className="relative border-b border-[#edf1f5] px-4 py-3 md:border-b-0 md:border-r dark:border-[#1e3a5c]">
              <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-[#8792a4] dark:text-[#728096]">Laptop model</span>
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a model" className="mt-1 w-full bg-transparent text-sm font-semibold outline-none text-[#0b1f3a] dark:text-[#f0f4fa] placeholder-[#8792a4] dark:placeholder-[#728096]" />
              {results.length > 0 && query.trim() && (
                <div className="absolute left-0 right-0 top-[68px] z-30 overflow-hidden rounded-xl border border-[#dde5ef] bg-white shadow-xl dark:border-[#2a4a6e] dark:bg-[#112440] dark:shadow-[0_18px_50px_rgba(0,0,0,0.30)]">
                  {results.slice(0, 5).map((item) => (
                    <Link key={item.id} href={`/laptops/${item.id}?component=${encodeURIComponent(category)}`} className="block border-b border-[#f0f3f7] px-4 py-3 last:border-0 hover:bg-[#f7faff] dark:border-[#1e3a5c] dark:hover:bg-[#1a3254]">
                      <span className="block text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{item.brand} {item.model_name}</span>
                      {item.machine_type && <span className="mt-0.5 block text-xs text-[#7b8798] dark:text-[#8d9ab5]">{item.machine_type}</span>}
                    </Link>
                  ))}
                </div>
              )}
              {query.trim() && results.length === 0 && (
                <p className="absolute left-0 right-0 top-[68px] z-30 rounded-xl border border-[#dde5ef] bg-white px-4 py-3 text-sm text-[#728096] dark:border-[#2a4a6e] dark:bg-[#112440] dark:text-[#8d9ab5]">
                  No matching laptop in the public demo records.
                </p>
              )}
            </label>
            <label className="relative px-4 py-3 dark:border-[#1e3a5c]">
              <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-[#8792a4] dark:text-[#728096]">Component</span>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className="mt-1 w-full appearance-none bg-transparent text-sm font-semibold outline-none text-[#0b1f3a] dark:text-[#f0f4fa]">
                <option>Storage</option>
                <option>RAM</option>
                <option>Battery</option>
                <option>Display</option>
                <option>Wi-Fi card</option>
              </select>
              <ChevronDown className="pointer-events-none absolute bottom-5 right-4 text-[#8a96a8] dark:text-[#728096]" size={14} />
            </label>
            <div className="m-1 grid grid-cols-2 gap-2">
              <button type="submit" className="flex h-[58px] items-center justify-center gap-1 rounded-xl bg-[#1769d2] px-2 text-xs font-bold text-white transition hover:bg-[#115bb9] dark:bg-[#5aa0f7] dark:hover:bg-[#7ab8f8]" aria-label="Search compatibility">
                Search <ArrowRight size={16} />
              </button>
              <button type="button" onClick={saveSearch} className="flex h-[58px] items-center justify-center gap-1 rounded-xl border border-[#dfe6ef] px-2 text-xs font-bold text-[#1769d2] dark:border-[#2a4a6e] dark:text-[#5aa0f7]">
                <Save size={15} /> Save
              </button>
            </div>
          </form>
          {(savedSearchMessage || savedSearchError) && (
            <p role={savedSearchError ? "alert" : "status"} className={`mx-auto mt-3 max-w-[980px] text-left text-sm ${savedSearchError ? "text-[#b44b4b] dark:text-[#f87171]" : "text-[#66758b] dark:text-[#a8b4c7]"}`}>
              {savedSearchError || savedSearchMessage} <Link href="/workspace" className="font-bold underline text-[#1769d2] dark:text-[#5aa0f7]">Workspace</Link>
            </p>
          )}
        </div>
      </section>

      <section id="explore" className="bg-[#f7f9fc] dark:bg-[#0b1f3a] py-20">
        <div className="mx-auto max-w-[1180px] px-5 lg:px-8">
          <div className="flex items-end justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#1769d2]">Explore</p>
              <h2 className="mt-2 text-3xl font-bold tracking-[-0.04em]">Popular manufacturers</h2>
            </div>
            <a href="#" className="hidden items-center gap-2 text-sm font-bold text-[#1769d2] sm:flex">View all <ArrowRight size={15} /></a>
          </div>
          <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {brands.slice(0, 6).map((brand) => (
              <button key={brand.id} onClick={() => { setManufacturer(brand.name); document.getElementById("search")?.scrollIntoView({ behavior: "smooth" }); }} className="group flex h-28 items-center justify-center rounded-2xl border border-[#e5eaf1] bg-white text-lg font-bold shadow-[0_5px_18px_rgba(20,45,80,0.03)] transition hover:-translate-y-1 hover:border-[#bdd4f3] dark:border-[#1a3254] dark:bg-[#112440] dark:shadow-[0_5px_18px_rgba(0,0,0,0.20)] dark:hover:border-[#2a4a6e]">
                <span className="text-[#0b1f3a] dark:text-[#f0f4fa]">{brand.name}</span>
              </button>
            ))}
          </div>

          <div className="mt-16">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#1769d2] dark:text-[#5aa0f7]">Database</p>
            <h2 className="mt-2 text-3xl font-bold tracking-[-0.04em] text-[#0b1f3a] dark:text-[#f0f4fa]">Popular laptop models</h2>
            <div className="mt-8 grid gap-4 md:grid-cols-2">
              {popularLaptops.map((item) => (
                <Link key={item.id} href={`/laptops/${item.id}`} className="group flex items-center gap-5 rounded-2xl border border-[#e5eaf1] bg-white p-5 transition hover:border-[#bdd4f3] hover:shadow-[0_12px_30px_rgba(20,45,80,0.07)] dark:border-[#1a3254] dark:bg-[#112440] dark:hover:border-[#2a4a6e] dark:hover:shadow-[0_12px_30px_rgba(0,0,0,0.30)]">
                  <div className="grid h-20 w-24 place-items-center rounded-xl bg-[#edf4fc] text-[#1769d2] dark:bg-[#142a4a] dark:text-[#5aa0f7]">
                    <Laptop size={42} strokeWidth={1.5} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold uppercase tracking-[0.1em] text-[#1769d2] dark:text-[#5aa0f7]">{item.brand}</p>
                    <h3 className="mt-1 text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{item.model_name}</h3>
                    <p className="mt-1 text-sm text-[#7b8798] dark:text-[#8d9ab5]">{item.machine_type ?? "Configuration not identified"}</p>
                  </div>
                  <ArrowRight className="text-[#a1abba] transition group-hover:translate-x-1 group-hover:text-[#1769d2] dark:text-[#728096] dark:group-hover:text-[#5aa0f7]" size={18} />
                </Link>
              ))}
              {popularLaptops.length === 0 && (
                <p className="rounded-2xl border border-[#e5eaf1] bg-white p-5 text-sm text-[#728096] dark:border-[#1a3254] dark:bg-[#112440] dark:text-[#8d9ab5]">No public laptop records yet.</p>
              )}
            </div>
          </div>
        </div>
      </section>

      <section id="components" className="border-y border-[#edf1f6] bg-white py-20 dark:border-[#1e3a5c] dark:bg-[#112440]">
        <div className="mx-auto max-w-[1180px] px-5 lg:px-8">
          <div className="text-center">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#1769d2] dark:text-[#5aa0f7]">Compatibility coverage</p>
            <h2 className="mt-2 text-3xl font-bold tracking-[-0.04em] text-[#0b1f3a] dark:text-[#f0f4fa]">Components, clearly verified</h2>
          </div>
          <div className="mt-10 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
            {[
              [MemoryStick, "RAM"],
              [HardDrive, "Storage"],
              [BatteryCharging, "Batteries"],
              [Monitor, "Displays"],
              [Wifi, "Wi-Fi"],
              [Cpu, "Cooling"],
            ].map(([Icon, label]) => {
              const ComponentIcon = Icon as typeof Cpu;
              return (
                <div key={label as string} className="flex flex-col items-center rounded-2xl border border-[#edf1f5] bg-[#fbfcfe] px-3 py-7 dark:border-[#1e3a5c] dark:bg-[#0f2038]">
                  <ComponentIcon size={26} className="text-[#1769d2] dark:text-[#5aa0f7]" strokeWidth={1.7} />
                  <span className="mt-3 text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{label as string}</span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section id="how" className="bg-[#f7f9fc] py-20 dark:bg-[#0b1f3a]">
        <div className="mx-auto grid max-w-[1180px] gap-12 px-5 lg:grid-cols-[0.78fr_1.22fr] lg:px-8">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#1769d2] dark:text-[#5aa0f7]">How it works</p>
            <h2 className="mt-3 max-w-md text-4xl font-bold leading-tight tracking-[-0.04em] text-[#0b1f3a] dark:text-[#f0f4fa]">Technical verification, not guesswork.</h2>
            <p className="mt-5 max-w-md text-base leading-7 text-[#69778b] dark:text-[#a8b4c7]">Every result is designed to keep the exact model, hardware configuration and supporting documentation visible.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            {[
              ["01", "Identify", "Match the exact model, machine type and configuration."],
              ["02", "Verify", "Compare technical evidence from original manufacturer documents."],
              ["03", "Understand", "See status, conditions and limitations before choosing a component."],
            ].map(([number, title, copy]) => (
              <article key={number} className="rounded-2xl border border-[#e5eaf1] bg-white p-6 dark:border-[#1a3254] dark:bg-[#112440]">
                <span className="text-xs font-bold text-[#1769d2] dark:text-[#5aa0f7]">{number}</span>
                <h3 className="mt-8 text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{title}</h3>
                <p className="mt-3 text-sm leading-6 text-[#748196] dark:text-[#8d9ab5]">{copy}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <footer id="about" className="border-t border-[#edf1f6] bg-white dark:border-[#1e3a5c] dark:bg-[#112440]">
        <div className="mx-auto max-w-[1180px] px-5 py-10 lg:px-8">
          <div className="flex flex-col gap-8 md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-2.5">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#1769d2] text-white"><Cpu size={17} /></span>
              <span className="font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">FitSpecs</span>
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-3 text-sm font-semibold text-[#66758b] dark:text-[#a8b4c7]">
              <a href="#" className="hover:text-[#1769d2] dark:hover:text-[#5aa0f7]">About</a><a href="#" className="hover:text-[#1769d2] dark:hover:text-[#5aa0f7]">Privacy</a><a href="#" className="hover:text-[#1769d2] dark:hover:text-[#5aa0f7]">Terms</a><a href="#" className="hover:text-[#1769d2] dark:hover:text-[#5aa0f7]">Data correction</a><a href="#" className="hover:text-[#1769d2] dark:hover:text-[#5aa0f7]">Contact</a>
            </div>
          </div>
          <div className="mt-8 border-t border-[#edf1f6] pt-6 text-xs text-[#98a2b1] dark:border-[#1e3a5c] dark:text-[#728096]">© 2026 FitSpecs. Know what fits.</div>
        </div>
      </footer>
    </main>
  );
}
