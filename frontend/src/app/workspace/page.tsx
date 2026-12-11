"use client";

import { FormEvent, useEffect, useState } from "react";
import { ArrowRight, LogOut, Moon, Save, Sun, Trash2 } from "lucide-react";
import Link from "next/link";
import { supabaseBrowserClient } from "@/lib/supabase";
import {
  clearWorkspaceToken,
  getWorkspaceToken,
  readApiError,
  setWorkspaceToken,
  workspaceFetch,
} from "@/lib/workspace";
import { sampleLaptopRecords } from "@/lib/sample-laptops";
import { useTheme } from "@/lib/theme";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "";
const demoLaptop = sampleLaptopRecords[0].laptop;

type Member = {
  user_id: string;
  shop_id: number;
  email: string;
  display_name: string;
  role: "OWNER" | "TECHNICIAN";
  shop_name: string;
};

type Dashboard = {
  member: Member;
  stats: Record<string, number>;
  saved_laptops: {
    id: number;
    model_variant_id: number;
    note: string | null;
    created_at: string;
    laptop: {
      brand: string;
      family_name: string;
      model_name: string;
      machine_type: string | null;
      product_number: string | null;
      configuration_label: string;
    };
  }[];
  saved_searches: {
    id: number;
    query: string;
    brand: string | null;
    component_category: string | null;
    created_at: string;
  }[];
  research_history: {
    id: number;
    event_type: string;
    model_variant_id: number | null;
    component_category: string | null;
    search_query: string | null;
    part_numbers: string[];
    manufacturer: string | null;
    revision: string | null;
    component_ids: number[];
    result_count: number | null;
    ocr_status: string | null;
    created_at: string;
  }[];
  repair_reports: {
    id: number;
    brand: string;
    family: string;
    exact_model: string;
    original_part_number: string;
    replacement_part_number: string;
    component_category: string;
    installation_outcome: string;
    review_status: string;
    review_notes: string | null;
    submitted_at: string;
  }[];
  invitations: {
    id: number;
    email: string;
    role: string;
    expires_at: string | number;
    created_at: string;
  }[];
  notes: {
    id: number;
    target_type: string;
    model_variant_id: number | null;
    component_id: number | null;
    note: string;
    created_at: string;
  }[];
};

