"use strict";

(() => {
    const api = window.HackstageAPI;

    const markers = new Map();
    const people = new Map();
    const friendEventVersions = new Map();
    const offlineTimestamps = new Map();

    let map = null;
    let activePopup = null;
    let watchId = null;
    let sharing = false;
    let visible = true;
    let connected = false;
    let shareState = "DISABLED";
    let permissionRequest = 0;
    let stopPending = false;
    let latestPosition = null;
    let eventVersion = 0;
    let lastSent = 0;
    const listeners = [];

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

        const offlineAt = offlineTimestamps.get(p.user_id);
        const updatedAt = Date.parse(p.updated_at || "");
        if (offlineAt && Number.isFinite(updatedAt) && updatedAt <= offlineAt) return;
        if (offlineAt && Number.isFinite(updatedAt) && updatedAt > offlineAt) {
            offlineTimestamps.delete(p.user_id);
        }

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
                marker.setLngLat([+p.longitude, +p.latitude]);
            }
        }

        render();
    }

    function popup(p) {
        if (!p || !map || !window.maplibregl) return;
        activePopup?.remove();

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

        activePopup = new maplibregl.Popup({
            closeButton: true,
            offset: 24
        })
            .setLngLat([+p.longitude, +p.latitude])
            .setDOMContent(content)
            .addTo(map);
    }

    function remove(userId) {
        markers.get(userId)?.remove();
        markers.delete(userId);
        activePopup?.remove();
        activePopup = null;
        people.delete(userId);
        render();
    }

    async function snapshotFallback() {
        // HTTP is only a fallback when the shared socket is unavailable.
        if (connected) return;
        const requestedAt = eventVersion;
        try {
            const result = await api.get("/api/v1/friends/locations");
            reconcile(result.data || result, requestedAt);
        } catch (error) {
            setStatus(error.message || "Could not load friend locations.");
        }
    }

    function requestSnapshot() {
        if (!connected || !send({ type: "friends.locations.request" })) {
            snapshotFallback();
            return;
        }
        snapshotRequestedAt = eventVersion;
    }

    let snapshotRequestedAt = 0;

    function reconcile(payload, requestedAt) {
        const keep = new Set();
        for (const person of payload.items || []) {
            const id = person.user_id;
            keep.add(id);
            if ((friendEventVersions.get(id) || 0) <= requestedAt) upsert(person);
        }
        for (const id of markers.keys()) {
            if (!keep.has(id) && (friendEventVersions.get(id) || 0) <= requestedAt) remove(id);
        }
    }

    function handleSocketEvent(message) {
        if (message.type === "friends.locations.snapshot") {
            reconcile(message.data || {}, snapshotRequestedAt);
        } else if (message.type === "friend.location.update") {
            markFriendEvent(message.data?.user_id);
            upsert(message.data);
        } else if (message.type === "friend.location.offline") {
            markFriendEvent(message.data?.user_id);
            offlineTimestamps.set(message.data.user_id,
                Date.parse(message.data.updated_at) || Date.now());
            remove(message.data.user_id);
        } else if (message.type === "friends.friend_removed") {
            const removedId = message.data?.user_id || message.data?.requester_id;
            if (removedId) {
                markFriendEvent(removedId);
                offlineTimestamps.set(removedId,
                    Date.parse(message.data.updated_at) || Date.now());
                remove(removedId);
            }
            requestSnapshot();
        } else if (message.type === "location.share.status") {
            if (message.data.error) setStatus(message.data.error);
        }
    }

    function send(message) {
        return window.HackstageLiveSocket?.send(message) === true;
    }

    function markFriendEvent(userId) {
        if (!userId) return;
        friendEventVersions.set(userId, ++eventVersion);
    }

    function startShare() {
        if (shareState === "REQUESTING_PERMISSION" || shareState === "ACTIVE") return;
        if (!navigator.geolocation) {
            setStatus("Geolocation is unavailable in this browser.");
            return;
        }

        shareState = "REQUESTING_PERMISSION";
        const request = ++permissionRequest;
        shareButton.disabled = true;
        setStatus("Requesting location permission…");

        navigator.geolocation.getCurrentPosition(position => {
            if (request !== permissionRequest || shareState !== "REQUESTING_PERMISSION") return;
            sharing = true;
            shareState = "ACTIVE";
            stopPending = false;
            shareButton.disabled = false;
            shareButton.textContent = "Disable Live Location";
            setStatus(connected
                ? "Live location sharing is on"
                : "Location confirmed · connecting to live service…");
            if (connected) send({ type: "location.share.start" });
            sendPosition(position, true);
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
            if (request !== permissionRequest) return;
            shareState = "DISABLED";
            shareButton.disabled = false;
            setStatus(error.code === 1
                ? "Location permission denied"
                : "Location unavailable");
        }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 });
    }

    function sendPosition(position, force = false) {
        if (!sharing) return;

        const latitude = position?.coords?.latitude;
        const longitude = position?.coords?.longitude;
        const accuracy = position?.coords?.accuracy;
        if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
            !Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
            !Number.isFinite(accuracy) || accuracy < 0) return;

        latestPosition = position;
        if (!connected) return;

        const now = Date.now();
        if (!force && now - lastSent < 3000) return;

        const sent = send({
            type: "location.update",
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy: position.coords.accuracy
        });
        if (sent) lastSent = now;
    }

    function stopShare() {
        const wasSharing = sharing;
        permissionRequest++;
        if (watchId !== null) navigator.geolocation.clearWatch(watchId);
        watchId = null;
        sharing = false;
        latestPosition = null;
        shareState = "DISABLED";
        if (wasSharing && !connected) stopPending = true;

        if (shareButton) {
            shareButton.disabled = false;
            shareButton.textContent = "Enable Live Location";
        }
        if (connected && wasSharing) {
            stopPending = !send({ type: "location.share.stop" });
        }
        setStatus(connected ? "Connected · sharing is off" : "Disconnected");
    }

    function setVisibility(value) {
        visible = Boolean(value);
        for (const marker of markers.values()) {
            marker.getElement().style.display = visible ? "" : "none";
        }
    }

    function listen(type, handler) {
        window.addEventListener(type, handler);
        listeners.push([type, handler]);
    }

    function onSocketStatus(event) {
        connected = event.detail?.connected === true;
        if (connected) {
            setStatus(sharing ? "Sharing your live location" : "Connected · sharing is off");
            if (sharing) {
                send({ type: "location.share.start" });
                if (latestPosition) sendPosition(latestPosition, true);
            }
            else if (stopPending) {
                stopPending = !send({ type: "location.share.stop" });
            }
            requestSnapshot();
        } else {
            setStatus("Connection lost · reconnecting");
        }
    }

    function onLiveEvent(event) {
        handleSocketEvent(event.detail || {});
    }

    function initialize() {
        if (map) return;
        ui();
        map = window.RevFestivalMap?.getMap();
        if (!map) return;

        listen("festival:socket-status", onSocketStatus);
        listen("festival:live", onLiveEvent);
        listen("festival:sync", requestSnapshot);
        listen("festival:logout", cleanup);
        listen("pagehide", onPageHide);

        connected = window.HackstageLiveSocket?.isConnected() === true;
        if (connected) {
            requestSnapshot();
        }
    }

    function cleanup() {
        stopShare();
        clearMapState();
        for (const [type, handler] of listeners) window.removeEventListener(type, handler);
        listeners.length = 0;
    }

    function onPageHide() {
        if (watchId !== null) navigator.geolocation.clearWatch(watchId);
        watchId = null;
        clearMapState();
    }

    function clearMapState() {
        for (const marker of markers.values()) marker.remove();
        markers.clear();
        people.clear();
        activePopup?.remove();
        activePopup = null;
        friendEventVersions.clear();
        offlineTimestamps.clear();
    }

    window.RevLiveFriends = Object.freeze({
        isReady: () => Boolean(map),
        isSharing: () => shareState === "ACTIVE",
        isVisible: () => visible,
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
