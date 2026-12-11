"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRightLeft, Moon, Search, Sun, X } from "lucide-react";
import Link from "next/link";
import { saveResearchHistory } from "@/lib/workspace";
import { useTheme } from "@/lib/theme";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "";

type PartNumber = {
  id: number;
  part_number: string;
  identifier_type: string;
};

type ComponentResult = {
  id: number;
  name: string;
  category: string;
  manufacturer: string | null;
  part_numbers: PartNumber[];
};

type Evidence = {
  field_name: string;
  extracted_value: string | null;
  evidence_type: string;
  review_status: string;
  page_number: number | null;
  quoted_excerpt: string | null;
  verification_date: string | null;
  source: {
    publisher: string;
    title: string;
    source_url: string;
    retrieval_date: string | null;
  };
};

type ComparisonValue = {
  component_id: number;
  value: string | string[] | null;
  state: "supported" | "missing" | "conflict";
  evidence: Evidence[];
};

type ComparisonField = {
  key: string;
  label: string;
  state: "match" | "different" | "incomplete" | "conflict";
  values: ComparisonValue[];
};

type Compatibility = {
  status: string;
  conditions: string | null;
  explanation: string;
  evidence_type: string;
  page_number: number;
  verification_date: string | null;
  source: {
    publisher: string;
    title: string;
    source_url: string;
  };
  laptop: {
    brand: string;
    family_name: string;
    model_name: string;
    machine_type: string | null;
    product_number: string | null;
    configuration_label: string;
  };
};

type ComparisonResult = {
  components: {
    id: number;
    name: string;
    category: string;
    part_numbers: PartNumber[];
    compatibility: Compatibility[];
  }[];
  fields: ComparisonField[];
};

const statusClass: Record<ComparisonField["state"], string> = {
  match: "bg-emerald-50 text-emerald-800",
  different: "bg-amber-50 text-amber-800",
  incomplete: "bg-slate-100 text-slate-700",
  conflict: "bg-rose-50 text-rose-800",
};

function renderValue(value: ComparisonValue["value"]): string {
  if (value === null) return "Not documented";
  return Array.isArray(value) ? value.join(" / ") : value;
}

