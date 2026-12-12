"use strict";

(() => {

    const CONFIG = {
        demoMode: false,
        refreshInterval: 30000
    };

    let friends = [];
    let initialized = false;
    let visible = false;
    let search = "";
    let selectedId = null;
    let readyTimer = null;
    let refreshTimer = null;
    let loading = null;
    let generation = 0;
    let loadError = false;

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

    function getFriends() {

        return friends.map(friend => ({
            ...friend
        }));

    }

    function getStatus() {

        return "unavailable";

    }

    function getStatusColor() {

        return "#94a3b8";

    }

    function formatLastSeen() {

        return "Location unavailable";

    }

    function statusText() {

        return "Location unavailable";

    }

    function getAvailableFriends() {

        return [];

    }

    function getFilteredFriends() {

        return friends.filter(friend => {

            const text = (
                `${friend.fullName || ""} ` +
                `${friend.username || ""}`
            ).toLowerCase();

            return text.includes(search);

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

    function avatar(friend) {

        return `
            <span class="rev-friend-avatar"
                  style="--avatar-color:${safeColor(friend.color)}">

                ${escapeHTML(getInitials(friend))}

            </span>
        `;

    }

    /* =====================================
       BACKEND DATA
       ===================================== */

    async function loadFriends() {

        if (loading) {
            return loading;
        }

        const currentGeneration = generation;

        loading = (async () => {

            try {

                if (!window.HackstageAPI) {

                    throw new Error(
                        "HackstageAPI not loaded."
                    );

                }

                if (!window.AuthManager?.hasSession()) {

                    friends = [];
                    renderList();

                    return [];

                }

                const users =
                    await window.HackstageAPI.getAll(
                        "/api/v1/friends"
                    );

                if (currentGeneration !== generation) {
                    return [];
                }

                const unique = new Map();

                users.forEach(user => {

                    if (
                        !user ||
                        typeof user.id !== "string" ||
                        user.id.startsWith("demo-")
                    ) {
                        return;
                    }

                    unique.set(user.id, {

                        id: user.id,

                        username:
                            user.username || "",

                        fullName:
                            user.display_name ||
                            user.username ||
                            "Participant",

                        photo: "",
                        color: "#a855f7",
                        favoriteGenre: "",
                        bio: "",

                        lng: null,
                        lat: null,
                        lastSeen: null,

                        locationSharing: false,
                        ghostMode: true,
                        development: false

                    });

                });

                friends = [...unique.values()];
                loadError = false;

                refresh();

                console.log(
                    "[FRIENDS] Loaded:",
                    friends.length
                );

                return getFriends();

            } catch (error) {

                if (currentGeneration !== generation) {
                    return [];
                }

                friends = [];
                loadError = true;

                refresh();

                console.error(
                    "[FRIENDS] API error:",
                    error
                );

                return [];

            }

        })();

        try {

            return await loading;

        } finally {

            loading = null;

        }

    }

    /* =====================================
       FRIEND LIST
       ===================================== */

    function renderList() {

        const list = $("rev-friends-list");

        if (!list) {
            return;
        }

        const count = $("rev-friends-count");

        if (count) {

            count.textContent = friends.length;

        }

        const activeCount = $("rev-active-count");

        if (activeCount) {

            activeCount.textContent = friends.length;

        }

        const filtered = getFilteredFriends();

        const html = filtered.length

            ? filtered.map(friend => `

                <button type="button"
                        class="rev-friend-list-item"
                        data-select-friend="${escapeHTML(friend.id)}">

                    <span class="rev-friend-list-avatar unavailable">

                        ${avatar(friend)}

                    </span>

                    <span class="rev-friend-list-info">

                        <strong>

                            ${escapeHTML(friend.fullName)}

                        </strong>

                        <small>

                            @${escapeHTML(friend.username)}

                        </small>

                        <span class="rev-friend-status unavailable">

                            ${escapeHTML(statusText(friend))}

                        </span>

                    </span>

                    <i data-lucide="chevron-right"></i>

                </button>

            `).join("")

            : `

                <div class="rev-friends-empty">

                    <i data-lucide="users"></i>

                    <p>

                        ${loadError
                            ? "Could not load friends."
                            : "No friends found."}

                    </p>

                </div>

            `;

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

        const friend = friends.find(
            item => item.id === selectedId
        );

        const content = $("rev-friend-profile-content");

        if (!friend || !content) {

            closeProfile();

            return;

        }

        const html = `

            <div class="rev-profile-hero">

                <div class="rev-profile-avatar unavailable">

                    ${avatar(friend)}

                </div>

                <span class="rev-friends-kicker">

                    FESTIVAL FRIEND

                </span>

                <h2 id="rev-profile-title">

                    ${escapeHTML(friend.fullName)}

                </h2>

                <p>

                    @${escapeHTML(friend.username)}

                </p>

                <div class="rev-profile-presence unavailable">

                    <span></span>

                    Location unavailable

                </div>

            </div>

            <div class="rev-profile-body">

                <div class="rev-profile-info">

                    <i data-lucide="users"></i>

                    <div>

                        <small>Relationship</small>

                        <strong>Accepted friend</strong>

                    </div>

                </div>

                <div class="rev-profile-info">

                    <i data-lucide="map-pin"></i>

                    <div>

                        <small>Festival location</small>

                        <strong>Not shared</strong>

                    </div>

                </div>

                <button type="button"
                        class="rev-friends-primary"
                        disabled>

                    <i data-lucide="map-pin"></i>

                    Location unavailable

                </button>

            </div>

        `;

        if (content.dataset.signature !== html) {

            content.dataset.signature = html;

            content.innerHTML = html;

            icons();

        }

    }

    function selectFriend(id) {

        const friend = friends.find(
            item => item.id === id
        );

        if (!friend) {
            return false;
        }

        const listDialog = $("rev-friends-dialog");

        if (listDialog?.open) {

            listDialog.close();

        }

        selectedId = id;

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

    }

    /* =====================================
       USER INTERFACE
       ===================================== */

    function createInterface() {

        if ($("rev-open-friends")) {

            return Boolean(
                $("rev-friends-dialog") &&
                $("rev-friends-list") &&
                $("rev-friends-search") &&
                $("rev-toggle-friends") &&
                $("rev-friend-profile")
            );

        }

        const toolbar =
            document.querySelector(".map-toolbar");

        if (!toolbar) {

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
                    class="rev-friends-toggle"
                    aria-pressed="false"
                    disabled>

                <i data-lucide="eye-off"></i>

                <span>Locations unavailable</span>

            </button>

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

                            Friends

                        </h2>

                        <p>

                            <span id="rev-friends-count">

                                0

                            </span>

                            accepted friends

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

    function setVisibility() {

        visible = false;

        const button = $("rev-toggle-friends");

        if (button) {

            button.disabled = true;

            button.classList.remove("active");

            button.setAttribute(
                "aria-pressed",
                "false"
            );

        }

        return false;

    }

    /* =====================================
       EVENTS
       ===================================== */

    function bindEvents() {

        $("rev-open-friends").addEventListener(

            "click",

            async () => {

                const dialog = $("rev-friends-dialog");

                if (!dialog.open) {

                    dialog.showModal();

                }

                await loadFriends();

            }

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

                $("rev-friends-dialog")?.close();

            }

            if (
                event.target.closest("[data-close-profile]")
            ) {

                closeProfile();

            }

        });

        $("rev-friend-profile").addEventListener(

            "close",

            () => {

                selectedId = null;

            }

        );

        $("rev-friends-dialog").addEventListener(

            "close",

            () => {

                search = "";

                $("rev-friends-search").value = "";

            }

        );

        document.addEventListener(

            "visibilitychange",

            () => {

                if (
                    document.visibilityState === "visible"
                ) {

                    loadFriends();

                }

            }

        );

        window.addEventListener(

            "festival:friends-changed",

            loadFriends

        );

        window.addEventListener(

            "festival:friends-synchronized",

            refresh

        );

        window.addEventListener(

            "festival:logout",

            () => {

                generation++;

                friends = [];
                loadError = false;

                closeProfile();

                $("rev-friends-dialog")?.close();

                stop();

                renderList();

            }

        );

    }

    /* =====================================
       REFRESH
       ===================================== */

    function refresh() {

        renderList();

        if ($("rev-friend-profile")?.open) {

            renderProfile();

        }

    }

    function setFriends() {

        // Backend is the only source of truth.

        loadFriends();

        return false;

    }

    function setDemoStatus() {

        return false;

    }

    /* =====================================
       INITIALIZATION
       ===================================== */

    function startTimers() {

        clearInterval(refreshTimer);

        refreshTimer = setInterval(

            () => {

                if (
                    document.visibilityState === "visible"
                ) {

                    loadFriends();

                }

            },

            CONFIG.refreshInterval

        );

        loadFriends();

    }

    function initialize() {

        if (initialized) {

            return true;

        }

        if (!window.HackstageAPI) {

            return false;

        }

        if (!createInterface()) {

            return false;

        }

        bindEvents();

        setVisibility(false);

        initialized = true;

        clearInterval(readyTimer);

        startTimers();

        console.log(

            "[FRIENDS] Successfully initialized."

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

                    "[FRIENDS] Initialization timeout."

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

    }

    /* =====================================
       PUBLIC API
       ===================================== */

    window.RevFriends = Object.freeze({

        version: "4.0.0",

        CONFIG,

        getFriends,

        getAvailableFriends,

        getStatus,

        getStatusColor,

        formatLastSeen,

        setFriends,

        setDemoStatus,

        selectFriend,

        setVisibility,

        refresh,

        loadFriends,

        isReady() {

            return initialized;

        },

        getMarkerCount() {

            return 0;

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

            return null;

        }

    });

    console.log(

        "[FRIENDS V4] Script loaded."

    );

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