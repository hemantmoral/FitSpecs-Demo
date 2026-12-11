"use client";

import { ChangeEvent, useEffect, useState } from "react";
import { ArrowLeft, ImagePlus, Moon, Search, Sun, Upload } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { saveResearchHistory } from "@/lib/workspace";
import { useTheme } from "@/lib/theme";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "";
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

type OCRResult = {
  text: string;
  part_numbers: string[];
  manufacturer: string | null;
  revision_candidates: string[];
};

type Evidence = {
  field_name: string;
  extracted_value: string | null;
  page_number: number | null;
  quoted_excerpt: string | null;
  source: {
    publisher: string;
    title: string;
    source_url: string;
  } | null;
};

type IdentificationMatch = {
  identification_status: "CONFIRMED_CATALOG_PART_NUMBER" | "POSSIBLE_MATCH";
  match_basis: string[];
  component: {
    id: number;
    name: string;
    category: string;
    manufacturer: string | null;
    revision: string | null;
    part_numbers: { part_number: string; identifier_type: string }[];
  };
  evidence: Evidence[];
};

const componentCategories = [
  "Battery",
  "Cooling fan",
  "SSD",
  "RAM",
  "LCD display",
  "Keyboard",
  "Wi-Fi card",
  "Motherboard",
  "Charging port",
  "Other",
];

