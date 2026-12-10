const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "";
const TOKEN_KEY = "fitspecs-workspace-access-token";

export type WorkspaceHistoryPayload = {
  event_type: "COMPATIBILITY_REPORT" | "PHOTO_IDENTIFICATION" | "COMPONENT_COMPARISON";
  model_variant_id?: number;
  component_category?: string | null;
  search_query?: string | null;
  part_numbers?: string[];
  manufacturer?: string | null;
  revision?: string | null;
  component_ids?: number[];
  result_count?: number | null;
  ocr_status?: "available" | "no_text" | "unavailable" | "failed" | null;
};

export function getWorkspaceToken(): string {
  if (typeof window === "undefined") return "";
  return window.sessionStorage.getItem(TOKEN_KEY) ?? "";
}

export function setWorkspaceToken(token: string): void {
  window.sessionStorage.setItem(TOKEN_KEY, token);
}

export function clearWorkspaceToken(): void {
  window.sessionStorage.removeItem(TOKEN_KEY);
}

export async function workspaceFetch(path: string, init: RequestInit = {}): Promise<Response> {
  if (!API_URL) throw new Error("Live workspace features require the hosted FitSpecs service.");
  const token = getWorkspaceToken();
  if (!token) throw new Error("Sign in to your repair-shop workspace first.");
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  return fetch(`${API_URL}${path}`, { ...init, headers });
}

export async function saveResearchHistory(payload: WorkspaceHistoryPayload): Promise<void> {
  const response = await workspaceFetch("/api/workspace/history", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const result = await response.json();
    throw new Error(result.detail ?? "Could not save this research history.");
  }
}

export async function readApiError(response: Response, fallback: string): Promise<string> {
  try {
    const result = await response.json() as { detail?: string };
    return result.detail ?? fallback;
  } catch {
    return fallback;
  }
}
