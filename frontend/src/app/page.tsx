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
  Wifi,
  X,
} from "lucide-react";
import Link from "next/link";
import { readApiError, workspaceFetch } from "@/lib/workspace";

type LaptopResult = {
  id: number;
  brand: string;
  model_name: string;
  machine_type: string | null;
};

type Brand = {
  id: number;
  name: string;
  slug: string;
  website: string | null;
};

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export default function Home() {
  const [manufacturer, setManufacturer] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("Storage");
  const [results, setResults] = useState<LaptopResult[]>([]);
  const [popularLaptops, setPopularLaptops] = useState<LaptopResult[]>([]);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [apiError, setApiError] = useState("");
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
    Promise.all([
      fetch(`${API_URL}/api/brands`),
      fetch(`${API_URL}/api/laptops?limit=6`),
    ])
      .then(async ([brandResponse, laptopResponse]) => {
        if (!brandResponse.ok || !laptopResponse.ok) {
          throw new Error("FitSpecs data is temporarily unavailable.");
        }
        const [brandRows, laptopPage] = await Promise.all([
          brandResponse.json() as Promise<Brand[]>,
          laptopResponse.json() as Promise<{ items: LaptopResult[] }>,
        ]);
        setBrands(brandRows);
        setPopularLaptops(laptopPage.items);
        setApiError("");
      })
      .catch(() => setApiError("Could not load laptop data. Check the API connection and try again."));
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(async () => {
      if (!query.trim()) {
        setResults([]);
        setApiError("");
        return;
      }
      try {
        const params = new URLSearchParams({ q: query });
        if (manufacturer) params.set("brand", manufacturer);
        const response = await fetch(`${API_URL}/api/laptops/search?${params.toString()}`);
        if (!response.ok) throw new Error("Search request failed");
        setResults(await response.json());
        setApiError("");
      } catch {
        setResults([]);
        setApiError("Search is temporarily unavailable. Please try again.");
      }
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
    <main className="min-h-screen overflow-hidden bg-[#f7f9fc] text-[#0b1f3a]">
      <header className="relative z-40 border-b border-[#e8edf4] bg-white/95">
        <nav className="mx-auto flex h-20 max-w-[1180px] items-center justify-between px-5 lg:px-8">
          <Link href="/" className="flex items-center gap-2.5" aria-label="FitSpecs home">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#1769d2] text-white">
              <Cpu size={20} strokeWidth={2.2} />
            </span>
            <span className="text-xl font-bold tracking-[-0.04em]">FitSpecs</span>
          </Link>

          <div className="hidden items-center gap-8 text-[14px] font-semibold text-[#53627a] md:flex">
            <a className="nav-link" href="#explore">Explore laptops</a>
            <a className="nav-link" href="#components">Components</a>
            <a className="nav-link" href="/identify">Identify from photo</a>
            <a className="nav-link" href="/components/compare">Compare parts</a>
            <a className="nav-link" href="/repair-reports">Repair reports</a>
            <a className="nav-link" href="/workspace">Workspace</a>
            <a className="nav-link" href="#how">How it works</a>
            <a className="nav-link" href="#about">About</a>
          </div>

          <a href="#search" className="hidden h-10 items-center gap-2 rounded-lg border border-[#dfe6ef] px-4 text-sm font-semibold md:flex">
            <Search size={16} /> Search
          </a>
          <button
            className="grid h-10 w-10 place-items-center rounded-lg border border-[#e3e8ef] md:hidden"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label="Toggle navigation"
          >
            {mobileOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </nav>
        {mobileOpen && (
          <div className="absolute left-0 right-0 border-b border-[#e8edf4] bg-white px-5 py-5 shadow-lg md:hidden">
            <div className="mx-auto flex max-w-[1180px] flex-col gap-4 text-sm font-semibold">
              <a href="#explore" onClick={() => setMobileOpen(false)}>Explore laptops</a>
              <a href="#components" onClick={() => setMobileOpen(false)}>Components</a>
              <a href="/identify" onClick={() => setMobileOpen(false)}>Identify from photo</a>
              <a href="/components/compare" onClick={() => setMobileOpen(false)}>Compare parts</a>
              <a href="/repair-reports" onClick={() => setMobileOpen(false)}>Repair reports</a>
              <a href="/workspace" onClick={() => setMobileOpen(false)}>Workspace</a>
              <a href="#how" onClick={() => setMobileOpen(false)}>How it works</a>
              <a href="#about" onClick={() => setMobileOpen(false)}>About</a>
            </div>
          </div>
        )}
      </header>

      <section id="search" className="relative border-b border-[#edf1f6] bg-white">
        <div className="hero-grid absolute inset-0 opacity-50" />
        <div className="relative mx-auto max-w-[1180px] px-5 pb-24 pt-20 text-center lg:px-8 lg:pb-28 lg:pt-24">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-[#dce8f7] bg-[#f7fbff] px-3 py-1.5 text-xs font-bold uppercase tracking-[0.12em] text-[#1769d2]">
            <ShieldCheck size={14} /> Source-backed hardware data
          </div>
          <h1 className="mx-auto max-w-[790px] text-[42px] font-bold leading-[1.08] tracking-[-0.045em] sm:text-[56px] lg:text-[68px]">
            Find the right upgrade<br className="hidden sm:block" /> for your laptop.
          </h1>
          <p className="mx-auto mt-6 max-w-[660px] text-base leading-7 text-[#66758b] sm:text-lg">
            Discover hardware compatibility backed by technical documentation and transparent evidence.
          </p>

          <form
            onSubmit={submitSearch}
            className="mx-auto mt-10 grid max-w-[980px] grid-cols-1 rounded-2xl border border-[#dde5ef] bg-white p-2 text-left shadow-[0_18px_50px_rgba(25,55,95,0.10)] md:grid-cols-[1fr_1.35fr_1fr_165px]"
          >
            <label className="relative border-b border-[#edf1f5] px-4 py-3 md:border-b-0 md:border-r">
              <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-[#8792a4]">Manufacturer</span>
              <select value={manufacturer} onChange={(e) => setManufacturer(e.target.value)} className="mt-1 w-full appearance-none bg-transparent text-sm font-semibold outline-none">
                <option value="">All manufacturers</option>
                {brands.map((brand) => (
                  <option key={brand.id} value={brand.name}>{brand.name}</option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute bottom-5 right-4 text-[#8a96a8]" size={14} />
            </label>
            <label className="relative border-b border-[#edf1f5] px-4 py-3 md:border-b-0 md:border-r">
              <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-[#8792a4]">Laptop model</span>
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a model" className="mt-1 w-full bg-transparent text-sm font-semibold outline-none" />
              {results.length > 0 && query.trim() && (
                <div className="absolute left-0 right-0 top-[68px] z-30 overflow-hidden rounded-xl border border-[#dde5ef] bg-white shadow-xl">
                  {results.slice(0, 5).map((item) => (
                    <a key={item.id} href={`/laptops/${item.id}?component=${encodeURIComponent(category)}`} className="block border-b border-[#f0f3f7] px-4 py-3 last:border-0 hover:bg-[#f7faff]">
                      <span className="block text-sm font-bold">{item.brand} {item.model_name}</span>
                      {item.machine_type && <span className="mt-0.5 block text-xs text-[#7b8798]">{item.machine_type}</span>}
                    </a>
                  ))}
                </div>
              )}
              {query.trim() && results.length === 0 && !apiError && (
                <p className="absolute left-0 right-0 top-[68px] z-30 rounded-xl border border-[#dde5ef] bg-white px-4 py-3 text-sm text-[#728096]">
                  No matching laptop records.
                </p>
              )}
            </label>
            <label className="relative px-4 py-3">
              <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-[#8792a4]">Component</span>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className="mt-1 w-full appearance-none bg-transparent text-sm font-semibold outline-none">
                <option>Storage</option>
                <option>RAM</option>
                <option>Battery</option>
                <option>Display</option>
                <option>Wi-Fi card</option>
              </select>
              <ChevronDown className="pointer-events-none absolute bottom-5 right-4 text-[#8a96a8]" size={14} />
            </label>
            <div className="m-1 grid grid-cols-2 gap-2">
              <button type="submit" className="flex h-[58px] items-center justify-center gap-1 rounded-xl bg-[#1769d2] px-2 text-xs font-bold text-white transition hover:bg-[#115bb9]" aria-label="Search compatibility">
                Search <ArrowRight size={16} />
              </button>
              <button type="button" onClick={saveSearch} className="flex h-[58px] items-center justify-center gap-1 rounded-xl border border-[#dfe6ef] px-2 text-xs font-bold text-[#1769d2]">
                <Save size={15} /> Save
              </button>
            </div>
          </form>
          {(savedSearchMessage || savedSearchError) && (
            <p role={savedSearchError ? "alert" : "status"} className={`mx-auto mt-3 max-w-[980px] text-left text-sm ${savedSearchError ? "text-[#b44b4b]" : "text-[#66758b]"}`}>
              {savedSearchError || savedSearchMessage} <Link href="/workspace" className="font-bold underline">Workspace</Link>
            </p>
          )}
          {apiError && <p role="status" className="mx-auto mt-4 max-w-[980px] text-left text-sm text-[#b44b4b]">{apiError}</p>}
        </div>
      </section>

      <section id="explore" className="bg-[#f7f9fc] py-20">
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
              <button key={brand.id} onClick={() => { setManufacturer(brand.name); document.getElementById("search")?.scrollIntoView({ behavior: "smooth" }); }} className="group flex h-28 items-center justify-center rounded-2xl border border-[#e5eaf1] bg-white text-lg font-bold shadow-[0_5px_18px_rgba(20,45,80,0.03)] transition hover:-translate-y-1 hover:border-[#bdd4f3]">
                <span>{brand.name}</span>
              </button>
            ))}
          </div>

          <div className="mt-16">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#1769d2]">Database</p>
            <h2 className="mt-2 text-3xl font-bold tracking-[-0.04em]">Popular laptop models</h2>
            <div className="mt-8 grid gap-4 md:grid-cols-2">
              {popularLaptops.map((item) => (
                <a key={item.id} href={`/laptops/${item.id}`} className="group flex items-center gap-5 rounded-2xl border border-[#e5eaf1] bg-white p-5 transition hover:border-[#bdd4f3] hover:shadow-[0_12px_30px_rgba(20,45,80,0.07)]">
                  <div className="grid h-20 w-24 place-items-center rounded-xl bg-[#edf4fc] text-[#1769d2]">
                    <Laptop size={42} strokeWidth={1.5} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold uppercase tracking-[0.1em] text-[#1769d2]">{item.brand}</p>
                    <h3 className="mt-1 text-lg font-bold">{item.model_name}</h3>
                    <p className="mt-1 text-sm text-[#7b8798]">{item.machine_type ?? "Configuration not identified"}</p>
                  </div>
                  <ArrowRight className="text-[#a1abba] transition group-hover:translate-x-1 group-hover:text-[#1769d2]" size={18} />
                </a>
              ))}
              {popularLaptops.length === 0 && !apiError && (
                <p className="rounded-2xl border border-[#e5eaf1] bg-white p-5 text-sm text-[#728096]">No public laptop records yet.</p>
              )}
            </div>
          </div>
        </div>
      </section>

      <section id="components" className="border-y border-[#edf1f6] bg-white py-20">
        <div className="mx-auto max-w-[1180px] px-5 lg:px-8">
          <div className="text-center">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#1769d2]">Compatibility coverage</p>
            <h2 className="mt-2 text-3xl font-bold tracking-[-0.04em]">Components, clearly verified</h2>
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
                <div key={label as string} className="flex flex-col items-center rounded-2xl border border-[#edf1f5] bg-[#fbfcfe] px-3 py-7">
                  <ComponentIcon size={26} className="text-[#1769d2]" strokeWidth={1.7} />
                  <span className="mt-3 text-sm font-bold">{label as string}</span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section id="how" className="bg-[#f7f9fc] py-20">
        <div className="mx-auto grid max-w-[1180px] gap-12 px-5 lg:grid-cols-[0.78fr_1.22fr] lg:px-8">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#1769d2]">How it works</p>
            <h2 className="mt-3 max-w-md text-4xl font-bold leading-tight tracking-[-0.04em]">Technical verification, not guesswork.</h2>
            <p className="mt-5 max-w-md text-base leading-7 text-[#69778b]">Every result is designed to keep the exact model, hardware configuration and supporting documentation visible.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            {[
              ["01", "Identify", "Match the exact model, machine type and configuration."],
              ["02", "Verify", "Compare technical evidence from original manufacturer documents."],
              ["03", "Understand", "See status, conditions and limitations before choosing a component."],
            ].map(([number, title, copy]) => (
              <article key={number} className="rounded-2xl border border-[#e5eaf1] bg-white p-6">
                <span className="text-xs font-bold text-[#1769d2]">{number}</span>
                <h3 className="mt-8 text-lg font-bold">{title}</h3>
                <p className="mt-3 text-sm leading-6 text-[#748196]">{copy}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <footer id="about" className="border-t border-[#edf1f6] bg-white">
        <div className="mx-auto max-w-[1180px] px-5 py-10 lg:px-8">
          <div className="flex flex-col gap-8 md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-2.5">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#1769d2] text-white"><Cpu size={17} /></span>
              <span className="font-bold">FitSpecs</span>
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-3 text-sm font-semibold text-[#66758b]">
              <a href="#">About</a><a href="#">Privacy</a><a href="#">Terms</a><a href="#">Data correction</a><a href="#">Contact</a>
            </div>
          </div>
          <div className="mt-8 border-t border-[#edf1f6] pt-6 text-xs text-[#98a2b1]">© 2026 FitSpecs. Know what fits.</div>
        </div>
      </footer>
    </main>
  );
}
