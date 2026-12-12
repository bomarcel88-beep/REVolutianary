"use strict";

(() => {
    const API_BASE = (window.HACKSTAGE_API_BASE_URL || "http://localhost:8000").replace(/\/$/, "");
    const SESSION_KEY = "hackstage_refresh_session_v1";
    let accessToken = null;
    let refreshFlight = null;
    const session = () => { try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null"); } catch { return null; } };
    const saveSession = (refreshToken, portal) => sessionStorage.setItem(SESSION_KEY, JSON.stringify({ refreshToken, portal }));
    const clearSession = () => { accessToken = null; sessionStorage.removeItem(SESSION_KEY); };
    const authPath = (portal, action) => portal === "ADMIN" ? `/api/v1/admin/auth/${action}` : `/api/v1/auth/${action}`;

    async function decode(response) {
        if (response.status === 204) return null;
        const type = response.headers.get("content-type") || "";
        const body = type.includes("application/json") ? await response.json() : null;
        if (!response.ok) throw Object.assign(new Error(body?.error?.message || body?.detail || "The request could not be completed."), { status: response.status });
        return body;
    }
    async function raw(path, options = {}) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15000);
        try {
            const response = await fetch(`${API_BASE}${path}`, {
                ...options,
                signal: options.signal || controller.signal,
                headers: { Accept: "application/json", ...(options.body ? { "Content-Type": "application/json" } : {}), ...options.headers }
            });
            return await decode(response);
        } catch (error) {
            if (error.name === "AbortError") throw new Error("The server request timed out.");
            if (error instanceof TypeError) throw new Error("Could not connect to the server.");
            throw error;
        } finally { clearTimeout(timeout); }
    }
    async function refresh() {
        if (refreshFlight) return refreshFlight;
        const saved = session();
        if (!saved?.refreshToken || !saved?.portal) throw new Error("Your session has expired.");
        refreshFlight = (async () => {
            const data = await raw(authPath(saved.portal, "refresh"), { method: "POST", body: JSON.stringify({ refresh_token: saved.refreshToken }) });
            accessToken = data.access_token;
            saveSession(data.refresh_token, saved.portal);
            return data;
        })();
        try { return await refreshFlight; }
        catch (error) { if (error.status === 401) clearSession(); throw error; }
        finally { refreshFlight = null; }
    }
    async function request(path, options = {}, retry = true) {
        if (!accessToken && session() && !options.noAuth) await refresh();
        const headers = { ...(options.headers || {}) };
        if (accessToken && !options.noAuth) headers.Authorization = `Bearer ${accessToken}`;
        try {
            const result = await raw(path, { ...options, headers });
            return result?.success === true && Object.hasOwn(result, "data") ? result.data : result;
        } catch (error) {
            if (error.status === 401 && retry && !options.noRefresh) { await refresh(); return request(path, options, false); }
            throw error;
        }
    }

    window.HackstageAPI = Object.freeze({
        baseUrl: API_BASE, request,
        get: (path, query) => {
            const params = query ? new URLSearchParams(Object.entries(query).filter(([, value]) => value !== undefined && value !== null).map(([key, value]) => [key, String(value)])) : null;
            return request(path + (params?.size ? `?${params}` : ""));
        },
        post: (path, payload) => request(path, { method: "POST", body: JSON.stringify(payload) }),
        patch: (path, payload) => request(path, { method: "PATCH", body: JSON.stringify(payload) }),
        delete: path => request(path, { method: "DELETE" })
    });
    window.AuthManager = Object.freeze({
        async login(email, password) {
            const data = await request("/api/v1/auth/login", { method: "POST", body: JSON.stringify({ email, password }), noAuth: true, noRefresh: true });
            if (!data?.access_token || !data?.refresh_token || !["ADMIN", "USER"].includes(data.user?.role)) throw new Error("The server returned an invalid login response.");
            accessToken = data.access_token;
            saveSession(data.refresh_token, data.user.role);
            return data.user;
        },
        async ensureSession(requiredRole) {
            if (!session()) throw new Error("Please log in to continue.");
            await refresh();
            const saved = session();
            const user = await request(authPath(saved.portal, "me"), {}, false);
            if (user.role !== saved.portal) throw new Error("The account role changed. Please sign in again.");
            if (requiredRole && user.role !== requiredRole) throw Object.assign(new Error("This account cannot access this page."), { user });
            return user;
        },
        async logout() {
            const saved = session();
            if (saved?.refreshToken && saved?.portal) {
                try { await raw(authPath(saved.portal, "logout"), { method: "POST", body: JSON.stringify({ refresh_token: saved.refreshToken }) }); }
                finally { clearSession(); }
            } else clearSession();
        },
        redirectForRole: role => window.location.assign(role === "ADMIN" ? "/admin/index.html" : "/app/dashboard.html"),
        clearSession
    });

    const loginForm = document.getElementById("login-form");
    const formMessage = document.getElementById("form-message");
    if (loginForm) loginForm.addEventListener("submit", async event => {
        event.preventDefault();
        if (!loginForm.reportValidity() || loginForm.getAttribute("aria-busy") === "true") return;
        formMessage.hidden = true;
        const button = loginForm.querySelector(".submit-button");
        const label = button.querySelector(".button-label");
        button.disabled = true; label.textContent = "Logging in…"; loginForm.setAttribute("aria-busy", "true");
        try {
            const values = new FormData(loginForm);
            const user = await window.AuthManager.login(String(values.get("email")).trim(), String(values.get("password")));
            window.AuthManager.redirectForRole(user.role);
        } catch (error) { formMessage.textContent = error.message || "Could not connect to the server."; formMessage.hidden = false; }
        finally { button.disabled = false; label.textContent = "Log in"; loginForm.removeAttribute("aria-busy"); }
    });
    document.querySelectorAll(".password-toggle").forEach(button => button.addEventListener("click", () => {
        const input = document.getElementById(button.dataset.passwordTarget);
        if (input) input.type = input.type === "password" ? "text" : "password";
    }));
    if (window.lucide) lucide.createIcons();
})();