export default function IdentifyComponentPage() {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [additionalInfo, setAdditionalInfo] = useState("");
  const [category, setCategory] = useState("");
  const [partNumbers, setPartNumbers] = useState("");
  const [manufacturer, setManufacturer] = useState("");
  const [revision, setRevision] = useState("");
  const [ocrStatus, setOcrStatus] = useState("");
  const [ocrCode, setOcrCode] = useState<"available" | "no_text" | "unavailable" | "failed" | null>(null);
  const [ocrText, setOcrText] = useState("");
  const [matches, setMatches] = useState<IdentificationMatch[]>([]);
  const [visuallyConfirmed, setVisuallyConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState("");
  const [historyMessage, setHistoryMessage] = useState("");
  const [historyBusy, setHistoryBusy] = useState(false);

  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const selectImage = (event: ChangeEvent<HTMLInputElement>) => {
    const nextFile = event.target.files?.[0] ?? null;
    setError("");
    setMatches([]);
    setSearched(false);
    setOcrStatus("");
    setOcrCode(null);
    setOcrText("");
    setPartNumbers("");
    setManufacturer("");
    setRevision("");
    setVisuallyConfirmed(false);
    if (!nextFile) {
      setFile(null);
      setPreviewUrl(null);
      return;
    }

    const extension = nextFile.name.split(".").pop()?.toLowerCase();
    if (!extension || !["jpg", "jpeg", "png", "webp"].includes(extension)) {
      setFile(null);
      setPreviewUrl(null);
      setError("Choose a JPG, PNG, or WEBP image.");
      event.target.value = "";
      return;
    }
    if (nextFile.size > MAX_IMAGE_BYTES) {
      setFile(null);
      setPreviewUrl(null);
      setError("Images are limited to 5 MB.");
      event.target.value = "";
      return;
    }
    setFile(nextFile);
    setPreviewUrl(URL.createObjectURL(nextFile));
  };

  const identifyFromPhoto = async () => {
    if (!file) {
      setError("Choose a component photo first.");
      return;
    }
    if (!API_URL) {
      setError("Live photo identification requires the hosted Python service with OCR configured. OCR does not run in this browser.");
      return;
    }
    setBusy(true);
    setError("");
    setSearched(false);
    const data = new FormData();
    data.append("file", file);
    data.append("additional_info", additionalInfo);
    data.append("component_category", category);
    try {
      const response = await fetch(`${API_URL}/api/components/identify`, {
        method: "POST",
        body: data,
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.detail ?? "Could not process this component photo.");
      }
      const result = await response.json() as {
        ocr_status: "available" | "no_text" | "unavailable" | "failed";
        ocr_message: string | null;
        extracted: OCRResult;
        matches: IdentificationMatch[];
        notice: string;
      };
      setOcrCode(result.ocr_status);
      setOcrStatus(result.ocr_message ?? `OCR status: ${result.ocr_status.replace(/_/g, " ")}.`);
      setOcrText(result.extracted.text);
      setPartNumbers(result.extracted.part_numbers.join("\n"));
      setManufacturer(result.extracted.manufacturer ?? "");
      setRevision(result.extracted.revision_candidates.join(" / ").slice(0, 160));
      setMatches(result.matches);
      setSearched(true);
      setVisuallyConfirmed(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not process this component photo.");
    } finally {
      setBusy(false);
    }
  };

  const searchCorrectedDetails = async () => {
    if (!API_URL) {
      setError("Searching corrected details requires the hosted FitSpecs service.");
      return;
    }
    const terms = partNumbers.split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
    if (terms.length > 10) {
      setError("Search no more than 10 part-number candidates at a time.");
      return;
    }
    if (!terms.length && !manufacturer.trim() && !revision.trim() && !additionalInfo.trim()) {
      setError("Enter a part number or another visible detail to search.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`${API_URL}/api/components/identify/search`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          part_numbers: terms,
          manufacturer: manufacturer || null,
          revision: revision || null,
          component_category: category || null,
          additional_info: additionalInfo || null,
          visually_confirmed: visuallyConfirmed,
        }),
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.detail ?? "Could not search the component catalog.");
      }
      const result = await response.json() as { matches: IdentificationMatch[] };
      setMatches(result.matches);
      setSearched(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not search the component catalog.");
    } finally {
      setBusy(false);
    }
  };

  const saveIdentificationHistory = async () => {
    setHistoryBusy(true);
    setError("");
    setHistoryMessage("");
    try {
      await saveResearchHistory({
        event_type: "PHOTO_IDENTIFICATION",
        part_numbers: partNumbers.split(/\r?\n/).map((value) => value.trim()).filter(Boolean),
        manufacturer: manufacturer.trim() || null,
        revision: revision.trim() || null,
        component_category: category || null,
        search_query: additionalInfo.trim() || null,
        result_count: matches.length,
        ocr_status: ocrCode,
      });
      setHistoryMessage("Identification research saved to your workspace. The uploaded image was not saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save identification history.");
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

      <div className="mx-auto max-w-[1000px] px-5 py-10">
        <div className="max-w-3xl">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#1769d2] dark:text-[#5aa0f7]">Photo-to-part identification</p>
          <h1 className="mt-2 text-3xl font-bold tracking-[-0.04em] sm:text-4xl text-[#0b1f3a] dark:text-[#f0f4fa]">Identify a component from its label</h1>
          <p className="mt-3 text-sm leading-6 text-[#66758b] dark:text-[#a8b4c7]">
            Live photo identification requires the hosted Python service and its OCR installation; OCR does not run in this browser. Images are processed for the request only and are not retained in FitSpecs storage. Without the hosted service, no identification result is produced.
          </p>
        </div>

        <section className="mt-7 grid gap-6 rounded-2xl border border-[#e3e8ef] bg-white p-5 sm:p-7 lg:grid-cols-[0.9fr_1.1fr] dark:border-[#1e3a5c] dark:bg-[#112440]">
          <div>
            {!API_URL && (
              <p className="mb-4 rounded-xl border border-[#dce8f7] bg-[#f7fbff] p-4 text-sm leading-6 text-[#66758b] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#a8b4c7]">
                Live identification requires the hosted FitSpecs Python service with Tesseract configured. This demo has no bundled sample photo, so it will not show a fabricated walkthrough or result.
              </p>
            )}
            <label htmlFor="component-photo" className="text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Component photo</label>
            <label className="mt-2 flex min-h-48 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[#bfcde0] bg-[#fafcff] p-5 text-center dark:border-[#1e3a5c] dark:bg-[#0b1f3a]">
              {previewUrl ? (
                <div className="relative h-64 w-full">
                  <Image src={previewUrl} alt="Preview of the selected component" fill unoptimized className="rounded-lg object-contain" />
                </div>
              ) : (
                <>
                  <ImagePlus size={30} className="text-[#1769d2]" />
                  <span className="mt-3 text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Choose a component photo</span>
                  <span className="mt-1 text-xs text-[#8792a4] dark:text-[#728096]">JPG, PNG, or WEBP · up to 5 MB</span>
                </>
              )}
              <input
                id="component-photo"
                type="file"
                accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                onChange={selectImage}
                className="sr-only"
              />
            </label>
            <label htmlFor="component-category" className="mt-5 block text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
              Component category (optional)
              <select id="component-category" value={category} onChange={(event) => setCategory(event.target.value)} className="mt-1.5 h-11 w-full rounded-lg border border-[#dfe6ef] bg-white px-3 text-sm font-normal text-[#0b1f3a] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">
                <option value="">Not sure</option>
                {componentCategories.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            <label htmlFor="additional-info" className="mt-4 block text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
              Extra visible details (optional)
              <textarea
                id="additional-info"
                value={additionalInfo}
                maxLength={200}
                onChange={(event) => setAdditionalInfo(event.target.value)}
                placeholder="For example, text near the connector or a label heading"
                className="mt-1.5 min-h-20 w-full rounded-lg border border-[#dfe6ef] p-3 text-sm font-normal text-[#0b1f3a] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]"
              />
            </label>
            <button onClick={identifyFromPhoto} disabled={!file || busy || !API_URL} className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#1769d2] px-4 text-sm font-bold text-white disabled:opacity-50">
              <Upload size={16} /> {busy ? "Reading photo…" : API_URL ? "Read photo and find candidates" : "Live identification requires hosted service"}
            </button>
          </div>

          <div className="space-y-4">
            <div className="rounded-xl bg-[#f7f9fc] p-4 dark:bg-[#0b1f3a]">
              <h2 className="text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Review the extracted details</h2>
              <p className="mt-1 text-xs leading-5 text-[#728096] dark:text-[#8d9ab5]">OCR can misread characters. Correct these fields before searching; no value is automatically verified.</p>
            </div>
            {ocrStatus && <p role="status" className="rounded-lg border border-[#dfe6ef] p-3 text-sm text-[#66758b] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#a8b4c7]">{ocrStatus}</p>}
            <label htmlFor="part-number-candidates" className="block text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
              Part-number candidates (one per line)
              <textarea
                id="part-number-candidates"
                value={partNumbers}
                onChange={(event) => { setPartNumbers(event.target.value); setVisuallyConfirmed(false); }}
                maxLength={1600}
                placeholder="Enter text exactly as it appears on the label"
                className="mt-1.5 min-h-24 w-full rounded-lg border border-[#dfe6ef] p-3 font-mono text-sm font-normal text-[#0b1f3a] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]"
              />
            </label>
            <label htmlFor="manufacturer" className="block text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
              Manufacturer
              <input id="manufacturer" value={manufacturer} onChange={(event) => setManufacturer(event.target.value)} maxLength={100} className="mt-1.5 h-10 w-full rounded-lg border border-[#dfe6ef] px-3 text-sm font-normal text-[#0b1f3a] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
            </label>
            <label htmlFor="revision" className="block text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
              Revision text
              <input id="revision" value={revision} onChange={(event) => setRevision(event.target.value)} maxLength={160} className="mt-1.5 h-10 w-full rounded-lg border border-[#dfe6ef] px-3 text-sm font-normal text-[#0b1f3a] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
            </label>
            <label className="flex items-start gap-2 text-xs leading-5 text-[#66758b] dark:text-[#8d9ab5]">
              <input type="checkbox" checked={visuallyConfirmed} onChange={(event) => setVisuallyConfirmed(event.target.checked)} className="mt-1" />
              I manually checked every part-number candidate above against the photo. This confirms only the catalog part-number match, not laptop compatibility.
            </label>
            <button onClick={searchCorrectedDetails} disabled={busy || !API_URL} className="flex h-10 items-center justify-center gap-2 rounded-lg border border-[#dfe6ef] px-4 text-sm font-bold disabled:opacity-50 dark:border-[#1a3254]">
              <Search size={16} /> Search corrected details
            </button>
            {ocrText && (
              <details className="rounded-lg border border-[#edf1f5] p-3 dark:border-[#1e3a5c]">
                <summary className="cursor-pointer text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">Show text read from the image</summary>
                <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap text-xs text-[#728096] dark:text-[#8d9ab5]">{ocrText}</pre>
              </details>
            )}
          </div>
          {error && <p role="alert" className="text-sm text-[#b44b4b] lg:col-span-2">{error}</p>}
        </section>

        {searched && (
          <section className="mt-6 rounded-2xl border border-[#e3e8ef] bg-white p-5 sm:p-7 dark:border-[#1e3a5c] dark:bg-[#112440]">
            <h2 className="text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Catalog candidates</h2>
            <p className="mt-1 text-sm leading-6 text-[#728096] dark:text-[#a8b4c7]">
              A photo or matching specification does not establish compatibility. Open the cited source and check exact model and configuration before choosing a replacement.
            </p>
            {matches.length === 0 ? (
              <p className="mt-5 rounded-xl bg-[#f7f9fc] p-5 text-sm text-[#728096] dark:bg-[#0b1f3a] dark:text-[#8d9ab5]">No published catalog records matched these details. Correct the text or submit a manual search; do not infer a part number from appearance alone.</p>
            ) : (
              <div className="mt-5 space-y-4">
                {matches.map((match) => (
                  <article key={match.component.id} className="rounded-xl border border-[#edf1f5] p-4 dark:border-[#1e3a5c] dark:bg-[#0f2038]">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold uppercase tracking-[0.08em] text-[#1769d2] dark:text-[#5aa0f7]">
                          {match.identification_status === "CONFIRMED_CATALOG_PART_NUMBER" ? "Confirmed catalog part-number match" : "Possible catalog match"}
                        </p>
                        <h3 className="mt-1 text-base font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{match.component.name} · {match.component.category}</h3>
                        <p className="mt-1 text-sm text-[#728096] dark:text-[#8d9ab5]">
                          {match.component.manufacturer ?? "Manufacturer not documented"} · {match.component.part_numbers.map((part) => part.part_number).join(", ")}
                          {match.component.revision ? ` · Revision ${match.component.revision}` : ""}
                        </p>
                      </div>
                      <Link href="/components/compare" className="text-xs font-bold text-[#1769d2] dark:text-[#5aa0f7]">
                        Open comparison tool
                      </Link>
                    </div>
                    <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-[#66758b] dark:text-[#a8b4c7]">
                      {match.match_basis.map((basis) => <li key={basis}>{basis}</li>)}
                    </ul>
                    <div className="mt-4 border-t border-[#edf1f5] pt-3 dark:border-[#1e3a5c]">
                      <h4 className="text-xs font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Supporting evidence</h4>
                      {match.evidence.length === 0 ? (
                        <p className="mt-2 text-xs text-[#8792a4] dark:text-[#728096]">No approved part-number citation was returned for this possible match.</p>
                      ) : (
                        <ul className="mt-2 space-y-3">
                          {match.evidence.map((claim, index) => (
                            <li key={`${claim.field_name}-${claim.page_number}-${index}`} className="text-xs">
                              <p className="font-semibold text-[#0b1f3a] dark:text-[#f0f4fa]">{claim.extracted_value} · {claim.source?.publisher ?? "Source"} — {claim.source?.title ?? "Document"}{claim.page_number ? `, page ${claim.page_number}` : ""}</p>
                              {claim.quoted_excerpt && <p className="mt-1 text-[#728096] dark:text-[#8d9ab5]">"{claim.quoted_excerpt}"</p>}
                              {claim.source?.source_url && <a href={claim.source.source_url} target="_blank" rel="noreferrer" className="mt-1 inline-block break-all text-[#1769d2] dark:text-[#5aa0f7]">Open source</a>}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
            <div className="mt-5 border-t border-[#edf1f5] pt-4 dark:border-[#1e3a5c]">
              <button onClick={saveIdentificationHistory} disabled={historyBusy} className="h-10 rounded-lg border border-[#dfe6ef] px-4 text-sm font-bold disabled:opacity-50 dark:border-[#1a3254]">
                {historyBusy ? "Saving…" : "Save research to workspace"}
              </button>
              <Link href="/workspace" className="ml-3 text-xs font-bold text-[#1769d2] dark:text-[#5aa0f7]">Workspace</Link>
              {historyMessage && <p role="status" className="mt-2 text-xs text-[#66758b] dark:text-[#8d9ab5]">{historyMessage}</p>}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
