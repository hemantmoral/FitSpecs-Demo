"use client";

import { ChangeEvent, FormEvent, useEffect, useState } from "react";
import { ArrowLeft, Moon, Sun, Upload } from "lucide-react";
import Link from "next/link";
import { getWorkspaceToken, workspaceFetch } from "@/lib/workspace";
import { sampleLaptopRecords } from "@/lib/sample-laptops";
import { useTheme } from "@/lib/theme";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "";
const DRAFT_KEY = "fitspecs-repair-report-draft";

const laptops = sampleLaptopRecords.map(({ laptop }) => ({
  id: laptop.id,
  brand: laptop.brand,
  family_name: laptop.family_name,
  model_name: laptop.model_name,
  machine_type: laptop.machine_type,
  product_number: laptop.product_number,
}));

type ReportForm = {
  brand: string;
  family: string;
  exact_model: string;
  machine_type: string;
  product_number: string;
  original_part_number: string;
  replacement_part_number: string;
  component_category: string;
  installation_outcome: string;
  physically_fitted: string;
  functioned_correctly: string;
  modifications_required: string;
  notes: string;
};

const initialForm: ReportForm = {
  brand: "",
  family: "",
  exact_model: "",
  machine_type: "",
  product_number: "",
  original_part_number: "",
  replacement_part_number: "",
  component_category: "",
  installation_outcome: "NOT_YET_TESTED",
  physically_fitted: "",
  functioned_correctly: "",
  modifications_required: "",
  notes: "",
};

const outcomes = [
  ["SUCCESSFUL_INSTALLATION", "Successful installation"],
  ["FITTED_DID_NOT_FUNCTION", "Physically fitted but did not function"],
  ["DID_NOT_FIT", "Did not physically fit"],
  ["REQUIRED_MODIFICATION", "Required modification"],
  ["NOT_YET_TESTED", "Not yet tested"],
];

function isReportForm(value: unknown): value is ReportForm {
  return typeof value === "object"
    && value !== null
    && Object.keys(initialForm).every((key) => typeof (value as Record<string, unknown>)[key] === "string");
}

