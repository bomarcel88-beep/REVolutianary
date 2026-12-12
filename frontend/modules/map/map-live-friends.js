"use strict";

(() => {
    const api = window.HackstageAPI;

    const markers = new Map();
    const people = new Map();
    const markerAnimations = new Map();

    let map = null;
    let watchId = null;
    let sharing = false;
    let visible = true;
    let connected = false;

    let panel, list, status, shareButton;

    const escape = s => String(s ?? "").replace(/[&<>"']/g, c => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    }[c]));

    const initials = s =>
        String(s || "?")
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map(x => x[0] || "")
            .join("")
            .toUpperCase();

    const age = t => {
        const sec = Math.max(
            0,
            Math.floor((Date.now() - Date.parse(t)) / 1000)
        );

        return sec < 60
            ? `${sec}s ago`
            : `${Math.floor(sec / 60)}m ago`;
    };

    function ui() {
        if (document.getElementById("live-friends-dialog")) return;

        const d = document.createElement("dialog");

        d.id = "live-friends-dialog";
        d.className = "live-friends-dialog";

        d.innerHTML = `
            <header>
                <div>
                    <h2>Live Friends</h2>
                    <p id="live-friends-status">Connecting...</p>
                </div>
                <button type="button" id="live-friends-close"
                    aria-label="Close">×</button>
            </header>

            <button type="button" id="live-friends-share">
                Enable Live Location
            </button>

            <div id="live-friends-list" aria-live="polite"></div>
        `;

        document.body.append(d);

        panel = d;
        list = d.querySelector("#live-friends-list");
        status = d.querySelector("#live-friends-status");
        shareButton = d.querySelector("#live-friends-share");

        d.querySelector("#live-friends-close").onclick =
            () => d.close();

        shareButton.onclick = () =>
            sharing ? stopShare() : startShare();

        const css = document.createElement("style");

        css.textContent = `
            .live-friends-dialog {
                width: min(360px, calc(100vw - 32px));
                margin: auto 16px 16px auto;
                padding: 16px;
                border: 1px solid #554078;
                border-radius: 16px;
                background: #111426;
                color: #f5f3ff;
                box-shadow: 0 12px 50px #0009;
            }

            .live-friends-dialog::backdrop {
                background: #05071366;
            }

            .live-friends-dialog header {
                display: flex;
                justify-content: space-between;
                align-items: start;
            }

            .live-friends-dialog h2 {
                margin: 0;
            }

            .live-friends-dialog p {
                color: #a5adc4;
                margin: .35rem 0;
            }

            .live-friends-dialog button {
                cursor: pointer;
            }

            .live-friends-dialog #live-friends-share {
                width: 100%;
                padding: 11px;
                border: 0;
                border-radius: 9px;
                background: #8b5cf6;
                color: white;
                font-weight: 700;
                margin: 10px 0;
            }

            .live-friend-row {
                display: flex;
                align-items: center;
                gap: 10px;
                padding: 8px 2px;
                border-top: 1px solid #283047;
                cursor: pointer;
            }

            .live-friend-avatar {
                width: 38px;
                height: 38px;
                border: 2px solid #a855f7;
                border-radius: 50%;
                display: grid;
                place-items: center;
                background: #20243a;
                color: white;
                font-weight: 700;
            }

            .live-friend-presence {
                margin-left: auto;
                color: #8290a8;
                font-size: 12px;
            }

            .live-friend-pin {
                width: 42px;
                height: 42px;
                border: 2px solid #b48aff;
                border-radius: 50%;
                background: #151329;
                color: white;
                display: grid;
                place-items: center;
                box-shadow: 0 0 12px #9d5cff66;
                position: relative;
            }

            .live-friend-pin span {
                font-size: 10px;
                position: absolute;
                top: 43px;
                white-space: nowrap;
                color: white;
                text-shadow: 0 1px 3px #000;
            }
        `;

        document.head.append(css);
    }

    function setStatus(s) {
        if (status) status.textContent = s;
    }

    function render() {
        if (!list) return;

        const rows = [...people.values()]
            .sort((a, b) =>
                (a.username || "").localeCompare(b.username || "")
            );

        list.replaceChildren();

        if (!rows.length) {
            list.textContent = "No friends are sharing a location.";
            return;
        }

        for (const p of rows) {
            const row = document.createElement("div");

            row.className = "live-friend-row";

            row.innerHTML = `
                <span class="live-friend-avatar">
                    ${escape(initials(p.display_name || p.username))}
                </span>

                <strong>
                    ${escape(p.username || p.display_name || "Friend")}
                </strong>

                <span class="live-friend-presence">
                    ${escape(age(p.updated_at))}
                </span>
            `;

            row.onclick = () => {
                map?.easeTo({
                    center: [+p.longitude, +p.latitude],
                    zoom: Math.max(map.getZoom(), 16),
                    duration: 700
                });
            };

            list.append(row);
        }
    }

    function upsert(p) {
        if (
            !p?.user_id ||
            !Number.isFinite(+p.latitude) ||
            !Number.isFinite(+p.longitude)
        ) return;

        const previous = people.get(p.user_id);
        if (previous && Date.parse(p.updated_at) < Date.parse(previous.updated_at)) return;

        people.set(p.user_id, {
            ...previous,
            ...p
        });

        if (map && window.maplibregl) {
            let marker = markers.get(p.user_id);

            if (!marker) {
                const el = document.createElement("button");

                el.type = "button";
                el.className = "live-friend-pin";

                el.innerHTML = `
                    <b>${escape(initials(p.display_name || p.username))}</b>
                    <span>${escape(p.username || p.display_name || "Friend")}</span>
                `;

                el.onclick = e => {
                    e.stopPropagation();
                    popup(people.get(p.user_id));
                };

                marker = new maplibregl.Marker({
                    element: el,
                    anchor: "bottom"
                })
                    .setLngLat([+p.longitude, +p.latitude])
                    .addTo(map);

                markers.set(p.user_id, marker);

            } else {
                const pending = markerAnimations.get(p.user_id);
                if (pending) cancelAnimationFrame(pending);
                const from = marker.getLngLat();

                const to = {
                    lng: +p.longitude,
                    lat: +p.latitude
                };

                const started = performance.now();
                const duration = 600;

                const move = now => {
                    if (markers.get(p.user_id) !== marker) return;

                    const t = Math.min(
                        1,
                        (now - started) / duration
                    );

                    marker.setLngLat([
                        from.lng + (to.lng - from.lng) * t,
                        from.lat + (to.lat - from.lat) * t
                    ]);

                    if (t < 1) {
                        markerAnimations.set(p.user_id, requestAnimationFrame(move));
                    } else {
                        markerAnimations.delete(p.user_id);
                    }
                };

                markerAnimations.set(p.user_id, requestAnimationFrame(move));
            }
        }

        render();
    }

    function popup(p) {
        if (!p || !map || !window.maplibregl) return;

        const content = document.createElement("div");

        content.className = "live-friend-popup";

        content.innerHTML = `
            <strong>
                ${escape(p.username || p.display_name || "Friend")}
            </strong>

            <div>
                Sharing live location · ${escape(age(p.updated_at))}
            </div>

            <div>
                Accuracy ±${Math.round(p.accuracy || 0)} m
            </div>
        `;

        new maplibregl.Popup({
            closeButton: true,
            offset: 24
        })
            .setLngLat([+p.longitude, +p.latitude])
            .setDOMContent(content)
            .addTo(map);
    }

    function remove(userId) {
        const animation = markerAnimations.get(userId);
        if (animation) cancelAnimationFrame(animation);
        markerAnimations.delete(userId);
        markers.get(userId)?.remove();
        markers.delete(userId);
        people.delete(userId);
        render();
    }

    async function snapshot() {
        try {
            const result = await api.get("/api/v1/friends/locations");
            const keep = new Set();

            for (const person of result.items || []) {
                keep.add(person.user_id);
                upsert(person);
            }

            for (const id of markers.keys()) {
                if (!keep.has(id)) remove(id);
            }
        } catch (error) {
            setStatus(error.message || "Could not load friend locations.");
        }
    }

    function requestSnapshot() {
        if (!send({ type: "friends.locations.request" })) snapshot();
    }

    function handleSocketEvent(message) {
        if (message.type === "friends.locations.snapshot") {
            const keep = new Set();

            for (const person of message.data.items || []) {
                keep.add(person.user_id);
                upsert(person);
            }

            for (const id of markers.keys()) {
                if (!keep.has(id)) remove(id);
            }
        } else if (message.type === "friend.location.update") {
            upsert(message.data);
        } else if (message.type === "friend.location.offline") {
            remove(message.data.user_id);
        } else if (message.type === "friends.friend_removed") {
            requestSnapshot();
        } else if (message.type === "location.share.status") {
            if (message.data.error) setStatus(message.data.error);
        }
    }

    function send(message) {
        return window.HackstageLiveSocket?.send(message) === true;
    }

    function startShare() {
        if (!navigator.geolocation) {
            setStatus("Geolocation is unavailable in this browser.");
            return;
        }

        if (!connected) {
            setStatus("Connecting to live service…");
            return;
        }

        setStatus("Requesting location permission…");

        navigator.geolocation.getCurrentPosition(position => {
            sharing = true;
            shareButton.textContent = "Disable Live Location";
            setStatus("Live location sharing is on");
            send({ type: "location.share.start" });
            setTimeout(() => sendPosition(position), 50);
            watchId = navigator.geolocation.watchPosition(
                sendPosition,
                error => {
                    setStatus(error.code === 1
                        ? "Location permission denied"
                        : "Location unavailable");
                    stopShare();
                },
                { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
            );
        }, error => {
            setStatus(error.code === 1
                ? "Location permission denied"
                : "Location unavailable");
        }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 });
    }

    let lastSent = 0;

    function sendPosition(position) {
        if (!sharing || !connected) return;

        const now = Date.now();
        if (now - lastSent < 3000) return;
        lastSent = now;

        send({
            type: "location.update",
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy: position.coords.accuracy
        });
    }

    function stopShare() {
        if (watchId !== null) navigator.geolocation.clearWatch(watchId);
        watchId = null;
        sharing = false;

        if (shareButton) shareButton.textContent = "Enable Live Location";
        send({ type: "location.share.stop" });
        setStatus(connected ? "Connected · sharing is off" : "Disconnected");
    }

    function setVisibility(value) {
        visible = Boolean(value);
        for (const marker of markers.values()) {
            marker.getElement().style.display = visible ? "" : "none";
        }
    }

    function initialize() {
        if (map) return;
        ui();
        map = window.RevFestivalMap?.getMap();
        if (!map) return;

        window.addEventListener("festival:socket-status", event => {
            connected = event.detail?.connected === true;
            if (connected) {
                setStatus(sharing ? "Sharing your live location" : "Connected · sharing is off");
                if (sharing) send({ type: "location.share.start" });
                requestSnapshot();
            } else {
                setStatus("Connection lost · reconnecting");
            }
        });
        window.addEventListener("festival:live", event => handleSocketEvent(event.detail || {}));
        window.addEventListener("festival:sync", snapshot);
        window.addEventListener("festival:logout", cleanup);
        window.addEventListener("pagehide", onPageHide);

        connected = window.HackstageLiveSocket?.isConnected() === true;
        if (connected) {
            requestSnapshot();
        }
    }

    function cleanup() {
        stopShare();
        clearMapState();
    }

    function onPageHide() {
        if (watchId !== null) navigator.geolocation.clearWatch(watchId);
        watchId = null;
        clearMapState();
    }

    function clearMapState() {
        for (const marker of markers.values()) marker.remove();
        for (const animation of markerAnimations.values()) cancelAnimationFrame(animation);
        markerAnimations.clear();
        markers.clear();
        people.clear();
    }

    window.RevLiveFriends = Object.freeze({
        isReady: () => Boolean(map),
        isSharing: () => sharing,
        getLocationCount: () => people.size,
        openPanel: () => panel?.showModal(),
        toggleVisibility: () => setVisibility(!visible)
    });

    window.festivalReady?.then(user => {
        if (!user) return;
        const wait = setInterval(() => {
            if (window.RevFestivalMap?.isReady?.()) {
                clearInterval(wait);
                initialize();
            }
        }, 200);
    });
})();
