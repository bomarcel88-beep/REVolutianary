"use strict";

(() => {
    const api = window.HackstageAPI;
    const restricted = document.body.hasAttribute("data-protected-page");
    const login = () => location.replace(api.url("auth/login.html"));

    const panel = document.createElement("dialog");
    panel.className = "live-panel";
    panel.setAttribute("aria-label", "Festival notifications");
    document.body.append(panel);

    let errorTimer;

    window.festivalError = error => {
        let notice = document.querySelector(".live-error");

        if (!notice) {
            notice = document.createElement("div");
            notice.setAttribute("role", "alert");
            notice.className = "live-error";
            document.body.append(notice);
        }

        notice.textContent = error.message || String(error);
        clearTimeout(errorTimer);
        errorTimer = setTimeout(() => notice.remove(), 6500);
    };

    let socket, retry, heartbeat;
    let stopped = false;
    let attempts = 0;
    let generation = 0;
    let expiry, visibleId = null;
    let inbox = false;
    let fingerprint = "";
    let notificationTimer;

    // Shared WebSocket interface for application modules.
    window.HackstageLiveSocket = Object.freeze({
        isConnected: () => socket?.readyState === WebSocket.OPEN,

        send(message) {
            if (socket?.readyState !== WebSocket.OPEN) return false;

            socket.send(JSON.stringify(message));
            return true;
        }
    });

    function scheduleNotifications() {
        clearTimeout(notificationTimer);
        notificationTimer = setTimeout(refreshNotifications, 75);
    }

    const dismissed = new Set();

    function stop() {
        stopped = true;
        generation++;

        clearTimeout(retry);
        clearTimeout(notificationTimer);
        clearTimeout(expiry);
        clearInterval(heartbeat);

        window.dispatchEvent(new CustomEvent("festival:socket-status", {
            detail: { connected: false }
        }));

        socket?.close();
        panel.close();
    }

    window.addEventListener("pagehide", stop);
    window.addEventListener("festival:logout", stop);

    function add(tag, value) {
        const node = document.createElement(tag);
        node.textContent = value;
        panel.append(node);
        return node;
    }

    function closeButton() {
        add("button", "Close").onclick = () => panel.close();

        if (!panel.open) panel.showModal();
    }

    function render(item) {
        const data = item.payload || {};
        const photo = api.asset(data.artist_avatar_url);

        const date = value => new Date(value).toLocaleString(undefined, {
            timeZone: data.festival_timezone,
            timeZoneName: "short"
        });

        add("small", [
            item.type,
            item.priority,
            item.target?.scope
        ].filter(Boolean).join(" · "));

        if (photo) add("img", "").src = photo;

        add("h2", item.title);
        add("p", item.message);

        if (data.start_time) {
            add("p", [
                data.artist_name,
                data.stage_name,
                date(data.start_time)
            ].join(" · "));
        }

        add("small",
            date(item.publish_at) +
            (item.expires_at ? " – " + date(item.expires_at) : "")
        );
    }

    async function refreshNotifications() {
        if (stopped) return;

        const current = ++generation;

        try {
            const rows = await api.getAll("/api/v1/notifications/me/unread");

            const smart = rows.some(row => row.payload?.performance_id);

            const [upcoming, main] = smart
                ? await Promise.all([
                    api.getAll("/api/v1/performances/upcoming"),
                    api.get("/api/v1/main-stage")
                ]).catch(() => [[], null])
                : [[], null];

            if (current !== generation || stopped) return;

            const priority = {
                URGENT: 4,
                HIGH: 3,
                NORMAL: 2,
                LOW: 1
            };

            const eligible = rows.filter(row => {
                if (
                    dismissed.has(row.id) ||
                    Date.parse(row.expires_at) <= Date.now()
                ) return false;

                const p = row.payload;

                if (!p?.performance_id) {
                    return row.status === "PUBLISHED";
                }

                const event = row.kind === "main_stage.artist_changed"
                    ? main?.current
                    : upcoming.find(event =>
                        event.id === p.performance_id
                    );

                return event?.id === p.performance_id &&
                    Date.parse(event.start_time) === Date.parse(p.start_time) &&
                    event.artist_name === p.artist_name &&
                    event.stage_name === p.stage_name;
            }).sort((a, b) =>
                priority[b.priority] - priority[a.priority]
            );

            const item =
                eligible.find(row => row.id === visibleId) ||
                eligible[0];

            const nextFingerprint = JSON.stringify(item);

            if (
                panel.open &&
                visibleId &&
                nextFingerprint === fingerprint
            ) return;

            fingerprint = nextFingerprint;

            clearTimeout(expiry);

            if (!item) {
                if (visibleId) {
                    visibleId = null;
                    panel.close();
                }
                return;
            }

            inbox = false;
            visibleId = item.id;

            panel.replaceChildren();
            render(item);
            closeButton();

            if (item.expires_at) {
                const delay = Date.parse(item.expires_at) - Date.now();

                expiry = setTimeout(() => {
                    if (visibleId !== item.id) return;

                    if (Date.parse(item.expires_at) <= Date.now()) {
                        visibleId = null;
                        panel.close();
                    } else {
                        fingerprint = "";
                    }

                    refreshNotifications();
                }, Math.min(2147483647, Math.max(50, delay)));
            }
        } catch (error) {
            if (current === generation && !stopped) {
                festivalError(error);
            }
        }
    }

    panel.addEventListener("close", async () => {
        if (panel.open || stopped) return;

        inbox = false;

        const id = visibleId;

        if (!id) return;

        generation++;
        clearTimeout(expiry);

        visibleId = null;
        dismissed.add(id);

        try {
            await api.patch("/api/v1/notifications/" + id + "/read");
        } catch (error) {
            dismissed.delete(id);

            if (error.status !== 404) festivalError(error);

            return;
        }

        refreshNotifications();
    });

    window.showNotifications = async () => {
        if (panel.open) return;

        inbox = true;
        panel.replaceChildren();

        add("p", "Loading notifications…");
        closeButton();

        try {
            const [feed, prefs] = await Promise.all([
                api.get("/api/v1/notifications/me"),
                api.get("/api/v1/notifications/preferences")
            ]);

            if (!inbox) return;

            panel.replaceChildren();
            add("h2", "Notifications");

            for (const [key, label] of Object.entries({
                announcements: "Announcements",
                artist_performance: "Favorite artists",
                main_stage: "Main Stage"
            })) {
                const input = document.createElement("input");

                input.type = "checkbox";
                input.checked = prefs[key];

                add("label", " " + label).prepend(input);

                input.onchange = async () => {
                    input.disabled = true;

                    try {
                        await api.patch(
                            "/api/v1/notifications/preferences",
                            { [key]: input.checked }
                        );
                    } catch (error) {
                        input.checked = !input.checked;
                        festivalError(error);
                    } finally {
                        input.disabled = false;
                    }
                };
            }

            const minutes = document.createElement("input");

            minutes.type = "number";
            minutes.min = "5";
            minutes.max = "120";
            minutes.value = prefs.artist_reminder_minutes;

            add("label", "Remind me before a set (minutes) ")
                .append(minutes);

            minutes.onchange = async () => {
                if (!minutes.value || !minutes.reportValidity()) {
                    minutes.value = prefs.artist_reminder_minutes;
                    return;
                }

                minutes.disabled = true;

                try {
                    const result = await api.patch(
                        "/api/v1/notifications/preferences",
                        { artist_reminder_minutes: minutes.valueAsNumber }
                    );

                    prefs.artist_reminder_minutes =
                        result.artist_reminder_minutes;
                } catch (error) {
                    minutes.value = prefs.artist_reminder_minutes;
                    festivalError(error);
                } finally {
                    minutes.disabled = false;
                }
            };

            if (!feed.items.length) {
                add("p", "No active notifications.");
            }

            feed.items.forEach(render);
            closeButton();

        } catch (error) {
            panel.close();
            festivalError(error);
        }
    };

    function sync() {
        window.dispatchEvent(new Event("festival:sync"));
        scheduleNotifications();
    }

    function reconnect() {
        if (stopped) return;

        clearInterval(heartbeat);
        clearTimeout(retry);

        retry = setTimeout(connect, Math.min(30000, 1000 * (2 ** attempts++)));
    }

    async function connect() {
        if (stopped) return;

        try {
            const { ticket } = await api.post("/api/v1/friends/ws-ticket");
            if (stopped) return;

            const url = api.socketUrl("/api/v1/friends/ws");
            url.searchParams.set("ticket", ticket);
            socket = new WebSocket(url);
            let waiting = false;

            socket.onopen = () => {
                attempts = 0;
                window.dispatchEvent(new CustomEvent("festival:socket-status", {
                    detail: { connected: true }
                }));
                heartbeat = setInterval(() => {
                    if (waiting) {
                        socket.close();
                        return;
                    }
                    if (socket.readyState === WebSocket.OPEN) {
                        socket.send(JSON.stringify({ type: "ping" }));
                        waiting = true;
                    }
                }, 25000);
            };

            socket.onmessage = event => {
                let detail;
                try { detail = JSON.parse(event.data); } catch { return; }
                if (detail?.type === "pong") {
                    waiting = false;
                    return;
                }
                if (typeof detail?.type !== "string") return;
                window.dispatchEvent(new CustomEvent("festival:live", { detail }));
                if (/^(announcement\.|notification\.|artist\.performance_approaching|main_stage\.artist_changed|lineup\.)/.test(detail.type)) {
                    scheduleNotifications();
                }
            };
            socket.onclose = () => {
                clearInterval(heartbeat);
                window.dispatchEvent(new CustomEvent("festival:socket-status", {
                    detail: { connected: false }
                }));
                reconnect();
            };
            socket.onerror = () => socket.close();
        } catch {
            reconnect();
        }
    }

    document.addEventListener("click", async event => {
        if (event.target.closest("[data-notifications]")) window.showNotifications();
        const logoutButton = event.target.closest("[data-logout]");
        if (!logoutButton || logoutButton.disabled) return;
        logoutButton.disabled = true;
        try { await AuthManager.logout(); }
        catch { alert("Signed out locally. The server could not confirm logout."); }
        finally { location.replace(api.url("auth/login.html")); }
    });

    window.festivalReady = (async () => {
        if (!AuthManager.hasSession()) {
            if (restricted) login();
            return null;
        }

        try {
            const user = await AuthManager.ensureSession("USER");
            document.body.hidden = false;
            connect();
            scheduleNotifications();
            window.addEventListener("online", sync);
            return user;
        } catch (error) {
            if (error.user) AuthManager.redirectForRole(error.user.role);
            else if (restricted && error.status !== 401) {
                document.body.replaceChildren();
                document.body.hidden = false;
                const retryButton = document.createElement("button");
                retryButton.className = "festival-action";
                retryButton.textContent = "Retry";
                retryButton.onclick = () => location.reload();
                document.body.append(error.message + " ", retryButton);
            } else if (error.status !== 401) festivalError(error);
            return null;
        }
    })();
})();