export default function RepairReportsPage() {
  const [form, setForm] = useState(initialForm);
  const [selectedLaptopId, setSelectedLaptopId] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      const params = new URLSearchParams(window.location.search);
      if (params.has("model")) {
        setForm((current) => ({
          ...current,
          brand: params.get("brand") ?? current.brand,
          family: params.get("family") ?? current.family,
          exact_model: params.get("model") ?? current.exact_model,
          machine_type: params.get("machine_type") ?? current.machine_type,
          product_number: params.get("product_number") ?? current.product_number,
        }));
      }

      try {
        const savedDraft = window.localStorage.getItem(DRAFT_KEY);
        if (!savedDraft) return;
        const draft: unknown = JSON.parse(savedDraft);
        if (typeof draft !== "object" || draft === null || !("form" in draft) || !isReportForm(draft.form)) {
          throw new Error("Saved draft has an invalid format.");
        }
        setForm(draft.form);
        if ("selectedLaptopId" in draft && typeof draft.selectedLaptopId === "string") {
          setSelectedLaptopId(draft.selectedLaptopId);
        }
        setMessage("Restored a local draft from this browser. It has not been submitted for review.");
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Could not read the saved local draft.");
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const updateField = (field: keyof ReportForm, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
    setMessage("");
  };

  const chooseLaptop = (event: ChangeEvent<HTMLSelectElement>) => {
    const laptop = laptops.find((item) => String(item.id) === event.target.value);
    setSelectedLaptopId(event.target.value);
    setMessage("");
    if (!laptop) return;
    setForm((current) => ({
      ...current,
      brand: laptop.brand,
      family: laptop.family_name,
      exact_model: laptop.model_name,
      machine_type: laptop.machine_type ?? "",
      product_number: laptop.product_number ?? "",
    }));
  };

  const chooseOutcome = (value: string) => {
    setForm((current) => {
      const next = { ...current, installation_outcome: value };
      if (value === "SUCCESSFUL_INSTALLATION") {
        next.physically_fitted = "true";
        next.functioned_correctly = "true";
      } else if (value === "FITTED_DID_NOT_FUNCTION") {
        next.physically_fitted = "true";
        next.functioned_correctly = "false";
      } else if (value === "DID_NOT_FIT") {
        next.physically_fitted = "false";
        next.functioned_correctly = "";
      } else if (value === "NOT_YET_TESTED") {
        next.functioned_correctly = "";
      }
      return next;
    });
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!API_URL) {
      setError("Live report submission requires the hosted FitSpecs service. Save a local draft instead.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    const report = {
      ...form,
      machine_type: form.machine_type || null,
      product_number: form.product_number || null,
      physically_fitted: form.physically_fitted === "" ? null : form.physically_fitted === "true",
      functioned_correctly: form.functioned_correctly === "" ? null : form.functioned_correctly === "true",
      modifications_required: form.modifications_required || null,
      notes: form.notes || null,
    };
    const data = new FormData();
    data.append("report", JSON.stringify(report));
    photos.forEach((photo) => data.append("photos", photo));
    try {
      const request = { method: "POST", body: data };
      const response = getWorkspaceToken()
        ? await workspaceFetch("/api/repair-reports", request)
        : await fetch(`${API_URL}/api/repair-reports`, request);
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.detail ?? "Could not submit report.");
      }
      setMessage("The hosted service accepted this report for review. It will contribute to public counts only after administrator approval.");
      setForm(initialForm);
      setSelectedLaptopId("");
      setPhotos([]);
      const fileInput = document.getElementById("installation-photos") as HTMLInputElement | null;
      if (fileInput) fileInput.value = "";
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not submit report.");
    } finally {
      setBusy(false);
    }
  };

  const saveDraft = () => {
    setError("");
    try {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ form, selectedLaptopId }));
      setMessage("Local draft saved in this browser only. It has not been submitted for review; selected photos are not included.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the local draft.");
    }
  };

  const { theme, toggleTheme } = useTheme();

  return (
    <main className="min-h-screen bg-[#f7f9fc] text-[#0b1f3a] dark:bg-[#0b1f3a] dark:text-[#f0f4fa]">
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
              className="grid h-10 w-10 place-items-center rounded-lg border border-[#dfe6ef] bg-white hover:bg-[#f7f9fc] dark:border-[#2a4a6e] dark:bg-[#112440] dark:hover:bg-[#1a3254] transition-colors"
              title={theme === "light" ? "Dark mode" : "Light mode"}
            >
              {theme === "light" ? <Moon size={20} /> : <Sun size={20} />}
            </button>
          </div>
        </nav>
      </header>

      <div className="mx-auto max-w-[900px] px-5 py-10">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#1769d2] dark:text-[#5aa0f7]">Technician contribution</p>
          <h1 className="mt-2 text-3xl font-bold tracking-[-0.04em] sm:text-4xl text-[#0b1f3a] dark:text-[#f0f4fa]">Report a repair outcome</h1>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-[#66758b] dark:text-[#a8b4c7]">
            Submit the exact laptop and part numbers, installation result, and optional photos. Every report is private while pending and enters public evidence counts only after review.
          </p>
          <p className="mt-2 max-w-3xl text-xs leading-5 text-[#8792a4] dark:text-[#728096]">
            The laptop selector uses the public demo records. Save a browser-only draft here; live submission is available only when the hosted service is configured.
          </p>
        </div>

        <form onSubmit={submit} className="mt-7 space-y-6 rounded-2xl border border-[#e3e8ef] bg-white p-5 sm:p-7 dark:border-[#1e3a5c] dark:bg-[#112440]">
          <section>
            <h2 className="text-base font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Laptop identification</h2>
            <label className="mt-4 block text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
              Choose a laptop from the public demo records
              <select value={selectedLaptopId} onChange={chooseLaptop} className="mt-1.5 h-11 w-full rounded-lg border border-[#dfe6ef] bg-white px-3 text-sm font-normal text-[#0b1f3a] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">
                <option value="">Enter model details manually</option>
                {laptops.map((laptop) => (
                  <option key={laptop.id} value={laptop.id}>{laptop.brand} {laptop.model_name} · {laptop.machine_type ?? "type not listed"}</option>
                ))}
              </select>
            </label>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {([
                ["brand", "Brand"],
                ["family", "Laptop family"],
                ["exact_model", "Exact model"],
                ["machine_type", "Machine type"],
                ["product_number", "Product number"],
              ] as const).map(([field, label]) => (
                <label key={field} className="text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
                  {label}{field !== "machine_type" && field !== "product_number" ? " *" : ""}
                  <input value={form[field]} onChange={(event) => updateField(field, event.target.value)} required={field === "brand" || field === "family" || field === "exact_model"} className="mt-1.5 h-10 w-full rounded-lg border border-[#dfe6ef] px-3 text-sm font-normal text-[#0b1f3a] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
                </label>
              ))}
            </div>
          </section>

          <section className="border-t border-[#edf1f5] pt-5 dark:border-[#1e3a5c]">
            <h2 className="text-base font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Parts and installation</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {([
                ["component_category", "Component category"],
                ["original_part_number", "Original component part number"],
                ["replacement_part_number", "Replacement part number"],
              ] as const).map(([field, label]) => (
                <label key={field} className="text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
                  {label} *
                  <input value={form[field]} onChange={(event) => updateField(field, event.target.value)} required className="mt-1.5 h-10 w-full rounded-lg border border-[#dfe6ef] px-3 text-sm font-normal text-[#0b1f3a] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
                </label>
              ))}
              <label className="text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
                Installation outcome *
                <select value={form.installation_outcome} onChange={(event) => chooseOutcome(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-[#dfe6ef] bg-white px-3 text-sm font-normal dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">
                  {outcomes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <label className="text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
                Did it physically fit?
                <select value={form.physically_fitted} onChange={(event) => updateField("physically_fitted", event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-[#dfe6ef] bg-white px-3 text-sm font-normal dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">
                  <option value="">Unknown / not assessed</option><option value="true">Yes</option><option value="false">No</option>
                </select>
              </label>
              <label className="text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
                Did it function correctly?
                <select value={form.functioned_correctly} onChange={(event) => updateField("functioned_correctly", event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-[#dfe6ef] bg-white px-3 text-sm font-normal dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">
                  <option value="">Unknown / not tested</option><option value="true">Yes</option><option value="false">No</option>
                </select>
              </label>
              <label className="text-xs font-bold text-[#66758b] dark:text-[#8d9ab5] sm:col-span-2">
                Modifications required
                <textarea value={form.modifications_required} onChange={(event) => updateField("modifications_required", event.target.value)} required={form.installation_outcome === "REQUIRED_MODIFICATION"} className="mt-1.5 min-h-20 w-full rounded-lg border border-[#dfe6ef] p-3 text-sm font-normal dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
              </label>
            </div>
          </section>

          <section className="border-t border-[#edf1f5] pt-5 dark:border-[#1e3a5c]">
            <label className="block text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
              Additional notes
              <textarea value={form.notes} onChange={(event) => updateField("notes", event.target.value)} maxLength={10000} className="mt-1.5 min-h-24 w-full rounded-lg border border-[#dfe6ef] p-3 text-sm font-normal dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
            </label>
            <label className="mt-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[#bfcde0] bg-[#fafcff] px-4 py-6 text-center text-sm font-bold text-[#66758b] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#8d9ab5]">
              <Upload size={20} className="mb-2 text-[#1769d2] dark:text-[#5aa0f7]" />
              Add optional installation photos (up to 3, 5 MB each)
              <span className="mt-1 text-xs font-normal text-[#8792a4] dark:text-[#728096]">JPG, PNG, or WEBP. Only administrators can view uploaded photos.</span>
              <input
                id="installation-photos"
                type="file"
                accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                multiple
                onChange={(event) => setPhotos(Array.from(event.target.files ?? []))}
                className="sr-only"
              />
            </label>
            {photos.length > 0 && <p className="mt-2 text-xs text-[#728096] dark:text-[#a8b4c7]">{photos.map((photo) => photo.name).join(", ")}</p>}
          </section>

          <p className="rounded-xl bg-[#f7f9fc] p-4 text-xs leading-5 text-[#728096] dark:bg-[#0b1f3a] dark:text-[#a8b4c7]">
            Do not include names, email addresses, shop details, serial numbers, or other personal information in notes or photos. FitSpecs does not request contributor identity. Approved results are displayed only as aggregated report counts and never prove universal compatibility.
          </p>
          {error && <p role="alert" className="text-sm text-[#b44b4b]">{error}</p>}
          {message && <p role="status" className="text-sm text-emerald-800 dark:text-emerald-400">{message}</p>}
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={saveDraft} className="h-11 rounded-lg border border-[#dfe6ef] px-5 text-sm font-bold text-[#1769d2] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#5aa0f7]">
              Save local draft
            </button>
            <button disabled={busy || !API_URL} className="h-11 rounded-lg bg-[#1769d2] px-5 text-sm font-bold text-white disabled:opacity-50">
              {busy ? "Submitting…" : API_URL ? "Submit for review" : "Live submission requires hosted service"}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