export default function CompareComponentsPage() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ComponentResult[]>([]);
  const [selected, setSelected] = useState<ComponentResult[]>([]);
  const [comparison, setComparison] = useState<ComparisonResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyMessage, setHistoryMessage] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(async () => {
      if (!query.trim()) {
        setResults([]);
        setError("");
        return;
      }
      if (!API_URL) {
        setResults([]);
        setError("");
        return;
      }
      try {
        const response = await fetch(
          `${API_URL}/api/components/search?q=${encodeURIComponent(query)}`,
        );
        if (!response.ok) throw new Error("Component search failed.");
        setResults(await response.json());
        setError("");
      } catch {
        setResults([]);
        setError("Component search is temporarily unavailable.");
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const addComponent = (component: ComponentResult) => {
    if (selected.some((item) => item.id === component.id)) return;
    setSelected((current) => [...current, component]);
    setComparison(null);
    setError("");
  };

  const removeComponent = (id: number) => {
    setSelected((current) => current.filter((component) => component.id !== id));
    setComparison(null);
  };

  const compare = async () => {
    if (!API_URL) {
      setError("Live comparison requires the hosted FitSpecs service. This repository has no public demo component records to compare.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`${API_URL}/api/components/compare`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ component_ids: selected.map((component) => component.id) }),
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.detail ?? "Could not compare these components.");
      }
      setComparison(await response.json());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not compare these components.");
    } finally {
      setBusy(false);
    }
  };

  const saveComparisonHistory = async () => {
    setHistoryBusy(true);
    setError("");
    setHistoryMessage("");
    try {
      await saveResearchHistory({
        event_type: "COMPONENT_COMPARISON",
        component_ids: selected.map((component) => component.id),
        result_count: comparison?.components.length ?? selected.length,
      });
      setHistoryMessage("Comparison saved to your workspace.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save comparison history.");
    } finally {
      setHistoryBusy(false);
    }
  };

  const { theme, toggleTheme } = useTheme();

  return (
    <main className="min-h-screen bg-[#f7f9fc] text-[#0b1f3a] dark:bg-[#0b1f3a] dark:text-[#f0f4fa]">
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
              className="grid h-10 w-10 place-items-center rounded-lg border border-[#dfe6ef] bg-white hover:bg-[#f7f9fc] dark:border-[#2a4a6e] dark:bg-[#112440] dark:hover:bg-[#1a3254] transition-colors"
              title={theme === "light" ? "Dark mode" : "Light mode"}
            >
              {theme === "light" ? <Moon size={20} /> : <Sun size={20} />}
            </button>
          </div>
        </nav>
      </header>

      <div className="mx-auto max-w-[1180px] px-5 py-10 lg:px-8">
        <div className="max-w-3xl">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#1769d2] dark:text-[#5aa0f7]">Evidence-first tool</p>
          <h1 className="mt-2 text-3xl font-bold tracking-[-0.04em] sm:text-4xl text-[#0b1f3a] dark:text-[#f0f4fa]">Compare components</h1>
          <p className="mt-3 text-sm leading-6 text-[#66758b] dark:text-[#a8b4c7]">
            Compare documented fields, differences and gaps side by side. A match in listed specifications is not, by itself, proof that parts are interchangeable.
          </p>
        </div>

        <section className="mt-7 rounded-2xl border border-[#e3e8ef] bg-white p-5 sm:p-6 dark:border-[#1e3a5c] dark:bg-[#112440]">
          {!API_URL && (
            <p className="mb-4 rounded-xl border border-[#dce8f7] bg-[#f7fbff] p-4 text-sm leading-6 text-[#66758b] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#a8b4c7]">
              This demo has no published component records. To enable comparison, it needs at least two published components, each with a name, category, part number, and approved source-cited field values (source title, URL, page, and supporting excerpt). No specifications are inferred here.
            </p>
          )}
          <label htmlFor="component-search" className="text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Find a component by name or part number</label>
          <div className="mt-2 flex h-12 items-center gap-3 rounded-xl border border-[#dfe6ef] px-4 focus-within:border-[#1769d2] dark:border-[#1a3254] dark:bg-[#0f2038]">
            <Search size={18} className="shrink-0 text-[#8792a4] dark:text-[#728096]" />
            <input
              id="component-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search published components"
              className="w-full bg-transparent text-sm outline-none text-[#0b1f3a] dark:text-[#f0f4fa] placeholder:text-[#8792a4] dark:placeholder:text-[#728096]"
            />
          </div>
          {error && <p role="status" className="mt-3 text-sm text-[#b44b4b]">{error}</p>}
          {query.trim() && results.length > 0 && (
            <div className="mt-3 divide-y divide-[#edf1f5] rounded-xl border border-[#edf1f5] dark:divide-[#1e3a5c] dark:border-[#1e3a5c]">
              {results.map((component) => (
                <div key={component.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                  <div>
                    <p className="text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{component.name} · {component.category}</p>
                    <p className="mt-1 text-xs text-[#728096] dark:text-[#8d9ab5]">
                      {component.manufacturer ?? "Manufacturer not documented"} · {component.part_numbers.map((part) => part.part_number).join(", ")}
                    </p>
                  </div>
                  <button
                    onClick={() => addComponent(component)}
                    disabled={selected.some((item) => item.id === component.id)}
                    className="h-9 rounded-lg border border-[#dfe6ef] px-3 text-xs font-bold disabled:opacity-50 dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]"
                  >
                    {selected.some((item) => item.id === component.id) ? "Added" : "Add to comparison"}
                  </button>
                </div>
              ))}
            </div>
          )}
          {query.trim() && !results.length && !error && (
            <p className="mt-3 rounded-xl bg-[#f7f9fc] p-4 text-sm text-[#728096] dark:bg-[#0b1f3a] dark:text-[#8d9ab5]">
              {!API_URL
                ? "No public component records are bundled with this demo. Add two source-backed published records to enable search and comparison."
                : "No published component matched that search."}
            </p>
          )}

          <div className="mt-5">
            <h2 className="text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Selected ({selected.length})</h2>
            {selected.length ? (
              <ul className="mt-3 flex flex-wrap gap-2">
                {selected.map((component) => (
                  <li key={component.id} className="flex items-center gap-2 rounded-full bg-[#edf4fc] px-3 py-2 text-xs font-semibold text-[#174c88] dark:bg-[#142a4a] dark:text-[#5aa0f7]">
                    {component.name}
                    <button onClick={() => removeComponent(component.id)} aria-label={`Remove ${component.name}`} className="text-[#66758b] hover:text-[#b44b4b] dark:text-[#8d9ab5] dark:hover:text-[#f87171]">
                      <X size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-[#8792a4] dark:text-[#728096]">Search and add two or more published components.</p>
            )}
            <button
              onClick={compare}
              disabled={selected.length < 2 || busy || !API_URL}
              className="mt-4 flex h-10 items-center gap-2 rounded-lg bg-[#1769d2] px-4 text-sm font-bold text-white disabled:opacity-50"
            >
              <ArrowRightLeft size={16} /> {busy ? "Comparing…" : "Compare components"}
            </button>
          </div>
        </section>

        {comparison && (
          <>
            <section className="mt-7 overflow-hidden rounded-2xl border border-[#e3e8ef] bg-white dark:border-[#1e3a5c] dark:bg-[#112440]">
              <div className="border-b border-[#edf1f5] p-5 dark:border-[#1e3a5c]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Specification comparison</h2>
                  <div>
                    <button onClick={saveComparisonHistory} disabled={historyBusy} className="h-9 rounded-lg border border-[#dfe6ef] px-3 text-xs font-bold disabled:opacity-50 dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">
                      {historyBusy ? "Saving…" : "Save comparison"}
                    </button>
                    <Link href="/workspace" className="ml-3 text-xs font-bold text-[#1769d2] dark:text-[#5aa0f7]">Workspace</Link>
                  </div>
                </div>
                <p className="mt-1 text-sm text-[#728096] dark:text-[#a8b4c7]">Values are shown only when supported by approved evidence from published sources.</p>
                {historyMessage && <p role="status" className="mt-2 text-xs text-[#66758b] dark:text-[#8d9ab5]">{historyMessage}</p>}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="bg-[#f7f9fc] dark:bg-[#0b1f3a]">
                      <th className="sticky left-0 z-10 min-w-48 bg-[#f7f9fc] px-4 py-3 text-xs uppercase tracking-wide text-[#728096] dark:bg-[#0b1f3a] dark:text-[#8d9ab5]">Field</th>
                      {comparison.components.map((component) => (
                        <th key={component.id} className="min-w-64 px-4 py-3 align-top">
                          <span className="block font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{component.name}</span>
                          <span className="mt-1 block text-xs font-normal text-[#728096] dark:text-[#8d9ab5]">{component.category}</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {comparison.fields.map((field) => (
                      <tr key={field.key} className="border-t border-[#edf1f5] align-top dark:border-[#1e3a5c]">
                        <th className="sticky left-0 bg-white px-4 py-4 font-semibold dark:bg-[#112440]">
                          {field.label}
                          <span className={`mt-2 inline-flex rounded-full px-2 py-1 text-[10px] font-bold uppercase ${statusClass[field.state]}`}>{field.state}</span>
                        </th>
                        {field.values.map((item) => (
                          <td key={item.component_id} className="px-4 py-4">
                            <span className={`inline-flex rounded-full px-2 py-1 text-[10px] font-bold uppercase ${
                              item.state === "missing" ? statusClass.incomplete : item.state === "conflict" ? statusClass.conflict : statusClass.match
                            }`}>
                              {item.state}
                            </span>
                            <p className="mt-2 break-words font-medium text-[#0b1f3a] dark:text-[#f0f4fa]">{renderValue(item.value)}</p>
                            {item.evidence.map((evidence) => (
                              <div key={`${evidence.source.source_url}-${evidence.page_number}`} className="mt-3 border-l-2 border-[#d9e7f8] pl-3 text-xs text-[#728096] dark:border-[#2a4a6e] dark:text-[#8d9ab5]">
                                <a href={evidence.source.source_url} target="_blank" rel="noreferrer" className="font-semibold text-[#1769d2] underline dark:text-[#5aa0f7]">
                                  {evidence.source.publisher}: {evidence.source.title}
                                </a>
                                {evidence.page_number && <span> · p. {evidence.page_number}</span>}
                                {evidence.quoted_excerpt && <p className="mt-1 leading-5">{evidence.quoted_excerpt}</p>}
                                <p className="mt-1">{evidence.evidence_type.replaceAll("_", " ")} · {evidence.review_status === "CONFLICT" ? "Conflict flagged" : "Approved"} · Retrieved {evidence.source.retrieval_date ?? "date not recorded"} · Reviewed {evidence.verification_date ?? "date not recorded"}</p>
                              </div>
                            ))}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="mt-7 rounded-2xl border border-[#e3e8ef] bg-white p-5 sm:p-6 dark:border-[#1e3a5c] dark:bg-[#112440]">
              <h2 className="text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Documented laptop compatibility</h2>
              <p className="mt-1 text-sm text-[#728096] dark:text-[#a8b4c7]">Each entry applies to the specific listed laptop configuration and its cited evidence only.</p>
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                {comparison.components.map((component) => (
                  <article key={component.id} className="rounded-xl border border-[#edf1f5] p-4 dark:border-[#1e3a5c] dark:bg-[#0f2038]">
                    <h3 className="font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{component.name}</h3>
                    {!component.compatibility.length ? (
                      <p className="mt-2 text-sm text-[#8792a4] dark:text-[#728096]">No published compatibility claims are available.</p>
                    ) : component.compatibility.map((claim, index) => (
                      <div key={`${claim.laptop.model_name}-${index}`} className="mt-3 border-t border-[#edf1f5] pt-3 text-sm dark:border-[#1e3a5c]">
                        <p className="font-semibold text-[#0b1f3a] dark:text-[#f0f4fa]">{claim.laptop.brand} {claim.laptop.model_name} · {claim.laptop.configuration_label}</p>
                        <p className="mt-1 text-xs font-bold uppercase text-[#1769d2] dark:text-[#5aa0f7]">{claim.status}</p>
                        <p className="mt-1 text-xs leading-5 text-[#66758b] dark:text-[#a8b4c7]">{claim.explanation}</p>
                        {claim.conditions && <p className="mt-1 text-xs text-[#66758b] dark:text-[#a8b4c7]">Conditions: {claim.conditions}</p>}
                        <a href={claim.source.source_url} target="_blank" rel="noreferrer" className="mt-2 inline-block text-xs font-semibold text-[#1769d2] underline dark:text-[#5aa0f7]">
                          {claim.source.publisher}: {claim.source.title}, p. {claim.page_number}
                        </a>
                        <p className="mt-1 text-xs text-[#8792a4] dark:text-[#728096]">Verified {claim.verification_date ?? "date not recorded"} · {claim.evidence_type.replaceAll("_", " ")}</p>
                      </div>
                    ))}
                  </article>
                ))}
              </div>
            </section>
          </>
        )}
        <p className="mt-6 text-xs leading-5 text-[#8792a4] dark:text-[#728096]">
          FitSpecs displays cited evidence and missing information explicitly. Specifications alone do not establish interchangeability; confirm connectors, dimensions, device configuration and other applicable requirements before installation.
        </p>
      </div>
    </main>
  );
}
