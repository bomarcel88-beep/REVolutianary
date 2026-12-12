
"use strict";

(() => {

    const Data = window.FestivalMapData;
    const Demo = window.RevFriendsDemo;

    const CONFIG = {
        demoMode: true,
        activeTimeout: 60000,
        locationExpiration: 86400000,
        refreshInterval: 3000,
        heartbeatInterval: 15000,
        movementDuration: 1200
    };

    let map = null;
    let friends = [];
    let visible = false;
    let selectedId = null;
    let filter = "all";
    let search = "";
    let initialized = false;
    let lastSeen = Date.now();

    let readyTimer = null;
    let refreshTimer = null;
    let heartbeatTimer = null;

    const markers = new Map();

    const $ = id => document.getElementById(id);

    function escapeHTML(value) {
        return String(value ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    function icons() {
        window.lucide?.createIcons();
    }

    /* =====================================
       PRESENCE
       ===================================== */

    function getStatus(friend) {

        if (!friend) return "unavailable";

        if (
            friend.ghostMode ||
            friend.locationSharing !== true
        ) {
            return "hidden";
        }

        const timestamp = Number(friend.lastSeen);

        if (
            !Number.isFinite(timestamp) ||
            timestamp <= 0
        ) {
            return "unavailable";
        }

        const elapsed = Math.max(
            0,
            Date.now() - timestamp
        );

        if (elapsed >= CONFIG.locationExpiration) {
            return "expired";
        }

        if (elapsed <= CONFIG.activeTimeout) {
            return "active";
        }

        return "inactive";
    }

    function formatLastSeen(timestamp) {

        const value = Number(timestamp);

        if (!Number.isFinite(value) || value <= 0) {
            return "Last seen unavailable";
        }

        const elapsed = Math.max(
            0,
            Date.now() - value
        );

        const minutes = Math.floor(elapsed / 60000);

        if (elapsed >= CONFIG.locationExpiration) {
            return "Location expired";
        }

        if (minutes < 1) {
            return "Last seen just now";
        }

        if (minutes < 60) {
            return `Last seen ${minutes} min ago`;
        }

        return `Last seen ${Math.floor(minutes / 60)}h ago`;
    }

    function statusText(friend) {

        const status = getStatus(friend);

        if (status === "active") {
            return "Active now";
        }

        if (status === "inactive") {
            return formatLastSeen(friend.lastSeen);
        }

        return "Location unavailable";
    }

    function getStatusColor(friend) {

        const status = getStatus(friend);

        if (status === "active") return "#4ade80";

        if (status === "inactive") return "#facc15";

        return "#94a3b8";
    }

    function heartbeat() {

        if (document.visibilityState !== "visible") {
            return;
        }

        lastSeen = Date.now();

        window.dispatchEvent(
            new CustomEvent("festival:heartbeat", {
                detail: {
                    lastSeen,
                    status: "active"
                }
            })
        );
    }

    /* =====================================
       FRIEND DATA
       ===================================== */

    function getFriends() {

        return friends.map(friend => ({
            ...friend
        }));
    }

    function getAvailableFriends() {

        return friends.filter(friend => {

            const status = getStatus(friend);

            return (
                ["active", "inactive"].includes(status) &&
                Number.isFinite(friend.lng) &&
                Number.isFinite(friend.lat) &&
                Data.isInsideFestival(
                    friend.lng,
                    friend.lat
                )
            );
        });
    }

    function getFilteredFriends() {

        return getAvailableFriends().filter(friend => {

            const matchesFilter =
                filter === "all" ||
                getStatus(friend) === filter;

            const matchesSearch = (
                `${friend.fullName || ""} ${friend.username || ""}`
            ).toLowerCase().includes(search);

            return matchesFilter && matchesSearch;
        });
    }

    function getInitials(friend) {

        return String(
            friend.fullName ||
            friend.username ||
            "?"
        )
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map(word => word.charAt(0))
            .join("")
            .toUpperCase();
    }

    function safeColor(value) {

        return /^#[0-9a-f]{6}$/i.test(value || "")
            ? value
            : "#a855f7";
    }

    function safePhoto(value) {

        if (typeof value !== "string" || !value) {
            return "";
        }

        if (
            /^data:image\/(?:jpeg|png|webp);base64,/i
                .test(value)
        ) {
            return value;
        }

        try {

            const url = new URL(value, location.href);

            if (
                url.protocol === "https:" ||
                (
                    url.protocol === "http:" &&
                    url.origin === location.origin
                )
            ) {
                return url.href;
            }

        } catch {}

        return "";
    }

    function avatar(friend) {

        const photo = safePhoto(friend.photo);

        return `
            <span class="rev-friend-avatar"
                  style="--avatar-color:${safeColor(friend.color)}">

                ${photo
                    ? `<img src="${escapeHTML(photo)}" alt="">`
                    : escapeHTML(getInitials(friend))}

            </span>
        `;
    }

    /* =====================================
       FRIEND MARKERS
       ===================================== */

    function createMarker(friend) {

        const element = document.createElement("button");

        element.type = "button";

        element.className =
            `friend-marker ${getStatus(friend)}`;

        element.dataset.friendId = friend.id;

        element.innerHTML = `
            ${avatar(friend)}

            <span class="friend-marker-label">
                ${escapeHTML(friend.username)}
            </span>
        `;

        element.addEventListener("click", event => {

            event.stopPropagation();

            selectFriend(friend.id);
        });

        const marker = new maplibregl.Marker({
            element,
            anchor: "center"
        })
            .setLngLat([
                friend.lng,
                friend.lat
            ])
            .addTo(map);

        return {
            marker,
            element,
            animation: null,
            signature: JSON.stringify([
                friend.username,
                friend.fullName,
                friend.photo,
                friend.color
            ])
        };
    }

    function removeMarker(id) {

        const entry = markers.get(id);

        if (!entry) return;

        if (entry.animation !== null) {
            cancelAnimationFrame(entry.animation);
        }

        entry.marker.remove();

        markers.delete(id);
    }

    function moveMarker(entry, friend) {

        if (entry.animation !== null) {
            cancelAnimationFrame(entry.animation);
            entry.animation = null;
        }

        const start = entry.marker.getLngLat();

        const target = {
            lng: friend.lng,
            lat: friend.lat
        };

        if (
            Math.abs(start.lng - target.lng) < 0.0000001 &&
            Math.abs(start.lat - target.lat) < 0.0000001
        ) {
            return;
        }

        if (
            window.matchMedia(
                "(prefers-reduced-motion: reduce)"
            ).matches
        ) {
            entry.marker.setLngLat([
                target.lng,
                target.lat
            ]);

            return;
        }

        const startTime = performance.now();

        function animate(now) {

            const progress = Math.min(
                1,
                (now - startTime) /
                    CONFIG.movementDuration
            );

            const eased =
                progress * progress * (3 - 2 * progress);

            entry.marker.setLngLat([

                start.lng +
                    (target.lng - start.lng) * eased,

                start.lat +
                    (target.lat - start.lat) * eased

            ]);

            if (progress < 1) {

                entry.animation =
                    requestAnimationFrame(animate);

            } else {

                entry.animation = null;
            }
        }

        entry.animation =
            requestAnimationFrame(animate);
    }

    function renderMarkers() {

        if (!map) return;

        const available = visible
            ? getAvailableFriends()
            : [];

        const ids = new Set(
            available.map(friend => friend.id)
        );

        [...markers.keys()].forEach(id => {

            if (!ids.has(id)) {
                removeMarker(id);
            }
        });

        available.forEach(friend => {

            let entry = markers.get(friend.id);

            if (!entry) {

                entry = createMarker(friend);

                markers.set(friend.id, entry);

            } else {

                const signature = JSON.stringify([
                    friend.username,
                    friend.fullName,
                    friend.photo,
                    friend.color
                ]);

                if (entry.signature !== signature) {

                    entry.element.innerHTML = `
                        ${avatar(friend)}
                        <span class="friend-marker-label">
                            ${escapeHTML(friend.username)}
                        </span>
                    `;

                    entry.signature = signature;
                }

                moveMarker(entry, friend);
            }

            const status = getStatus(friend);

            entry.element.classList.toggle(
                "active",
                status === "active"
            );

            entry.element.classList.toggle(
                "inactive",
                status === "inactive"
            );

            entry.element.classList.toggle(
                "selected",
                friend.id === selectedId
            );

            entry.element.setAttribute(
                "aria-label",
                `${friend.fullName || friend.username}, ${statusText(friend)}`
            );

            entry.element.title = statusText(friend);
        });
    }

    /* =====================================
       FRIEND LIST
       ===================================== */

    function renderList() {

        const list = $("rev-friends-list");

        if (!list) return;

        const available = getAvailableFriends();
        const filtered = getFilteredFriends();

        $("rev-friends-count").textContent =
            available.length;

        $("rev-active-count").textContent =
            available.filter(
                friend => getStatus(friend) === "active"
            ).length;

        const html = filtered.length

            ? filtered.map(friend => `

                <button type="button"
                        class="rev-friend-list-item"
                        data-select-friend="${escapeHTML(friend.id)}">

                    <span class="rev-friend-list-avatar
                        ${getStatus(friend)}">

                        ${avatar(friend)}

                    </span>

                    <span class="rev-friend-list-info">

                        <strong>
                            ${escapeHTML(
                                friend.fullName || friend.username
                            )}
                        </strong>

                        <small>
                            @${escapeHTML(friend.username)}
                        </small>

                        <span class="rev-friend-status
                            ${getStatus(friend)}">

                            ${escapeHTML(statusText(friend))}

                        </span>

                    </span>

                    <i data-lucide="chevron-right"></i>

                </button>

            `).join("")

            : `
                <div class="rev-friends-empty">
                    <i data-lucide="users"></i>
                    <p>No friends found.</p>
                </div>
            `;

        // Avoid rebuilding unchanged elements.
        if (list.dataset.signature !== html) {

            list.dataset.signature = html;

            list.innerHTML = html;

            icons();
        }
    }

    /* =====================================
       FRIEND PROFILE
       ===================================== */

    function renderProfile() {

        const friend = getAvailableFriends().find(
            item => item.id === selectedId
        );

        const content = $("rev-friend-profile-content");

        if (!friend || !visible || !content) {

            closeProfile();

            return;
        }

        const html = `

            <div class="rev-profile-hero">

                <div class="rev-profile-avatar
                    ${getStatus(friend)}">

                    ${avatar(friend)}

                </div>

                <span class="rev-friends-kicker">
                    FESTIVAL FRIEND
                </span>

                <h2 id="rev-profile-title">

                    ${escapeHTML(
                        friend.fullName || friend.username
                    )}

                </h2>

                <p>@${escapeHTML(friend.username)}</p>

                <div class="rev-profile-presence
                    ${getStatus(friend)}">

                    <span></span>

                    ${escapeHTML(statusText(friend))}

                </div>

            </div>

            <div class="rev-profile-body">

                <div class="rev-profile-info">

                    <i data-lucide="map-pin"></i>

                    <div>

                        <small>
                            ${getStatus(friend) === "active"
                                ? "Shared location"
                                : "Last shared location"}
                        </small>

                        <strong>
                            ${escapeHTML(
                                Data.CONFIG.name || "Festival"
                            )}
                        </strong>

                    </div>

                </div>

                <div class="rev-profile-info">

                    <i data-lucide="headphones"></i>

                    <div>

                        <small>Favorite genre</small>

                        <strong>
                            ${escapeHTML(
                                friend.favoriteGenre ||
                                "Not specified"
                            )}
                        </strong>

                    </div>

                </div>

                <div class="rev-profile-bio">

                    <small>Festival status</small>

                    <p>
                        ${escapeHTML(
                            friend.bio || "No status."
                        )}
                    </p>

                </div>

                <button type="button"
                        class="rev-friends-primary"
                        id="rev-center-friend">

                    <i data-lucide="locate-fixed"></i>

                    Show on map

                </button>

                ${CONFIG.demoMode
                    ? `<div class="rev-demo-notice">
                           Demo profile — simulated location
                       </div>`
                    : ""}

            </div>
        `;

        if (content.dataset.signature !== html) {

            content.dataset.signature = html;

            content.innerHTML = html;

            icons();
        }
    }

    function selectFriend(id) {

        if (!map) return false;

        const friend = getAvailableFriends().find(
            item => item.id === id
        );

        if (!friend) return false;

        if (!visible) {
            setVisibility(true);
        }

        const listDialog = $("rev-friends-dialog");

        if (listDialog?.open) {
            listDialog.close();
        }

        selectedId = id;

        renderMarkers();

        map.easeTo({

            center: [
                friend.lng,
                friend.lat
            ],

            zoom: Math.max(map.getZoom(), 19),

            duration: 600

        });

        renderProfile();

        const dialog = $("rev-friend-profile");

        if (dialog && !dialog.open) {
            dialog.showModal();
        }

        return true;
    }

    function closeProfile() {

        selectedId = null;

        const dialog = $("rev-friend-profile");

        if (dialog?.open) {
            dialog.close();
        }

        markers.forEach(entry => {
            entry.element.classList.remove("selected");
        });
    }

    /* =====================================
       USER INTERFACE
       ===================================== */

    function createInterface() {

        if ($("rev-open-friends")) {
            return true;
        }

        const toolbar =
            document.querySelector(".map-toolbar");

        if (!toolbar) {

            console.error(
                "[FRIENDS V3] Map toolbar not found."
            );

            return false;
        }

        const controls = document.createElement("div");

        controls.className = "rev-friends-controls";

        controls.innerHTML = `

            <button type="button"
                    id="rev-open-friends"
                    class="rev-friends-button">

                <i data-lucide="users"></i>

                Friends

                <span id="rev-active-count">0</span>

            </button>

            <button type="button"
                    id="rev-toggle-friends"
                    class="rev-friends-toggle active"
                    aria-pressed="true">

                <i data-lucide="eye"></i>

                <span>Friends visible</span>

            </button>

            ${CONFIG.demoMode
                ? `<span class="rev-demo-label">
                       DEMO MODE
                   </span>`
                : ""}

        `;

        toolbar.insertAdjacentElement(
            "afterend",
            controls
        );

        const dialogs = document.createElement("div");

        dialogs.innerHTML = `

            <dialog class="rev-friends-dialog"
                    id="rev-friends-dialog"
                    aria-labelledby="rev-friends-title">

                <div class="rev-friends-dialog-header">

                    <div>

                        <span class="rev-friends-kicker">
                            YOUR COMMUNITY
                        </span>

                        <h2 id="rev-friends-title">
                            Friends nearby
                        </h2>

                        <p>

                            <span id="rev-friends-count">
                                0
                            </span>

                            friends in the festival area

                        </p>

                    </div>

                    <button type="button"
                            class="rev-friends-close"
                            data-close-friends
                            aria-label="Close friends">

                        <i data-lucide="x"></i>

                    </button>

                </div>

                <div class="rev-friends-dialog-body">

                    <div class="rev-friends-search">

                        <i data-lucide="search"></i>

                        <input type="search"
                               id="rev-friends-search"
                               placeholder="Search friends..."
                               aria-label="Search friends">

                    </div>

                    <div class="rev-friends-filters">

                        <button type="button"
                                data-friend-filter="all"
                                class="active">
                            All
                        </button>

                        <button type="button"
                                data-friend-filter="active">
                            Active
                        </button>

                        <button type="button"
                                data-friend-filter="inactive">
                            Last seen
                        </button>

                    </div>

                    <div id="rev-friends-list"></div>

                </div>

            </dialog>

            <dialog class="rev-friends-dialog rev-profile-dialog"
                    id="rev-friend-profile"
                    aria-labelledby="rev-profile-title">

                <button type="button"
                        class="rev-friends-close rev-profile-close"
                        data-close-profile
                        aria-label="Close profile">

                    <i data-lucide="x"></i>

                </button>

                <div id="rev-friend-profile-content"></div>

            </dialog>

        `;

        document.body.appendChild(dialogs);

        icons();

        return true;
    }

    /* =====================================
       VISIBILITY
       ===================================== */

    function setVisibility(value) {

        visible = Boolean(value);

        const button = $("rev-toggle-friends");

        if (button) {

            button.classList.toggle("active", visible);

            button.setAttribute(
                "aria-pressed",
                String(visible)
            );

            button.innerHTML = `

                <i data-lucide="${visible
                    ? "eye"
                    : "eye-off"}"></i>

                <span>
                    ${visible
                        ? "Friends visible"
                        : "Friends hidden"}
                </span>

            `;
        }

        if (!visible) {
            closeProfile();
        }

        renderMarkers();

        icons();
    }

    /* =====================================
       EVENTS
       ===================================== */

    function bindEvents() {

        $("rev-open-friends").addEventListener(
            "click",
            () => {

                renderList();

                const dialog = $("rev-friends-dialog");

                if (!dialog.open) {
                    dialog.showModal();
                }
            }
        );

        $("rev-toggle-friends").addEventListener(
            "click",
            () => setVisibility(!visible)
        );

        $("rev-friends-search").addEventListener(
            "input",
            event => {

                search = event.target.value
                    .trim()
                    .toLowerCase();

                renderList();
            }
        );

        document.addEventListener("click", event => {

            const filterButton = event.target.closest(
                "[data-friend-filter]"
            );

            if (filterButton) {

                filter = filterButton.dataset.friendFilter;

                document.querySelectorAll(
                    "[data-friend-filter]"
                ).forEach(button => {

                    button.classList.toggle(
                        "active",
                        button === filterButton
                    );
                });

                renderList();
            }

            const friendButton = event.target.closest(
                "[data-select-friend]"
            );

            if (friendButton) {

                selectFriend(
                    friendButton.dataset.selectFriend
                );
            }

            if (
                event.target.closest("[data-close-friends]")
            ) {
                $("rev-friends-dialog").close();
            }

            if (
                event.target.closest("[data-close-profile]")
            ) {
                closeProfile();
            }

            if (
                event.target.closest("#rev-center-friend")
            ) {

                const friend = getAvailableFriends().find(
                    item => item.id === selectedId
                );

                if (friend && map) {

                    map.easeTo({

                        center: [
                            friend.lng,
                            friend.lat
                        ],

                        zoom: Math.max(map.getZoom(), 19),

                        duration: 600

                    });
                }

                closeProfile();
            }
        });

        $("rev-friend-profile").addEventListener(
            "close",
            () => {

                if ($("rev-friend-profile").open) {
                    return;
                }

                selectedId = null;

                markers.forEach(entry => {

                    entry.element.classList.remove(
                        "selected"
                    );
                });
            }
        );

        $("rev-friends-dialog").addEventListener(
            "close",
            () => {

                search = "";
                filter = "all";

                $("rev-friends-search").value = "";

                document.querySelectorAll(
                    "[data-friend-filter]"
                ).forEach(button => {

                    button.classList.toggle(
                        "active",
                        button.dataset.friendFilter === "all"
                    );
                });
            }
        );

        document.addEventListener(
            "visibilitychange",
            () => {

                if (
                    document.visibilityState === "visible"
                ) {

                    heartbeat();

                    refresh();
                }
            }
        );
    }

    /* =====================================
       LIVE UPDATES
       ===================================== */

    function refresh() {

        if (CONFIG.demoMode && Demo) {

            friends = Demo.tick();
        }

        renderMarkers();

        renderList();

        if ($("rev-friend-profile")?.open) {

            renderProfile();
        }
    }

    function setFriends(data) {

        if (CONFIG.demoMode) {

            console.warn(
                "[FRIENDS V3] Disable demoMode for live data."
            );

            return false;
        }

        if (!Array.isArray(data)) {
            return false;
        }

        const unique = new Map();

        data.forEach(friend => {

            if (
                friend &&
                typeof friend.id === "string" &&
                typeof friend.username === "string" &&
                Number.isFinite(friend.lng) &&
                Number.isFinite(friend.lat)
            ) {

                unique.set(friend.id, {
                    ...friend
                });
            }
        });

        friends = [...unique.values()];

        refresh();

        return true;
    }

    function setDemoStatus(id, status) {

        if (!CONFIG.demoMode || !Demo) {
            return false;
        }

        const result = Demo.setStatus(id, status);

        refresh();

        return result;
    }

    /* =====================================
       INITIALIZATION
       ===================================== */

    function startTimers() {

        clearInterval(refreshTimer);
        clearInterval(heartbeatTimer);

        refreshTimer = setInterval(
            refresh,
            CONFIG.refreshInterval
        );

        heartbeatTimer = setInterval(
            heartbeat,
            CONFIG.heartbeatInterval
        );

        heartbeat();

        refresh();
    }

    function initialize() {

        if (initialized) return true;

        if (!Data) {

            console.error(
                "[FRIENDS V3] FestivalMapData missing."
            );

            clearInterval(readyTimer);

            return false;
        }

        if (CONFIG.demoMode && !Demo) {

            console.error(
                "[FRIENDS V3] RevFriendsDemo missing."
            );

            clearInterval(readyTimer);

            return false;
        }

        if (!window.RevFestivalMap?.isReady()) {
            return false;
        }

        map = window.RevFestivalMap.getMap();

        if (!map) return false;

        if (!createInterface()) {

            clearInterval(readyTimer);

            return false;
        }

        if (CONFIG.demoMode) {

            friends = Demo.getFriends();
        }

        bindEvents();
        setVisibility(false);

        initialized = true;

        clearInterval(readyTimer);

        startTimers();

        console.log(
            "[FRIENDS V3] Successfully initialized."
        );

        console.log(
            "[FRIENDS V3] Loaded friends:",
            friends.length
        );

        return true;
    }

    function start() {

        if (initialized) {

            startTimers();

            return;
        }

        clearInterval(readyTimer);

        let attempts = 0;

        readyTimer = setInterval(() => {

            attempts++;

            if (attempts > 100) {

                clearInterval(readyTimer);

                console.error(
                    "[FRIENDS V3] Map initialization timeout."
                );

                return;
            }

            initialize();

        }, 300);

        initialize();
    }

    function stop() {

        clearInterval(readyTimer);
        clearInterval(refreshTimer);
        clearInterval(heartbeatTimer);

        [...markers.keys()].forEach(removeMarker);
    }

    /* =====================================
       PUBLIC API
       ===================================== */

    window.RevFriends = Object.freeze({

        version: "3.0.0",

        CONFIG,

        getFriends,

        getStatus,

        getStatusColor,

        formatLastSeen,

        setFriends,

        setDemoStatus,

        selectFriend,

        setVisibility,

        refresh,

        isReady() {
            return initialized;
        },

        getMarkerCount() {
            return markers.size;
        }

    });

    window.RevPresence = Object.freeze({

        CONFIG,

        start,

        stop,

        getStatus,

        getStatusColor,

        formatLastSeen,

        getLastSeen() {
            return lastSeen;
        }

    });

    console.log("[FRIENDS V3] Script loaded.");

    window.addEventListener("pagehide", stop);

    window.addEventListener("pageshow", start);

    if (document.readyState === "loading") {

        document.addEventListener(
            "DOMContentLoaded",
            start,
            { once: true }
        );

    } else {

        start();
    }

})();
