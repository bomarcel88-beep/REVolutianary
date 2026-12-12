"use strict";

(() => {

    const CONFIG = Object.freeze({

        development: true,

        previewLimit: 3,

        badgesKey: "revolution_badges_v1",

        participantsKey: "revolution_participants_v1"

    });

    const RARITIES = {

        common: {
            color: "#cbd5e1",
            rank: 1
        },

        rare: {
            color: "#60a5fa",
            rank: 2
        },

        epic: {
            color: "#c084fc",
            rank: 3
        },

        legendary: {
            color: "#facc15",
            rank: 4
        }

    };

    let currentFriend = null;

    let currentBadges = [];

    let currentRarity = "all";

    let searchQuery = "";

    let selectedBadgeId = null;

    let initialized = false;

    let observer = null;

    const $ = id => document.getElementById(id);

    /* =====================================
       DEMO BADGES
       ===================================== */

    const DEMO_BADGES = [

        {
            id: "demo-badge-vip",
            name: "VIP Access",
            description: "Exclusive VIP festival access.",
            icon: "crown",
            rarity: "legendary"
        },

        {
            id: "demo-badge-social",
            name: "Social Butterfly",
            description: "Connect with other festival participants.",
            icon: "users",
            rarity: "rare"
        },

        {
            id: "demo-badge-gamer",
            name: "Arcade Master",
            description: "Achieve a high score in REV Arcade.",
            icon: "gamepad-2",
            rarity: "epic"
        },

        {
            id: "demo-badge-popular",
            name: "Crowd Favourite",
            description: "Receive likes from the festival community.",
            icon: "heart",
            rarity: "epic"
        },

        {
            id: "demo-badge-first",
            name: "First Steps",
            description: "Begin your REVOLUTION experience.",
            icon: "footprints",
            rarity: "common"
        },

        {
            id: "demo-badge-night",
            name: "Night Owl",
            description: "Explore the festival after dark.",
            icon: "moon",
            rarity: "rare"
        },

        {
            id: "demo-badge-music",
            name: "Music Lover",
            description: "Discover the festival lineup.",
            icon: "headphones",
            rarity: "rare"
        },

        {
            id: "demo-badge-secret",
            name: "Secret Hunter",
            description: "Discover a hidden festival secret.",
            icon: "key-round",
            rarity: "legendary"
        }

    ];

    const DEMO_ASSIGNMENTS = {

        "demo-1": [0, 1, 2, 3, 4, 5, 6, 7],

        "demo-2": [1, 3, 4, 5, 6],

        "demo-3": [2, 4, 6],

        "demo-4": [3, 4],

        "demo-5": [0, 2, 4, 7],

        "demo-6": [4, 5, 6],

        "demo-7": [4],

        "demo-8": [1, 4],

        "demo-9": [],

        "demo-10": [0, 4, 6]

    };

    /* =====================================
       UTILITIES
       ===================================== */

    function icons() {

        window.lucide?.createIcons();
    }

    function escapeHTML(value) {

        return String(value ?? "")

            .replaceAll("&", "&amp;")
            .replaceAll("<", "&lt;")
            .replaceAll(">", "&gt;")
            .replaceAll('"', "&quot;")
            .replaceAll("'", "&#39;");
    }

    function readStorage(key) {

        try {

            const value = JSON.parse(

                localStorage.getItem(key) || "[]"

            );

            return Array.isArray(value)

                ? value

                : [];

        } catch (error) {

            console.warn(
                "[FRIEND BADGES] Storage error:",
                error
            );

            return [];
        }
    }

    function safeIcon(value) {

        if (
            typeof value === "string" &&
            /^[a-z0-9-]{1,60}$/.test(value)
        ) {

            return value;
        }

        return "award";
    }

    function getRarity(value) {

        return Object.hasOwn(RARITIES, value)

            ? value

            : "common";
    }

    function getColor(badge) {

        if (
            typeof badge.color === "string" &&
            /^#[0-9a-f]{6}$/i.test(badge.color)
        ) {

            return badge.color;
        }

        return RARITIES[
            getRarity(badge.rarity)
        ].color;
    }

    function normalizeBadge(badge, unlock = {}) {

        return {

            id: String(badge.id),

            name: String(
                badge.name || "Achievement"
            ),

            description: String(
                badge.description ||
                "Festival achievement."
            ),

            icon: safeIcon(badge.icon),

            rarity: getRarity(badge.rarity),

            color: getColor(badge),

            unlockedAt: unlock.unlockedAt || null,

            development: Boolean(
                badge.development
            )

        };
    }

    function sortBadges(badges) {

        return [...badges].sort((a, b) => {

            const rarityDifference =

                RARITIES[b.rarity].rank -

                RARITIES[a.rarity].rank;

            if (rarityDifference !== 0) {

                return rarityDifference;
            }

            return a.name.localeCompare(b.name);

        });
    }

    /* =====================================
       ADMIN BADGE INTEGRATION
       ===================================== */

    function getAdminBadges() {

        return readStorage(
            CONFIG.badgesKey
        );
    }

    function getParticipants() {

        return readStorage(
            CONFIG.participantsKey
        );
    }

    function getParticipant(friend) {

        return getParticipants().find(

            participant =>

                String(participant.id) ===
                String(friend.id)

        ) || null;
    }

    function getParticipantBadges(participant) {

        const definitions = getAdminBadges();

        const unlocked = Array.isArray(
            participant.badges
        )

            ? participant.badges

            : [];

        const result = [];

        const usedIds = new Set();

        for (const unlock of unlocked) {

            const badgeId =

                typeof unlock === "string"

                    ? unlock

                    : unlock?.badgeId;

            if (
                !badgeId ||
                usedIds.has(String(badgeId))
            ) {

                continue;
            }

            const definition = definitions.find(

                badge =>

                    String(badge.id) ===
                    String(badgeId)

            );

            if (!definition) continue;

            if (definition.active === false) {

                continue;
            }

            usedIds.add(String(badgeId));

            result.push(

                normalizeBadge(

                    definition,

                    typeof unlock === "object"

                        ? unlock

                        : {}

                )

            );
        }

        return sortBadges(result);
    }

    /* =====================================
       DEMO COLLECTION
       ===================================== */

    function getDemoBadges(friendId) {

        if (!CONFIG.development) {

            return [];
        }

        const assignments =

            DEMO_ASSIGNMENTS[friendId] || [];

        return sortBadges(

            assignments

                .map(index => DEMO_BADGES[index])

                .filter(Boolean)

                .map(badge =>

                    normalizeBadge({

                        ...badge,

                        development: true

                    })

                )

        );
    }

    function getFriendBadges(friend) {

        if (!friend) return [];

        const participant =
            getParticipant(friend);

        if (participant) {

            return getParticipantBadges(
                participant
            );
        }

        return getDemoBadges(friend.id);
    }

    /* =====================================
       DETECT OPEN FRIEND PROFILE
       ===================================== */

    function getOpenFriend() {

        const dialog =
            $("friend-profile-dialog");

        if (!dialog?.open) {

            return null;
        }

        const content =
            $("friend-profile-content");

        if (!content) return null;

        const removeButton =
            content.querySelector(

                '[data-action="remove"][data-user-id]'

            );

        const friendId =
            removeButton?.dataset.userId;

        if (!friendId) return null;

        return window.RevFriendsPage

            ?.getFriends()

            .find(friend =>

                friend.id === friendId

            ) || null;
    }

    /* =====================================
       COMPACT PROFILE BADGES
       ===================================== */

    function renderMiniBadge(badge) {

        return `

            <button
                type="button"
                class="rev-badge-mini"
                data-badge-open="${escapeHTML(badge.id)}"
                data-rarity="${badge.rarity}"
                style="--badge-color:${badge.color}"
                aria-label="${escapeHTML(badge.name)}"
                title="${escapeHTML(badge.name)}">

                <i data-lucide="${badge.icon}"></i>

            </button>

        `;
    }

    function renderPreview(friend) {

        const content =
            $("friend-profile-content");

        if (!content || !friend) return;

        const badges = getFriendBadges(friend);

        const signature = JSON.stringify({

            friendId: friend.id,

            badges

        });

        const existing =
            $("rev-friend-badges");

        if (
            existing?.dataset.signature === signature
        ) {

            return;
        }

        existing?.remove();

        const section =
            document.createElement("section");

        section.id = "rev-friend-badges";

        section.className = "rev-friend-badges";

        section.dataset.signature = signature;

        const preview = badges.slice(

            0,

            CONFIG.previewLimit

        );

        const remaining = Math.max(

            0,

            badges.length - preview.length

        );

        section.innerHTML = `

            <div class="rev-badge-header">

                <div class="rev-badge-heading">

                    <i data-lucide="award"></i>

                    Badges

                </div>

                <span class="rev-badge-count">

                    ${badges.length} unlocked

                </span>

            </div>

            ${badges.length

                ? `

                    <div class="rev-badge-preview">

                        ${preview

                            .map(renderMiniBadge)

                            .join("")

                        }

                        ${remaining > 0

                            ? `

                                <button
                                    type="button"
                                    class="rev-badge-more"
                                    data-badge-open="all"
                                    aria-label="View ${remaining} more badges">

                                    +${remaining}

                                </button>

                            `

                            : ""

                        }

                        <button
                            type="button"
                            class="rev-badge-view-all"
                            data-badge-open="all">

                            View all

                            <i data-lucide="chevron-right"></i>

                        </button>

                    </div>

                `

                : `

                    <p class="rev-badge-empty">

                        No badges unlocked yet.

                    </p>

                `

            }

            ${badges.some(badge => badge.development)

                ? `<p class="rev-badge-demo-note">
                    Demo achievements
                   </p>`

                : ""

            }

        `;

        const hero = content.querySelector(

            ".friend-profile-hero"

        );

        if (hero) {

            hero.insertAdjacentElement(

                "afterend",

                section

            );

        } else {

            content.prepend(section);
        }

        icons();
    }

    /* =====================================
       COLLECTION DIALOG
       ===================================== */

    function createDialog() {

        if ($("rev-badge-dialog")) {

            return;
        }

        const dialog =
            document.createElement("dialog");

        dialog.id = "rev-badge-dialog";

        dialog.className = "rev-badge-dialog";

        dialog.setAttribute(

            "aria-labelledby",

            "rev-badge-dialog-title"

        );

        dialog.innerHTML = `

            <div class="rev-badge-dialog-header">

                <div>

                    <h2 id="rev-badge-dialog-title">

                        Badge collection

                    </h2>

                    <p id="rev-badge-dialog-subtitle"></p>

                </div>

                <button
                    type="button"
                    class="rev-badge-close"
                    id="rev-badge-close"
                    aria-label="Close badge collection">

                    <i data-lucide="x"></i>

                </button>

            </div>

            <div class="rev-badge-search">

                <i data-lucide="search"></i>

                <input
                    type="search"
                    id="rev-badge-search"
                    placeholder="Search badges..."
                    aria-label="Search badges"
                    autocomplete="off">

            </div>

            <div class="rev-badge-filters"
                 aria-label="Badge rarity">

                ${[

                    "all",

                    "common",

                    "rare",

                    "epic",

                    "legendary"

                ].map(rarity => `

                    <button
                        type="button"
                        class="rev-badge-filter ${

                            rarity === "all"

                                ? "active"

                                : ""

                        }"
                        data-badge-rarity="${rarity}"
                        aria-pressed="${rarity === "all"}">

                        ${

                            rarity.charAt(0).toUpperCase() +

                            rarity.slice(1)

                        }

                    </button>

                `).join("")}

            </div>

            <div class="rev-badge-scroll"
                 id="rev-badge-scroll">

                <div class="rev-badge-grid"
                     id="rev-badge-grid"></div>

            </div>

            <div class="rev-badge-detail"
                 id="rev-badge-detail"
                 hidden></div>

        `;

        document.body.appendChild(dialog);

        icons();
    }

    /* =====================================
       FILTER COLLECTION
       ===================================== */

    function getFilteredBadges() {

        const query = searchQuery

            .toLowerCase()

            .trim();

        return currentBadges.filter(badge => {

            const rarityMatches =

                currentRarity === "all" ||

                badge.rarity === currentRarity;

            const searchMatches =

                !query ||

                `${badge.name} ${badge.description}`

                    .toLowerCase()

                    .includes(query);

            return rarityMatches && searchMatches;

        });
    }

    function updateFilters() {

        document.querySelectorAll(

            "[data-badge-rarity]"

        ).forEach(button => {

            const active =

                button.dataset.badgeRarity ===
                currentRarity;

            button.classList.toggle(

                "active",

                active

            );

            button.setAttribute(

                "aria-pressed",

                String(active)

            );

        });
    }

    /* =====================================
       RENDER COLLECTION
       ===================================== */

    function renderCollection() {

        const grid = $("rev-badge-grid");

        const badges = getFilteredBadges();

        if (!badges.length) {

            grid.innerHTML = `

                <p class="rev-badge-no-results">

                    No badges found.

                </p>

            `;

            return;
        }

        grid.innerHTML = badges.map(badge => `

            <button
                type="button"
                class="rev-badge-card ${

                    selectedBadgeId === badge.id

                        ? "selected"

                        : ""

                }"
                data-badge-select="${escapeHTML(badge.id)}"
                data-rarity="${badge.rarity}"
                aria-pressed="${selectedBadgeId === badge.id}"
                style="--badge-color:${badge.color}">

                <i data-lucide="${badge.icon}"></i>

                <strong>

                    ${escapeHTML(badge.name)}

                </strong>

                <span class="rev-badge-rarity">

                    ${badge.rarity}

                </span>

            </button>

        `).join("");

        icons();
    }

    /* =====================================
       BADGE DETAILS
       ===================================== */

    function formatUnlockDate(value) {

        if (!value) return "";

        const date = new Date(value);

        if (!Number.isFinite(date.getTime())) {

            return "";
        }

        return new Intl.DateTimeFormat(

            "en-GB",

            {

                day: "numeric",

                month: "short",

                year: "numeric",

                timeZone: "Europe/Bucharest"

            }

        ).format(date);
    }

    function selectBadge(badgeId) {

        const badge = currentBadges.find(

            item => item.id === badgeId

        );

        if (!badge) return;

        selectedBadgeId = badge.id;

        const detail =
            $("rev-badge-detail");

        const date =
            formatUnlockDate(badge.unlockedAt);

        detail.style.setProperty(

            "--badge-color",

            badge.color

        );

        detail.innerHTML = `

            <div class="rev-badge-detail-title">

                <i data-lucide="${badge.icon}"></i>

                <strong>

                    ${escapeHTML(badge.name)}

                </strong>

                <span class="rev-badge-rarity">

                    ${badge.rarity}

                </span>

            </div>

            <p>

                ${escapeHTML(badge.description)}

            </p>

            ${date

                ? `<small>
                    Unlocked on ${escapeHTML(date)}
                   </small>`

                : ""

            }

            ${badge.development

                ? `<small>
                    Demonstration achievement
                   </small>`

                : ""

            }

        `;

        detail.hidden = false;

        document.querySelectorAll(

            "[data-badge-select]"

        ).forEach(button => {

            const selected =

                button.dataset.badgeSelect ===
                badge.id;

            button.classList.toggle(

                "selected",

                selected

            );

            button.setAttribute(

                "aria-pressed",

                String(selected)

            );

        });

        icons();
    }

    function clearSelection() {

        selectedBadgeId = null;

        $("rev-badge-detail").hidden = true;

        $("rev-badge-detail").innerHTML = "";
    }

    /* =====================================
       OPEN COLLECTION
       ===================================== */

    function openCollection(friend, badgeId = null) {

        if (!friend) return false;

        const allowed = window.RevFriendsPage

            ?.getFriends()

            .some(item => item.id === friend.id);

        if (!allowed) return false;

        currentFriend = friend;

        currentBadges = getFriendBadges(friend);

        currentRarity = "all";

        searchQuery = "";

        $("rev-badge-search").value = "";

        $("rev-badge-dialog-subtitle").textContent =

            `${friend.fullName} · ${currentBadges.length} unlocked`;

        clearSelection();

        updateFilters();

        renderCollection();

        const dialog =
            $("rev-badge-dialog");

        if (!dialog.open) {

            dialog.showModal();
        }

        $("rev-badge-scroll").scrollTop = 0;

        if (badgeId && badgeId !== "all") {

            selectBadge(badgeId);

            const selected = document.querySelector(

                ".rev-badge-card.selected"

            );

            selected?.scrollIntoView({

                block: "nearest",

                behavior: "instant"

            });
        }

        icons();

        return true;
    }

    /* =====================================
       REFRESH PROFILE
       ===================================== */

    function refresh() {

        const friend = getOpenFriend();

        if (!friend) return;

        renderPreview(friend);
    }

    function refreshOpenCollection() {

        const dialog =
            $("rev-badge-dialog");

        if (!dialog?.open || !currentFriend) {

            return;
        }

        const friend = window.RevFriendsPage

            ?.getFriends()

            .find(item =>

                item.id === currentFriend.id

            );

        if (!friend) {

            dialog.close();

            return;
        }

        currentFriend = friend;

        currentBadges = getFriendBadges(friend);

        $("rev-badge-dialog-subtitle").textContent =

            `${friend.fullName} · ${currentBadges.length} unlocked`;

        if (

            selectedBadgeId &&

            !currentBadges.some(

                badge => badge.id === selectedBadgeId

            )

        ) {

            clearSelection();
        }

        renderCollection();

        if (selectedBadgeId) {

            selectBadge(selectedBadgeId);
        }
    }

    /* =====================================
       EVENTS
       ===================================== */

    function bindEvents() {

        document.addEventListener(

            "click",

            event => {

                const openButton = event.target.closest(

                    "[data-badge-open]"

                );

                if (openButton) {

                    const friend = getOpenFriend();

                    if (friend) {

                        openCollection(

                            friend,

                            openButton.dataset.badgeOpen

                        );
                    }

                    return;
                }

                const rarityButton = event.target.closest(

                    "[data-badge-rarity]"

                );

                if (rarityButton) {

                    currentRarity =

                        rarityButton.dataset.badgeRarity;

                    clearSelection();

                    updateFilters();

                    renderCollection();

                    $("rev-badge-scroll").scrollTop = 0;

                    return;
                }

                const badgeButton = event.target.closest(

                    "[data-badge-select]"

                );

                if (badgeButton) {

                    selectBadge(

                        badgeButton.dataset.badgeSelect

                    );
                }

            }

        );

        $("rev-badge-close").addEventListener(

            "click",

            () => {

                $("rev-badge-dialog").close();

            }

        );

        $("rev-badge-search").addEventListener(

            "input",

            event => {

                searchQuery = event.target.value;

                clearSelection();

                renderCollection();

                $("rev-badge-scroll").scrollTop = 0;

            }

        );

        $("rev-badge-dialog").addEventListener(

            "close",

            () => {

                currentFriend = null;

                currentBadges = [];

                selectedBadgeId = null;

            }

        );

        $("friend-profile-dialog").addEventListener(

            "close",

            () => {

                const collection =
                    $("rev-badge-dialog");

                if (collection?.open) {

                    collection.close();
                }

            }

        );

        window.addEventListener(

            "storage",

            event => {

                if (

                    event.key === CONFIG.badgesKey ||

                    event.key === CONFIG.participantsKey ||

                    event.key === null

                ) {

                    refresh();

                    refreshOpenCollection();
                }

            }

        );

        for (const eventName of [

            "festival:badges-changed",

            "festival:participants-changed",

            "festival:friends-changed"

        ]) {

            window.addEventListener(

                eventName,

                () => {

                    refresh();

                    refreshOpenCollection();

                }

            );
        }
    }

    /* =====================================
       OBSERVE EXISTING FRIEND PROFILE
       ===================================== */

    function observeProfile() {

        const dialog =
            $("friend-profile-dialog");

        const content =
            $("friend-profile-content");

        if (!dialog || !content) return;

        observer = new MutationObserver(() => {

            refresh();

        });

        observer.observe(dialog, {

            attributes: true,

            attributeFilter: ["open"]

        });

        observer.observe(content, {

            childList: true

        });
    }

    /* =====================================
       INITIALIZATION
       ===================================== */

    function initialize() {

        if (initialized) return;

        if (

            !$("friend-profile-dialog") ||

            !$("friend-profile-content") ||

            !window.RevFriendsPage

        ) {

            console.error(

                "[FRIEND BADGES] Friends module not found."

            );

            return;
        }

        createDialog();

        bindEvents();

        observeProfile();

        initialized = true;

        refresh();

        console.log(

            "[FRIEND BADGES] Successfully initialized."

        );
    }

    /* =====================================
       PUBLIC API
       ===================================== */

    window.RevFriendBadges = Object.freeze({

        version: "1.0.0",

        CONFIG,

        getFriendBadges,

        openCollection,

        refresh,

        isReady() {

            return initialized;
        }

    });

    if (document.readyState === "loading") {

        document.addEventListener(

            "DOMContentLoaded",

            initialize,

            { once: true }

        );

    } else {

        initialize();
    }

})();