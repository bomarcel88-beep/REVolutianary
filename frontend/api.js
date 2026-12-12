"use strict";

(() => {
    const root = new URL(".", document.currentScript.src);
    const {hostname, protocol, port, origin} = window.location;
   
    const separateServer = port === "5500" || ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
    if (window.location.hostname.endsWith(".up.railway.app")) {
        window.HACKSTAGE_API_BASE_URL =
            "https://revolutianary.up.railway.app";
    }
    const API_BASE = new URL(window.HACKSTAGE_API_BASE_URL ||
        (separateServer ? protocol + "//" + hostname + ":8000" : origin)).origin;
    function socketUrl(path) {
        const endpoint = new URL(path, API_BASE);
        endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:";
        return endpoint;
    }
    const API_PREFIX = "/api/v1";
    const config = { REQUEST_TIMEOUT_MS: 15000 };
    const pending = new Map();
    const url = path => new URL(path, root).href;
    const home = role => url(role === "ADMIN" ? "admin/index.html" : "index.html");
    function expire() {
        clearSession();
        window.dispatchEvent(new Event("festival:logout"));
        location.replace(url("auth/login.html?expired=1"));
    }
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
        if (!response.ok) {
            const baseMessage = body?.error?.message || body?.detail || "The request could not be completed.";
            const validationDetails = Array.isArray(body?.error?.details)
                ? body.error.details
                    .map(detail => [detail.field, detail.message].filter(Boolean).join(": "))
                    .filter(Boolean)
                    .join("; ")
                : "";
            const message = validationDetails
                ? `${baseMessage}: ${validationDetails}`
                : baseMessage;
            throw Object.assign(new Error(message), { status: response.status });
        }
        return body;
    }
    async function raw(path, options = {}) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), config.REQUEST_TIMEOUT_MS || 15000);
        try {
            const response = await fetch(`${API_BASE}${path}`, {
                ...options,
                signal: options.signal || controller.signal,
                cache: "no-store",
                headers: { Accept: "application/json", ...(options.body && !(options.body instanceof FormData)
                    ? { "Content-Type": "application/json" } : {}), ...options.headers }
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
        if (!saved?.refreshToken || !["USER","ADMIN"].includes(saved.portal)) {
            expire();
            throw Object.assign(new Error("Please sign in again."), {status:401});
        }
        refreshFlight = (async () => {
            const data = await raw(authPath(saved.portal, "refresh"), { method: "POST", body: JSON.stringify({ refresh_token: saved.refreshToken }) });
            accessToken = data.access_token;
            saveSession(data.refresh_token, saved.portal);
            return data;
        })();
        try { return await refreshFlight; }
        catch (error) { if ([401,403].includes(error.status)) expire(); throw error; }
        finally { refreshFlight = null; }
    }
    async function request(path, options = {}, retry = true) {
        if (!options.noAuth && !accessToken) await refresh();
        const token = accessToken;
        const headers = { ...(options.headers || {}) };
        if (accessToken && !options.noAuth) headers.Authorization = `Bearer ${accessToken}`;
        try {
            const result = await raw(path, { ...options, headers });
            return result?.success === true && Object.hasOwn(result, "data") ? result.data : result;
        } catch (error) {
            if (error.status === 401 && !options.noAuth) {
                if (!retry) expire();
                else {
                    if (token === accessToken) await refresh();
                    return request(path, options, false);
                }
            }
            throw error;
        }
    }

    async function getAll(path, query = {}, pageSize = 100) {
        const rows = [];
        for (let page = 1; ; page++) {
            const result = await HackstageAPI.get(path, { ...query, page, limit: pageSize });
            if (Array.isArray(result)) return result;
            if (!Array.isArray(result?.items) || !Number.isInteger(result.total_pages)) throw new Error("Unexpected list response");
            rows.push(...result.items);
            if (page >= result.total_pages || !result.items.length) return rows;
        }
    }

    // Only the edited record can be written. Replaying a whole list can overwrite another admin's changes.

    async function syncCollection({ current = [], next = [], createPath, updatePath, deletePath, toPayload, fromResponse }) {
        const previous = new Map(current.map(item => [String(item.id), item]));
        const keep = new Set();
        const saved = [];
        for (const item of next) {
            const existing = previous.get(String(item.id));
            if (existing) keep.add(String(existing.id));
            if (existing && JSON.stringify(existing) === JSON.stringify(item)) {
                saved.push(existing);
                continue;
            }
            if (!existing && !createPath) throw new Error("This record no longer exists.");
            const payload = toPayload(item, existing);
            const response = existing
                ? await window.HackstageAPI.patch(typeof updatePath === "function" ? updatePath(existing) : `${updatePath}/${existing.id}`, payload)
                : await window.HackstageAPI.post(createPath, payload);
            const value = fromResponse ? fromResponse(response, item) : { ...item, ...(response || {}) };
            if (value?.id) keep.add(String(value.id));
            saved.push(value);
        }
        for (const item of current) {
            if (keep.has(String(item.id))) continue;
            await window.HackstageAPI.delete(typeof deletePath === "function" ? deletePath(item) : `${deletePath}/${item.id}`);
        }
        return saved;
    }

    function once(key, action) {
        if (!pending.has(key)) {
            const job = Promise.resolve().then(action).finally(() => pending.delete(key));
            pending.set(key, job);
        }
        return pending.get(key);
    }
    function write(path, method, payload) {
        return once(method + path + JSON.stringify(payload), () =>
            request(path, { method, body: JSON.stringify(payload) }));
    }
    function asset(value) {
        if (!value) return "";
        if (/^\/api\/v1\/participants\/[a-f0-9-]+\/avatar\/[\w.-]+$/i.test(value)) return API_BASE + value;
        if (/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i.test(value)) return value;
        try {
            const u = new URL(value);
            if (!u.username && !u.password && (u.protocol === "https:" ||
                (u.protocol === "http:" && u.origin === API_BASE))) return u.href;
        } catch { /* broken image URL */ }
        return "";
    }

    async function locations(admin = false) {
        const api = window.HackstageAPI;
        const [rows, restaurants, stages] = await Promise.all([
            api.getAll("/api/v1/locations"), api.getAll("/api/v1/restaurants"),
            admin ? api.getAll("/api/v1/admin/stages") : []
        ]);
        const food = new Map(restaurants.map(row => [row.location_id, row]));
        const main = new Set(stages.filter(row => row.is_main_stage).map(row => row.id));
        return rows.filter(row => row.category !== "BAR").map(row => ({
            id:row.id, name:row.name, description:row.description || "",
            category:row.category === "OTHER" ? "entertainment" : row.category.toLowerCase(),
            lat:Number(row.latitude), lng:Number(row.longitude), status:row.is_active ? "active" : "inactive",
            restaurant_id:food.get(row.id)?.id, menu_enabled:food.get(row.id)?.menu_enabled || false,
            is_main_stage:main.has(row.id)
        }));
    }

    async function lineup() {
        const api = window.HackstageAPI;
        const festival = await api.get("/api/v1/festivals/active");
        const query = {festival_id:festival.id};
        const [artists, allStages, rows, current, upcoming, main] = await Promise.all([
            api.getAll("/api/v1/artists"), api.getAll("/api/v1/stages"),
            api.getAll("/api/v1/schedule", query), api.getAll("/api/v1/performances/current", query),
            api.getAll("/api/v1/performances/upcoming", query), api.get("/api/v1/main-stage", query)
        ]);
        const stages = allStages.filter(s => s.festival_id === festival.id);
        const byStage = new Map(stages.map(s => [s.id,s]));
        const byArtist = new Map(artists.map(a => [a.id, {...a, photo:asset(a.photo || a.image_url)}]));
        const live = new Set(current.map(p => p.id));
        const next = new Set(upcoming.map(p => p.id));
        const performances = rows.map(row => ({
            ...row, artistId: row.artist_id, artist:byArtist.get(row.artist_id),
            stageId:row.stage_id, stage:byStage.get(row.stage_id),
            startAt:Date.parse(row.start_time), endAt:Date.parse(row.end_time),
            liveStatus:live.has(row.id) ? "live" : next.has(row.id) ? "upcoming" : "finished"
        })).filter(row => row.artist && row.stage);
        return {artists, stages, performances, main, festival, clockOffset:Date.parse(main.now_utc) - Date.now()};
    }

    window.HackstageAPI = Object.freeze({
        lineup, locations,
        once, asset, url, socketUrl,
        baseUrl: API_BASE,
        apiPrefix: API_PREFIX,
        request,
        getAll,
        syncCollection,
        get: (path, query) => {
            const params = query ? new URLSearchParams(Object.entries(query).filter(([, value]) => value !== undefined && value !== null).map(([key, value]) => [key, String(value)])) : null;
            return request(path + (params?.size ? `?${params}` : ""));
        },
        post: (path, payload) => write(path, "POST", payload),
        patch: (path, payload) => write(path, "PATCH", payload),
        put: (path, payload) => write(path, "PUT", payload),
        delete: path => write(path, "DELETE")
    });
    async function startSession(path, fields) {
        const data = await request(path, { method: "POST", body: JSON.stringify(fields), noAuth: true });
        if (!data?.access_token || !data?.refresh_token || !["ADMIN", "USER"].includes(data.user?.role))
            throw new Error("The server returned an invalid login response.");
        accessToken = data.access_token;
        saveSession(data.refresh_token, data.user.role);
        return data.user;
    }
    window.AuthManager = Object.freeze({
        login: (email, password) => startSession("/api/v1/auth/login", {email, password}),
        register: (email, username, password) => startSession("/api/v1/auth/register", {email, username, password}),
        async ensureSession(requiredRole) {
            if (!session()) throw new Error("Please log in to continue.");
            if (!accessToken) await refresh();
            const saved = session();
            const user = await request(authPath(saved.portal, "me"), {}, false);
            if (user.role !== saved.portal) throw new Error("The account role changed. Please sign in again.");
            if (requiredRole && user.role !== requiredRole) throw Object.assign(new Error("This account cannot access this page."), { user });
            return user;
        },
        async logout() {
            window.dispatchEvent(new Event("festival:logout"));
            if (refreshFlight) await refreshFlight.catch(() => {});
            const saved = session();
            if (saved?.refreshToken && saved?.portal) {
                try { await raw(authPath(saved.portal, "logout"), { method: "POST", body: JSON.stringify({ refresh_token: saved.refreshToken }) }); }
                finally { clearSession(); }
            } else clearSession();
        },
        redirectForRole: role => location.replace(home(role)),
        hasSession: () => Boolean(session()?.refreshToken),
        clearSession
    });
    window.addEventListener("pageshow", e => {
        if (e.persisted) location.reload();
    });
})();
