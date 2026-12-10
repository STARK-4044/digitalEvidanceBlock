const BASE = "/api";

export const session = {
  get token() { return localStorage.getItem("ec_token"); },
  get user() { try { return JSON.parse(localStorage.getItem("ec_user")); } catch { return null; } },
  set(token, user) { localStorage.setItem("ec_token", token); localStorage.setItem("ec_user", JSON.stringify(user)); },
  clear() { localStorage.removeItem("ec_token"); localStorage.removeItem("ec_user"); },
};

async function request(path, { method = "GET", body, form } = {}) {
  const headers = {};
  if (session.token) headers.Authorization = `Bearer ${session.token}`;
  if (body) headers["Content-Type"] = "application/json";
  const res = await fetch(BASE + path, { method, headers, body: form || (body ? JSON.stringify(body) : undefined) });
  if (res.status === 401 && path !== "/auth/login") { session.clear(); window.location.href = "/login"; }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { data, status: res.status });
  return data;
}

export const api = {
  login: (username, password) => request("/auth/login", { method: "POST", body: { username, password } }),
  status: () => request("/status"),
  stats: () => request("/stats"),
  list: (q = "") => request(`/evidence?q=${encodeURIComponent(q)}`),
  get: (id) => request(`/evidence/${encodeURIComponent(id)}`),
  upload: (form) => request("/evidence", { method: "POST", form }),
  verify: (form) => request("/verify", { method: "POST", form }),
  verifyStored: (id) => request(`/evidence/${encodeURIComponent(id)}/verify-stored`, { method: "POST" }),
  addCustody: (id, action, details) => request(`/evidence/${encodeURIComponent(id)}/custody`, { method: "POST", body: { action, details } }),
  audit: () => request("/audit"),
  async download(id, filename) {
    const res = await fetch(`${BASE}/evidence/${encodeURIComponent(id)}/download`, { headers: { Authorization: `Bearer ${session.token}` } });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Download failed");
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement("a"), { href: url, download: filename || id });
    a.click();
    URL.revokeObjectURL(url);
  },
};

/** SHA-256 in the browser (Web Crypto) — lets the user see the fingerprint before anything is sent. */
export async function sha256File(file) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return "0x" + [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const fmtBytes = (n) => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`;
export const fmtDate = (s) => s ? new Date(s).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—";
