"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { readApiError, setWorkspaceToken } from "@/lib/workspace";
import { supabaseBrowserClient } from "@/lib/supabase";
import { useTheme } from "@/lib/theme";
import { Moon, Sun } from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "";

type Invitation = {
  email: string;
  role: "TECHNICIAN";
  shop_name: string;
  expires_at: string | number;
};

export default function JoinWorkspacePage() {
  const router = useRouter();
  const [invitationToken, setInvitationToken] = useState("");
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"register" | "login">("register");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    Promise.resolve().then(async () => {
      if (!API_URL) throw new Error("Technician invitations require the hosted FitSpecs service.");
      const token = new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "";
      if (!token) throw new Error("Invitation link is missing its one-time token.");
      const response = await fetch(`${API_URL}/api/workspace/invitations/lookup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
        cache: "no-store",
      });
      if (!response.ok) throw new Error(await readApiError(response, "Invitation is invalid or expired."));
      const result = await response.json() as Invitation;
      if (active) {
        setInvitationToken(token);
        setInvitation(result);
        setEmail(result.email);
      }
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "Could not verify invitation.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (!API_URL) throw new Error("Accepting invitations requires the hosted FitSpecs service.");
      if (supabaseBrowserClient) {
        const result = mode === "register"
          ? await supabaseBrowserClient.auth.signUp({
              email,
              password,
              options: { data: { display_name: displayName } },
            })
          : await supabaseBrowserClient.auth.signInWithPassword({ email, password });
        if (result.error) throw new Error(result.error.message);
        const accessToken = result.data.session?.access_token;
        if (!accessToken) {
          setMessage("Check the invited email to confirm the Supabase account, then sign in here to accept the invitation.");
          return;
        }
        const response = await fetch(`${API_URL}/api/workspace/invitations/accept`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ token: invitationToken, display_name: displayName }),
        });
        if (!response.ok) throw new Error(await readApiError(response, "Could not accept this invitation."));
        setWorkspaceToken(accessToken);
      } else {
        const response = await fetch(`${API_URL}/api/workspace/invitations/accept`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            token: invitationToken,
            display_name: displayName,
            password,
          }),
        });
        if (!response.ok) throw new Error(await readApiError(response, "Could not accept this invitation."));
        const result = await response.json() as { access_token: string };
        setWorkspaceToken(result.access_token);
      }
      router.push("/workspace");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not accept this invitation.");
    } finally {
      setBusy(false);
    }
  };

  const { theme, toggleTheme } = useTheme();

  return (
    <main className="grid min-h-screen place-items-center bg-[#f7f9fc] px-5 text-[#0b1f3a] dark:bg-[#0b1f3a] dark:text-[#f0f4fa]">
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
      <section className="w-full max-w-lg rounded-2xl border border-[#e3e8ef] bg-white p-6 shadow-[0_20px_60px_rgba(20,45,80,0.08)] sm:p-8 dark:border-[#1e3a5c] dark:bg-[#112440] dark:shadow-[0_20px_60px_rgba(0,0,0,0.30)]">
        <Link href="/workspace" className="text-sm font-bold text-[#66758b] dark:text-[#a8b4c7]">← Workspace sign in</Link>
        <p className="mt-7 text-xs font-bold uppercase tracking-[0.14em] text-[#1769d2] dark:text-[#5aa0f7]">Technician invitation</p>
        {loading ? (
          <p role="status" className="mt-4 text-sm text-[#728096] dark:text-[#8d9ab5]">Verifying invitation…</p>
        ) : invitation ? (
          <>
            <h1 className="mt-2 text-3xl font-bold tracking-[-0.04em] text-[#0b1f3a] dark:text-[#f0f4fa]">Join {invitation.shop_name}</h1>
            <p className="mt-2 text-sm leading-6 text-[#728096] dark:text-[#a8b4c7]">This single-use invitation is for <strong>{invitation.email}</strong>. It expires {new Date(typeof invitation.expires_at === "number" ? invitation.expires_at * 1000 : invitation.expires_at).toLocaleString()}.</p>
            {supabaseBrowserClient && (
              <div className="mt-5 grid grid-cols-2 rounded-lg bg-[#f4f7fb] p-1 text-sm font-bold dark:bg-[#0f2038]">
                <button type="button" onClick={() => { setMode("register"); setError(""); setMessage(""); }} className={`h-9 rounded-md ${mode === "register" ? "bg-white shadow-sm text-[#0b1f3a]" : "text-[#728096] dark:text-[#8d9ab5]"}`}>Create account</button>
                <button type="button" onClick={() => { setMode("login"); setError(""); setMessage(""); }} className={`h-9 rounded-md ${mode === "login" ? "bg-white shadow-sm text-[#0b1f3a]" : "text-[#728096] dark:text-[#8d9ab5]"}`}>Sign in</button>
              </div>
            )}
            <form onSubmit={submit} className="mt-5 space-y-4">
              <label className="block text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">Invited email
                <input type="email" required readOnly value={email} className="mt-1.5 h-11 w-full rounded-lg border border-[#dfe6ef] bg-[#f7f9fc] px-3 text-sm font-normal text-[#66758b] dark:border-[#1a3254] dark:bg-[#0b1f3a] dark:text-[#8d9ab5]" />
              </label>
              <label className="block text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">Your name
                <input required maxLength={100} value={displayName} onChange={(event) => setDisplayName(event.target.value)} className="mt-1.5 h-11 w-full rounded-lg border border-[#dfe6ef] px-3 text-sm font-normal text-[#0b1f3a] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
              </label>
              <label className="block text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">Password {mode === "register" && <span className="font-normal">(at least 12 characters)</span>}
                <input type="password" autoComplete={mode === "register" ? "new-password" : "current-password"} minLength={mode === "register" || !supabaseBrowserClient ? 12 : 1} maxLength={128} required value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1.5 h-11 w-full rounded-lg border border-[#dfe6ef] px-3 text-sm font-normal text-[#0b1f3a] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
              </label>
              {error && <p role="alert" className="text-sm text-[#b44b4b]">{error}</p>}
              {message && <p role="status" className="text-sm text-[#66758b] dark:text-[#a8b4c7]">{message}</p>}
              <button disabled={busy} className="h-11 w-full rounded-lg bg-[#1769d2] text-sm font-bold text-white disabled:opacity-50">
                {busy ? "Joining…" : mode === "login" ? "Sign in and join shop" : "Create account and join"}
              </button>
            </form>
            <p className="mt-4 text-xs leading-5 text-[#8792a4] dark:text-[#728096]">Only the invited email can accept this link. The token is single-use and expires after seven days.</p>
          </>
        ) : (
          <>
            <h1 className="mt-2 text-3xl font-bold tracking-[-0.04em] text-[#0b1f3a] dark:text-[#f0f4fa]">Invitation unavailable</h1>
            <p role="alert" className="mt-3 text-sm leading-6 text-[#b44b4b]">{error || "This invitation link is invalid, expired or has already been used."}</p>
            <p className="mt-3 text-sm text-[#728096] dark:text-[#a8b4c7]">Ask the repair-shop owner to issue a fresh invitation.</p>
          </>
        )}
      </section>
    </main>
  );
}