export default function WorkspacePage() {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [shopName, setShopName] = useState("");
  const [savedSearchQuery, setSavedSearchQuery] = useState("");
  const [savedSearchBrand, setSavedSearchBrand] = useState("");
  const [savedSearchCategory, setSavedSearchCategory] = useState("");
  const [note, setNote] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteLink, setInviteLink] = useState("");
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [demoMode, setDemoMode] = useState(false);

  const loadDashboard = async (token: string) => {
    if (!API_URL) throw new Error("Live workspace access requires the hosted FitSpecs service.");
    const response = await fetch(`${API_URL}/api/workspace/dashboard`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!response.ok) throw new Error(await readApiError(response, "Could not load workspace."));
    const data = await response.json() as Dashboard;
    setDashboard(data);
    setDisplayName(data.member.display_name);
    setShopName(data.member.shop_name);
  };

  useEffect(() => {
    const token = getWorkspaceToken();
    let active = true;
    if (!token) {
      Promise.resolve().then(() => {
        if (active) setLoading(false);
      });
      return () => {
        active = false;
      };
    }
    if (!API_URL) {
      Promise.resolve().then(() => {
        if (active) {
          setError("Live workspace accounts require the hosted FitSpecs service.");
          setLoading(false);
        }
      });
      return () => {
        active = false;
      };
    }
    fetch(`${API_URL}/api/workspace/dashboard`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(await readApiError(response, "Workspace session expired."));
        const data = await response.json() as Dashboard;
        if (active) {
          setDashboard(data);
          setDisplayName(data.member.display_name);
          setShopName(data.member.shop_name);
        }
      })
      .catch((reason: unknown) => {
        clearWorkspaceToken();
        if (active) {
          setError(reason instanceof Error ? reason.message : "Workspace session expired. Please sign in again.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const submitAuth = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (!API_URL) throw new Error("Live workspace accounts require the hosted FitSpecs service. Use Explore demo workspace to browse sample data.");
      if (supabaseBrowserClient) {
        const result = mode === "register"
          ? await supabaseBrowserClient.auth.signUp({
              email,
              password,
              options: { data: { display_name: displayName, shop_name: shopName } },
            })
          : await supabaseBrowserClient.auth.signInWithPassword({ email, password });
        if (result.error) throw new Error(result.error.message);
        const token = result.data.session?.access_token;
        if (!token) {
          setMessage("Check your email to confirm the Supabase account, then sign in to finish workspace setup.");
          return;
        }
        setWorkspaceToken(token);
        const dashboardResponse = await fetch(`${API_URL}/api/workspace/dashboard`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        if (dashboardResponse.ok) {
          const data = await dashboardResponse.json() as Dashboard;
          setDashboard(data);
          setDisplayName(data.member.display_name);
          setShopName(data.member.shop_name);
          return;
        }
        if (dashboardResponse.status !== 403) {
          throw new Error(await readApiError(dashboardResponse, "Could not load workspace."));
        }
        const metadata = result.data.user?.user_metadata ?? {};
        const profileDisplayName = displayName || metadata.display_name || "";
        const profileShopName = shopName || metadata.shop_name || "";
        if (!profileDisplayName || !profileShopName) {
          throw new Error("This Supabase account has no repair-shop workspace. Create an account with your name and shop name first.");
        }
        const setupResponse = await fetch(`${API_URL}/api/workspace/account`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ display_name: profileDisplayName, shop_name: profileShopName }),
        });
        if (!setupResponse.ok) {
          throw new Error(await readApiError(setupResponse, "Could not create repair-shop workspace."));
        }
        await loadDashboard(token);
        return;
      }

      const response = await fetch(`${API_URL}/api/workspace/${mode === "register" ? "register" : "login"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          mode === "register"
            ? { email, password, display_name: displayName, shop_name: shopName }
            : { email, password },
        ),
      });
      if (!response.ok) throw new Error(await readApiError(response, "Could not sign in."));
      const result = await response.json() as { access_token: string };
      setWorkspaceToken(result.access_token);
      await loadDashboard(result.access_token);
      setPassword("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Workspace authentication failed.");
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    setBusy(true);
    const signOutErrors: string[] = [];
    try {
      try {
        await workspaceFetch("/api/workspace/logout", { method: "POST" });
      } catch (reason) {
        signOutErrors.push(reason instanceof Error ? reason.message : "Could not confirm workspace sign out.");
      }
      if (supabaseBrowserClient) {
        try {
          const { error: authError } = await supabaseBrowserClient.auth.signOut();
          if (authError) signOutErrors.push(authError.message);
        } catch (reason) {
          signOutErrors.push(reason instanceof Error ? reason.message : "Could not sign out of Supabase.");
        }
      }
    } finally {
      clearWorkspaceToken();
      setDashboard(null);
      setPassword("");
      const signOutError = signOutErrors.join(" ");
      setError(signOutError);
      setMessage(signOutError ? "Signed out on this device. Server-side sign out could not be confirmed." : "Signed out.");
      setBusy(false);
    }
  };

  const saveSearch = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await workspaceFetch("/api/workspace/saved-searches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: savedSearchQuery,
          brand: savedSearchBrand || null,
          component_category: savedSearchCategory || null,
        }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "Could not save search."));
      setSavedSearchQuery("");
      setMessage("Search saved to the shop workspace.");
      await loadDashboard(getWorkspaceToken());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save search.");
    } finally {
      setBusy(false);
    }
  };

  const createInvitation = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    setInviteLink("");
    try {
      const response = await workspaceFetch("/api/workspace/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: inviteEmail }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "Could not create technician invitation."));
      const result = await response.json() as { invitation_token: string };
      const basePath = window.location.pathname.replace(/\/workspace\/?$/, "");
      setInviteLink(`${window.location.origin}${basePath}/workspace/join/#token=${encodeURIComponent(result.invitation_token)}`);
      setInviteEmail("");
      setCopiedInvite(false);
      setMessage("Invitation created. Share the one-time link with the invited email address.");
      await loadDashboard(getWorkspaceToken());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create technician invitation.");
    } finally {
      setBusy(false);
    }
  };

  const copyInvitation = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopiedInvite(true);
    } catch {
      setError("Clipboard access is unavailable. Select and copy the invitation link manually.");
    }
  };

  const addNote = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await workspaceFetch("/api/workspace/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target_type: "GENERAL", note }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "Could not save note."));
      setNote("");
      setMessage("Private workspace note saved.");
      await loadDashboard(getWorkspaceToken());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save note.");
    } finally {
      setBusy(false);
    }
  };

  const updateSettings = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await workspaceFetch("/api/workspace/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ display_name: displayName, shop_name: shopName }),
      });
      if (!response.ok) throw new Error(await readApiError(response, "Could not update account settings."));
      await loadDashboard(getWorkspaceToken());
      setMessage("Workspace settings updated.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update account settings.");
    } finally {
      setBusy(false);
    }
  };

  const removeItem = async (path: string, successMessage: string) => {
    setError("");
    try {
      const response = await workspaceFetch(path, { method: "DELETE" });
      if (!response.ok) throw new Error(await readApiError(response, "Could not remove this item."));
      setMessage(successMessage);
      await loadDashboard(getWorkspaceToken());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not remove this item.");
    }
  };

  const { theme, toggleTheme } = useTheme();

  if (demoMode) {
    return (
      <main className="min-h-screen bg-[#f3f6fa] text-[#0b1f3a] dark:bg-[#0b1f3a] dark:text-[#f0f4fa]">
        <header className="border-b border-[#e3e8ef] bg-white dark:border-[#1e3a5c] dark:bg-[#112440]">
          <nav className="mx-auto flex h-16 max-w-[1180px] items-center justify-between px-5 lg:px-8">
            <Link href="/" className="text-lg font-bold tracking-[-0.04em] text-[#0b1f3a] dark:text-[#f0f4fa]">FitSpecs <span className="font-normal text-[#8792a4] dark:text-[#728096]">Workspace demo</span></Link>
            <div className="flex items-center gap-4">
              <span className="rounded-full bg-[#edf4fc] px-3 py-1 text-xs font-bold text-[#174c88] dark:bg-[#142a4a] dark:text-[#5aa0f7]">Sample data</span>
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
        <div className="mx-auto max-w-[1180px] px-5 py-9 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#1769d2] dark:text-[#5aa0f7]">Browser-only preview</p>
              <h1 className="mt-2 text-3xl font-bold tracking-[-0.04em] text-[#0b1f3a] dark:text-[#f0f4fa]">Explore demo workspace</h1>
              <p className="mt-2 text-sm text-[#728096] dark:text-[#a8b4c7]">No account, email, password, or service request is needed. This preview is not a real shop account and changes are not saved.</p>
            </div>
            <button type="button" onClick={() => setDemoMode(false)} className="h-10 rounded-lg border border-[#dfe6ef] bg-white px-4 text-sm font-bold dark:border-[#1a3254] dark:bg-[#112440] dark:text-[#f0f4fa]">Return to sign in</button>
          </div>
          <div className="mt-7 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
            {[
              ["Saved laptop models", "1"],
              ["Saved searches", "1"],
              ["Research reports", "0"],
              ["Repair submissions", "0"],
              ["Pending review", "0"],
              ["Personal notes", "0"],
            ].map(([label, count]) => (
              <article key={label} className="rounded-xl border border-[#e3e8ef] bg-white p-4 dark:border-[#1e3a5c] dark:bg-[#112440]">
                <p className="text-2xl font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{count}</p>
                <p className="mt-1 text-xs text-[#728096] dark:text-[#8d9ab5]">{label}</p>
              </article>
            ))}
          </div>
          <div className="mt-6 grid gap-6 lg:grid-cols-[1.25fr_0.75fr]">
            <section className="rounded-2xl border border-[#e3e8ef] bg-white p-5 sm:p-6 dark:border-[#1e3a5c] dark:bg-[#112440]">
              <h2 className="text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Saved laptop models</h2>
              <Link href={`/laptops/${demoLaptop.id}`} className="mt-4 block rounded-xl border border-[#edf1f5] p-4 text-sm font-bold text-[#1769d2] dark:border-[#1e3a5c] dark:bg-[#0f2038]">
                {demoLaptop.brand} {demoLaptop.model_name} · {demoLaptop.configuration_label}
                <span className="mt-1 block text-xs font-normal text-[#8792a4] dark:text-[#728096]">Demo record · no verified hardware specifications are published</span>
              </Link>
              <h2 className="mt-8 text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Saved searches</h2>
              <p className="mt-3 rounded-xl bg-[#f7f9fc] p-4 text-sm text-[#66758b] dark:bg-[#0b1f3a] dark:text-[#a8b4c7]">ThinkPad T480 · Lenovo</p>
            </section>
            <section className="rounded-2xl border border-[#e3e8ef] bg-white p-5 sm:p-6 dark:border-[#1e3a5c] dark:bg-[#112440]">
              <h2 className="text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Repair-outcome submissions</h2>
              <p className="mt-3 text-sm text-[#8792a4] dark:text-[#728096]">No sample repair outcomes are published. This preview does not imply a compatibility result.</p>
            </section>
          </div>
        </div>
      </main>
    );
  }

  if (!dashboard) {
    if (loading) {
      return (
        <main className="grid min-h-screen place-items-center bg-[#f7f9fc] px-5 text-sm font-semibold text-[#66758b] dark:bg-[#0b1f3a] dark:text-[#a8b4c7]">
          Checking workspace session…
        </main>
      );
    }
    return (
      <main className="grid min-h-screen place-items-center bg-[#f7f9fc] px-5 text-[#0b1f3a] dark:bg-[#0b1f3a] dark:text-[#f0f4fa]">
        <form onSubmit={submitAuth} className="w-full max-w-lg rounded-2xl border border-[#e3e8ef] bg-white p-6 shadow-[0_20px_60px_rgba(20,45,80,0.08)] sm:p-8 dark:border-[#1e3a5c] dark:bg-[#112440] dark:shadow-[0_20px_60px_rgba(0,0,0,0.30)]">
          <Link href="/" className="text-sm font-bold text-[#66758b] dark:text-[#a8b4c7]">← FitSpecs</Link>
          <p className="mt-7 text-xs font-bold uppercase tracking-[0.14em] text-[#1769d2] dark:text-[#5aa0f7]">Repair-shop workspace</p>
          <h1 className="mt-2 text-3xl font-bold tracking-[-0.04em] text-[#0b1f3a] dark:text-[#f0f4fa]">{mode === "register" ? "Create your workspace" : "Sign in to your workspace"}</h1>
          <p className="mt-2 text-sm leading-6 text-[#728096] dark:text-[#a8b4c7]">Save research, keep shop notes, and revisit reviewed repair reports. Dashboard counts reflect saved records only.</p>
          <div className="mt-6 grid grid-cols-2 rounded-lg bg-[#f4f7fb] p-1 text-sm font-bold dark:bg-[#0f2038]">
            <button type="button" onClick={() => { setMode("login"); setError(""); setMessage(""); }} className={`h-9 rounded-md ${mode === "login" ? "bg-white shadow-sm text-[#0b1f3a]" : "text-[#728096] dark:text-[#8d9ab5]"}`}>Sign in</button>
            <button type="button" onClick={() => { setMode("register"); setError(""); setMessage(""); }} className={`h-9 rounded-md ${mode === "register" ? "bg-white shadow-sm text-[#0b1f3a]" : "text-[#728096] dark:text-[#8d9ab5]"}`}>Create account</button>
          </div>
          <label className="mt-5 block text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
            Email
            <input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} className="mt-1.5 h-11 w-full rounded-lg border border-[#dfe6ef] px-3 text-sm font-normal text-[#0b1f3a] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
          </label>
          <label className="mt-4 block text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
            Password {mode === "register" && <span className="font-normal">(at least 12 characters)</span>}
            <input type="password" autoComplete={mode === "register" ? "new-password" : "current-password"} minLength={mode === "register" ? 12 : 1} maxLength={128} required value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1.5 h-11 w-full rounded-lg border border-[#dfe6ef] px-3 text-sm font-normal text-[#0b1f3a] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
          </label>
          {mode === "register" && (
            <>
              <label className="mt-4 block text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
                Your name
                <input required maxLength={100} value={displayName} onChange={(event) => setDisplayName(event.target.value)} className="mt-1.5 h-11 w-full rounded-lg border border-[#dfe6ef] px-3 text-sm font-normal text-[#0b1f3a] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
              </label>
              <label className="mt-4 block text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
                Repair shop name
                <input required maxLength={150} value={shopName} onChange={(event) => setShopName(event.target.value)} className="mt-1.5 h-11 w-full rounded-lg border border-[#dfe6ef] px-3 text-sm font-normal text-[#0b1f3a] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
              </label>
            </>
          )}
          {error && <p role="alert" className="mt-4 text-sm text-[#b44b4b]">{error}</p>}
          {message && <p role="status" className="mt-4 text-sm text-[#66758b] dark:text-[#a8b4c7]">{message}</p>}
          <button disabled={busy || loading} className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#1769d2] text-sm font-bold text-white disabled:opacity-50">
            {busy || loading ? "Please wait…" : mode === "register" ? "Create shop workspace" : "Sign in"}
          </button>
          <p className="mt-4 text-xs leading-5 text-[#8792a4] dark:text-[#728096]">
            Workspace records are private to the shop account. Do not store customer credentials or personal data in notes.
          </p>
          <button type="button" onClick={() => setDemoMode(true)} className="mt-4 h-11 w-full rounded-lg border border-[#dfe6ef] text-sm font-bold text-[#1769d2] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#5aa0f7]">
            Explore demo workspace
          </button>
          {!API_URL && <p className="mt-3 text-xs leading-5 text-[#8792a4] dark:text-[#728096]">Live sign-in requires the hosted FitSpecs service. Explore the local sample preview without credentials.</p>}
        </form>
      </main>
    );
  }

  const metricCards = [
    ["Saved laptop models", dashboard.stats.saved_laptops ?? 0],
    ["Saved searches", dashboard.stats.saved_searches ?? 0],
    ["Research reports", dashboard.stats.research_history ?? 0],
    ["Repair submissions", dashboard.stats.repair_reports ?? 0],
    ["Pending review", dashboard.stats.pending_repair_reports ?? 0],
    ...(dashboard.member.role === "OWNER" ? [["Pending invitations", dashboard.stats.pending_invitations ?? 0] as [string, number]] : []),
    ["Personal notes", dashboard.stats.notes ?? 0],
  ];

  return (
    <main className="min-h-screen bg-[#f3f6fa] text-[#0b1f3a] dark:bg-[#0b1f3a] dark:text-[#f0f4fa]">
      <header className="border-b border-[#e3e8ef] bg-white dark:border-[#1e3a5c] dark:bg-[#112440]">
        <nav className="mx-auto flex h-16 max-w-[1180px] items-center justify-between px-5 lg:px-8">
          <Link href="/" className="text-lg font-bold tracking-[-0.04em] text-[#0b1f3a] dark:text-[#f0f4fa]">FitSpecs <span className="font-normal text-[#8792a4] dark:text-[#728096]">Workspace</span></Link>
          <div className="flex items-center gap-4">
            <button onClick={signOut} disabled={busy} className="flex items-center gap-2 text-sm font-bold text-[#66758b] dark:text-[#a8b4c7]"><LogOut size={16} /> Sign out</button>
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

      <div className="mx-auto max-w-[1180px] px-5 py-9 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#1769d2] dark:text-[#5aa0f7]">{dashboard.member.role.replace(/_/g, " ")}</p>
            <h1 className="mt-2 text-3xl font-bold tracking-[-0.04em] text-[#0b1f3a] dark:text-[#f0f4fa]">{dashboard.member.shop_name}</h1>
            <p className="mt-1 text-sm text-[#728096] dark:text-[#a8b4c7]">Welcome, {dashboard.member.display_name} · {dashboard.member.email}</p>
          </div>
          <Link href="/" className="flex h-10 items-center gap-2 rounded-lg border border-[#dfe6ef] bg-white px-4 text-sm font-bold dark:border-[#1a3254] dark:bg-[#112440] dark:text-[#f0f4fa]"><ArrowRight size={16} /> Find a part</Link>
        </div>

        <div className="mt-7 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          {metricCards.map(([label, count]) => (
            <article key={label} className="rounded-xl border border-[#e3e8ef] bg-white p-4 dark:border-[#1e3a5c] dark:bg-[#112440]">
              <p className="text-2xl font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{count}</p>
              <p className="mt-1 text-xs text-[#728096] dark:text-[#8d9ab5]">{label}</p>
            </article>
          ))}
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-[1.25fr_0.75fr]">
          <section className="rounded-2xl border border-[#e3e8ef] bg-white p-5 sm:p-6 dark:border-[#1e3a5c] dark:bg-[#112440]">
            <h2 className="text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Saved laptop models</h2>
            {dashboard.saved_laptops.length ? (
              <ul className="mt-4 divide-y divide-[#edf1f5] dark:divide-[#1e3a5c]">
                {dashboard.saved_laptops.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <Link href={`/laptops/${item.model_variant_id}`} className="text-sm font-bold text-[#1769d2] dark:text-[#5aa0f7]">
                      {item.laptop.brand} {item.laptop.model_name} · {item.laptop.configuration_label}
                      <span className="mt-1 block text-xs font-normal text-[#8792a4] dark:text-[#728096]">{item.laptop.machine_type ?? "Machine type not listed"}{item.note ? ` · ${item.note}` : ""}</span>
                    </Link>
                    <button onClick={() => void removeItem(`/api/workspace/saved-laptops/${item.id}`, "Saved laptop removed.")} aria-label="Remove saved laptop" className="rounded-md p-2 text-[#8792a4] hover:text-[#b44b4b] dark:text-[#728096] dark:hover:text-[#f87171]"><Trash2 size={16} /></button>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-3 text-sm text-[#8792a4] dark:text-[#728096]">No laptop models saved yet. Save a published model from its detail page.</p>}

            <h2 className="mt-8 text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Saved searches</h2>
            <form onSubmit={saveSearch} className="mt-3 grid gap-2 sm:grid-cols-[1fr_0.7fr_0.7fr_auto]">
              <input required value={savedSearchQuery} onChange={(event) => setSavedSearchQuery(event.target.value)} placeholder="Search query" className="h-10 rounded-lg border border-[#dfe6ef] px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
              <input value={savedSearchBrand} onChange={(event) => setSavedSearchBrand(event.target.value)} placeholder="Brand filter" className="h-10 rounded-lg border border-[#dfe6ef] px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
              <input value={savedSearchCategory} onChange={(event) => setSavedSearchCategory(event.target.value)} placeholder="Component filter" className="h-10 rounded-lg border border-[#dfe6ef] px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
              <button disabled={busy} className="flex h-10 items-center justify-center gap-2 rounded-lg bg-[#1769d2] px-3 text-xs font-bold text-white disabled:opacity-50"><Save size={14} /> Save</button>
            </form>
            {dashboard.saved_searches.length ? (
              <ul className="mt-3 divide-y divide-[#edf1f5] dark:divide-[#1e3a5c]">
                {dashboard.saved_searches.map((item) => {
                  const params = new URLSearchParams({ q: item.query });
                  if (item.brand) params.set("brand", item.brand);
                  if (item.component_category) params.set("category", item.component_category);
                  return (
                    <li key={item.id} className="flex items-center justify-between gap-3 py-3">
                      <Link href={`/?${params.toString()}`} className="text-sm font-semibold text-[#1769d2] dark:text-[#5aa0f7]">
                        {item.query}{item.brand ? ` · ${item.brand}` : ""}{item.component_category ? ` · ${item.component_category}` : ""}
                      </Link>
                      <button onClick={() => void removeItem(`/api/workspace/saved-searches/${item.id}`, "Saved search removed.")} aria-label="Remove saved search" className="rounded-md p-2 text-[#8792a4] hover:text-[#b44b4b] dark:text-[#728096] dark:hover:text-[#f87171]"><Trash2 size={16} /></button>
                    </li>
                  );
                })}
              </ul>
            ) : <p className="mt-3 text-sm text-[#8792a4] dark:text-[#728096]">Save model or part-number searches here for your shop.</p>}
          </section>

          <div className="space-y-6">
            <section className="rounded-2xl border border-[#e3e8ef] bg-white p-5 sm:p-6 dark:border-[#1e3a5c] dark:bg-[#112440]">
              <h2 className="text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Account settings</h2>
              <form onSubmit={updateSettings} className="mt-4 space-y-3">
                <label className="block text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">Display name<input required value={displayName} onChange={(event) => setDisplayName(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-[#dfe6ef] px-3 text-sm font-normal text-[#0b1f3a] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" /></label>
                <label className="block text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">Repair shop name<input required value={shopName} onChange={(event) => setShopName(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-[#dfe6ef] px-3 text-sm font-normal text-[#0b1f3a] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" /></label>
                <button disabled={busy} className="h-10 rounded-lg border border-[#dfe6ef] px-3 text-sm font-bold disabled:opacity-50 dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">Save settings</button>
              </form>
            </section>
            {dashboard.member.role === "OWNER" && (
              <section className="rounded-2xl border border-[#e3e8ef] bg-white p-5 sm:p-6 dark:border-[#1e3a5c] dark:bg-[#112440]">
                <h2 className="text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Technician access</h2>
                <p className="mt-1 text-xs leading-5 text-[#728096] dark:text-[#a8b4c7]">Create a single-use link bound to the invited email. Links expire after seven days; FitSpecs does not send email.</p>
                <form onSubmit={createInvitation} className="mt-3 flex gap-2">
                  <input required type="email" value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} placeholder="technician@example.com" className="h-10 min-w-0 flex-1 rounded-lg border border-[#dfe6ef] px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
                  <button disabled={busy} className="h-10 rounded-lg bg-[#1769d2] px-3 text-xs font-bold text-white disabled:opacity-50">Create link</button>
                </form>
                {inviteLink && (
                  <div className="mt-3">
                    <label className="block text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">One-time invitation link
                      <input readOnly value={inviteLink} onFocus={(event) => event.currentTarget.select()} className="mt-1.5 h-10 w-full rounded-lg border border-[#dfe6ef] px-3 text-xs font-normal text-[#0b1f3a] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
                    </label>
                    <button onClick={copyInvitation} className="mt-2 text-xs font-bold text-[#1769d2] dark:text-[#5aa0f7]">{copiedInvite ? "Copied" : "Copy link"}</button>
                  </div>
                )}
                {dashboard.invitations.length ? (
                  <ul className="mt-3 divide-y divide-[#edf1f5] dark:divide-[#1e3a5c]">
                    {dashboard.invitations.map((invitation) => (
                      <li key={invitation.id} className="flex items-center justify-between gap-2 py-2">
                        <div>
                          <p className="text-xs font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{invitation.email}</p>
                          <p className="mt-0.5 text-[10px] text-[#8792a4] dark:text-[#728096]">Expires {new Date(typeof invitation.expires_at === "number" ? invitation.expires_at * 1000 : invitation.expires_at).toLocaleString()}</p>
                        </div>
                        <button onClick={() => void removeItem(`/api/workspace/invitations/${invitation.id}`, "Invitation revoked.")} className="text-xs font-bold text-[#b44b4b]">Revoke</button>
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-3 text-xs text-[#8792a4] dark:text-[#728096]">No pending technician invitations.</p>}
              </section>
            )}
            <section className="rounded-2xl border border-[#e3e8ef] bg-white p-5 sm:p-6 dark:border-[#1e3a5c] dark:bg-[#112440]">
              <h2 className="text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Personal notes</h2>
              <form onSubmit={addNote} className="mt-3">
                <textarea required maxLength={5000} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Private note for your workspace…" className="min-h-24 w-full rounded-lg border border-[#dfe6ef] p-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
                <button disabled={busy} className="mt-2 h-9 rounded-lg bg-[#1769d2] px-3 text-xs font-bold text-white disabled:opacity-50">Save note</button>
              </form>
              {dashboard.notes.length ? (
                <ul className="mt-3 space-y-2">
                  {dashboard.notes.map((item) => (
                    <li key={item.id} className="flex items-start justify-between gap-2 rounded-lg bg-[#f7f9fc] p-3 dark:bg-[#0b1f3a]">
                      <p className="whitespace-pre-wrap text-xs leading-5 text-[#0b1f3a] dark:text-[#f0f4fa]">{item.note}</p>
                      <button onClick={() => void removeItem(`/api/workspace/notes/${item.id}`, "Note removed.")} aria-label="Delete note" className="shrink-0 p-1 text-[#8792a4] hover:text-[#b44b4b] dark:text-[#728096] dark:hover:text-[#f87171]"><Trash2 size={14} /></button>
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-3 text-xs text-[#8792a4] dark:text-[#728096]">Notes are visible only to your signed-in account.</p>}
            </section>
          </div>
        </div>

        <section className="mt-6 rounded-2xl border border-[#e3e8ef] bg-white p-5 sm:p-6 dark:border-[#1e3a5c] dark:bg-[#112440]">
          <h2 className="text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Research history</h2>
          <p className="mt-1 text-sm text-[#728096] dark:text-[#a8b4c7]">History stores searchable details and record references only; uploaded identification images are never saved.</p>
          {dashboard.research_history.length ? (
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {dashboard.research_history.map((item) => (
                <article key={item.id} className="rounded-xl border border-[#edf1f5] p-4 dark:border-[#1e3a5c] dark:bg-[#0f2038]">
                  <p className="text-xs font-bold uppercase tracking-[0.08em] text-[#1769d2] dark:text-[#5aa0f7]">{item.event_type.replace(/_/g, " ")}</p>
                  <p className="mt-2 text-sm font-semibold text-[#0b1f3a] dark:text-[#f0f4fa]">
                    {item.event_type === "COMPATIBILITY_REPORT"
                      ? `Laptop configuration #${item.model_variant_id}${item.component_category ? ` · ${item.component_category}` : ""}`
                      : item.event_type === "PHOTO_IDENTIFICATION"
                        ? [item.part_numbers.join(", "), item.manufacturer, item.revision].filter(Boolean).join(" · ") || "Photo identification"
                        : `Components ${item.component_ids.join(", ")}`}
                  </p>
                  <p className="mt-1 text-xs text-[#8792a4] dark:text-[#728096]">{item.result_count ?? 0} result(s) · {new Date(item.created_at).toLocaleString()}</p>
                  <Link href={item.event_type === "COMPATIBILITY_REPORT" && item.model_variant_id ? `/laptops/${item.model_variant_id}` : item.event_type === "PHOTO_IDENTIFICATION" ? "/identify" : "/components/compare"} className="mt-3 inline-block text-xs font-bold text-[#1769d2] dark:text-[#5aa0f7]">
                    Revisit research
                  </Link>
                  <button onClick={() => void removeItem(`/api/workspace/history/${item.id}`, "Research history removed.")} className="ml-4 text-xs font-bold text-[#8792a4] dark:text-[#728096]">Remove</button>
                </article>
              ))}
            </div>
          ) : <p className="mt-3 text-sm text-[#8792a4] dark:text-[#728096]">Saved compatibility reports, photo identification requests and comparisons will appear here.</p>}
        </section>

        <section className="mt-6 rounded-2xl border border-[#e3e8ef] bg-white p-5 sm:p-6 dark:border-[#1e3a5c] dark:bg-[#112440]">
          <h2 className="text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Repair-outcome submissions</h2>
          {dashboard.repair_reports.length ? (
            <ul className="mt-4 divide-y divide-[#edf1f5] dark:divide-[#1e3a5c]">
              {dashboard.repair_reports.map((report) => (
                <li key={report.id} className="py-3">
                  <p className="text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{report.brand} {report.exact_model} · {report.component_category}</p>
                  <p className="mt-1 text-xs text-[#728096] dark:text-[#8d9ab5]">{report.original_part_number} → {report.replacement_part_number} · {report.installation_outcome.replace(/_/g, " ")} · {report.review_status.replace(/_/g, " ")}</p>
                  {report.review_notes && <p className="mt-1 text-xs text-[#8792a4] dark:text-[#728096]">Review note: {report.review_notes}</p>}
                </li>
              ))}
            </ul>
          ) : <p className="mt-3 text-sm text-[#8792a4] dark:text-[#728096]">Authenticated submissions from your shop appear here. <Link href="/repair-reports" className="font-bold text-[#1769d2] dark:text-[#5aa0f7]">Submit a repair outcome</Link>.</p>}
        </section>
        {error && <p role="alert" className="mt-5 text-sm text-[#b44b4b]">{error}</p>}
        {message && <p role="status" className="mt-5 text-sm text-[#66758b] dark:text-[#a8b4c7]">{message}</p>}
      </div>
    </main>
  );
}
