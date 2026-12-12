
"use strict";

const Badges = (() => {

    const STORAGE_KEY = "revolution_badges_v1";

    const PARTICIPANTS_KEY =
        "revolution_participants_v1";

    const RARITIES = {

        common: {
            label: "Common",
            color: "#a1a1aa"
        },

        rare: {
            label: "Rare",
            color: "#60a5fa"
        },

        epic: {
            label: "Epic",
            color: "#c084fc"
        },

        legendary: {
            label: "Legendary",
            color: "#fbbf24"
        }

    };

    const CONDITIONS = {

        friends: {
            label: "Number of friends",
            icon: "users",
            numeric: true
        },

        likes: {
            label: "Received likes",
            icon: "heart",
            numeric: true
        },

        posts: {
            label: "Published photos",
            icon: "camera",
            numeric: true
        },

        game_score: {
            label: "Game highscore",
            icon: "gamepad-2",
            numeric: true
        },

        vip: {
            label: "VIP ticket",
            icon: "crown",
            numeric: false
        },

        secret_code: {
            label: "Secret code",
            icon: "fingerprint",
            numeric: false
        },

        manual: {
            label: "Manual award",
            icon: "award",
            numeric: false
        }

    };

    const ICONS = [

        "award",
        "trophy",
        "crown",
        "star",
        "heart",
        "users",
        "camera",
        "music",
        "headphones",
        "zap",
        "flame",
        "gem",
        "gamepad-2",
        "fingerprint",
        "compass",
        "rocket",
        "target",
        "sparkles",
        "shield",
        "medal",
        "mic-vocal",
        "ticket",
        "moon",
        "sun"

    ];

    const COLORS = [

        "#a1a1aa",
        "#60a5fa",
        "#c084fc",
        "#fbbf24",
        "#4ade80",
        "#fb7185",
        "#fb923c",
        "#22d3ee",
        "#e879f9",
        "#ffffff"

    ];

    let badges = [];
    let apiParticipants = [];

    let section = null;
    let modal = null;
    let awardModal = null;

    let editingId = null;
    let awardingId = null;

    let selectedIcon = "award";
    let selectedColor = "#c084fc";

    let searchQuery = "";
    let activeFilter = "all";
    let rarityFilter = "all";

    // =====================================
    // HELPERS
    // =====================================

    function el(id) {
        return document.getElementById(id);
    }

    function icons() {
        if (window.lucide) {
            lucide.createIcons();
        }
    }

    function notify(message) {
        if (typeof showToast === "function") {
            showToast(message);
        }
    }

    function activity(message) {
        if (typeof logActivity === "function") {
            logActivity(message);
        }
    }

    function escapeHTML(value) {

        return String(value ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");

    }

    function generateId() {

        return globalThis.crypto?.randomUUID?.() ||

            `badge-${Date.now()}-${
                Math.random().toString(36).slice(2)
            }`;

    }

    // =====================================
    // STORAGE
    // =====================================

    function loadBadges() {
        return badges.map(badge => ({ ...badge }));
    }

    function fromApiBadge(row) {
        const rules = row.rules || {};
        return {
            ...row,
            id: String(row.id),
            rarity: String(row.rarity || "COMMON").toLowerCase(),
            condition: row.condition || rules.condition || "manual",
            target: Number.isSafeInteger(Number(row.target ?? rules.target)) ? Number(row.target ?? rules.target) : 1,
            secretCode: row.secretCode || rules.secretCode || "",
            secret: row.secret === true || rules.secret === true,
            vipOnly: row.vipOnly === true || rules.vipOnly === true,
            active: row.is_active !== false,
            color: COLORS.includes(row.color) ? row.color : "#c084fc"
        };
    }

    async function commitBadges(nextBadges) {
        try {
            badges = await window.HackstageAPI.syncCollection({
                current: badges,
                next: nextBadges,
                createPath: "/api/v1/admin/badges",
                updatePath: badge => `/api/v1/admin/badges/${badge.id}`,
                deletePath: badge => `/api/v1/admin/badges/${badge.id}`,
                toPayload: badge => ({
                    name: badge.name,
                    description: badge.description,
                    icon: badge.icon,
                    category: badge.condition,
                    rarity: String(badge.rarity).toUpperCase(),
                    // This editor does not expose a points control; preserve
                    // the API value instead of resetting edited badges to 0.
                    points: Number.isSafeInteger(Number(badge.points))
                        ? Number(badge.points)
                        : 0,
                    is_active: badge.active !== false,
                    color: badge.color,
                    condition: badge.condition,
                    target: badge.target,
                    secretCode: badge.secretCode || "",
                    secret: badge.secret === true,
                    vipOnly: badge.vipOnly === true,
                    rules: {
                        condition: badge.condition,
                        target: badge.target,
                        secretCode: badge.secretCode || "",
                        secret: badge.secret === true,
                        vipOnly: badge.vipOnly === true
                    }
                }),
                fromResponse: response => fromApiBadge(response)
            });
            window.dispatchEvent(new CustomEvent("festival:badges-changed"));
            return true;
        } catch (error) {
            console.error(error);
            notify(`Could not save badges: ${error.message}`);
            return false;
        }
    }

    function getBadges() {

        return JSON.parse(
            JSON.stringify(badges)
        );

    }

    function getBadge(id) {

        return badges.find(
            badge => badge.id === id
        );

    }

    function getPublicBadges() {

        return getBadges()
            .filter(badge => badge.active)
            .map(badge => ({

                id: badge.id,

                name: badge.secret
                    ? "Mystery badge"
                    : badge.name,

                description: badge.secret
                    ? "Discover how to unlock this badge."
                    : badge.description,

                icon: badge.secret
                    ? "fingerprint"
                    : badge.icon,

                color: badge.color,

                rarity: badge.rarity,

                secret: badge.secret,

                vipOnly: badge.vipOnly,

                condition: badge.secret
                    ? null
                    : badge.condition,

                target: badge.secret
                    ? null
                    : badge.target

            }));

    }

    // =====================================
    // PARTICIPANTS INTEGRATION
    // =====================================

    function loadParticipantRecords() {
        return apiParticipants.map(user => ({ ...user }));

    }

    function getParticipants() {

        try {

            return loadParticipantRecords()
                .filter(user =>

                    user &&
                    typeof user.id === "string" &&
                    typeof user.username === "string" &&
                    user.role !== "admin"

                ).map(user => ({
                    ...user,
                    fullName: user.full_name || user.fullName || user.username,
                    ticket: user.ticket || "standard",
                    status: user.status || "active",
                    badges: Array.isArray(user.badges) ? user.badges : []
                }));

        } catch (error) {

            console.error(error);

            return [];

        }

    }

    function hasBadge(user, badgeId) {

        if (!Array.isArray(user.badges)) {
            return false;
        }

        return user.badges.some(item =>

            item === badgeId ||

            (
                item &&
                typeof item === "object" &&
                item.badgeId === badgeId
            )

        );

    }

    function getUnlockedCount(badgeId) {

        return getParticipants().filter(user =>

            hasBadge(user, badgeId)

        ).length;

    }

    function getEligibleParticipants(badge) {

        return getParticipants().filter(user =>

            user.status !== "suspended" &&

            (
                !badge.vipOnly ||
                user.ticket === "vip"
            ) &&

            !hasBadge(user, badge.id)

        );

    }

    // =====================================
    // CREATE SECTION
    // =====================================

    function createSection() {

        section = document.createElement("section");

        section.id = "badges-content";

        section.hidden = true;

        section.innerHTML = `

            <div class="badges-stats">

                <article class="badge-stat">

                    <div class="badge-stat-icon">
                        <i data-lucide="award"></i>
                    </div>

                    <div class="badge-stat-info">
                        <span>Total badges</span>
                        <strong id="badges-total">0</strong>
                    </div>

                </article>

                <article class="badge-stat">

                    <div class="badge-stat-icon green">
                        <i data-lucide="check-circle"></i>
                    </div>

                    <div class="badge-stat-info">
                        <span>Active badges</span>
                        <strong id="badges-active">0</strong>
                    </div>

                </article>

                <article class="badge-stat">

                    <div class="badge-stat-icon">
                        <i data-lucide="fingerprint"></i>
                    </div>

                    <div class="badge-stat-info">
                        <span>Secret badges</span>
                        <strong id="badges-secret">0</strong>
                    </div>

                </article>

                <article class="badge-stat">

                    <div class="badge-stat-icon gold">
                        <i data-lucide="trophy"></i>
                    </div>

                    <div class="badge-stat-info">
                        <span>Total unlocks</span>
                        <strong id="badges-unlocks">0</strong>
                    </div>

                </article>

            </div>

            <div class="badges-toolbar">

                <div class="badges-search">

                    <i data-lucide="search"></i>

                    <input
                        type="search"
                        id="badges-search"
                        placeholder="Search badges..."
                        aria-label="Search badges"
                    >

                </div>

                <div class="badges-toolbar-actions">

                    <select
                        class="badges-select"
                        id="badges-rarity-filter"
                        aria-label="Filter by rarity"
                    >

                        <option value="all">
                            All rarities
                        </option>

                        <option value="common">Common</option>
                        <option value="rare">Rare</option>
                        <option value="epic">Epic</option>
                        <option value="legendary">Legendary</option>

                    </select>

                    <button
                        type="button"
                        class="primary-button"
                        id="badges-create"
                    >

                        <i data-lucide="plus"></i>
                        Create badge

                    </button>

                </div>

            </div>

            <div class="badges-filters">

                <button
                    class="badges-filter active"
                    data-badge-filter="all"
                    aria-pressed="true"
                >
                    All badges
                </button>

                <button
                    class="badges-filter"
                    data-badge-filter="active"
                    aria-pressed="false"
                >
                    Active
                </button>

                <button
                    class="badges-filter"
                    data-badge-filter="inactive"
                    aria-pressed="false"
                >
                    Inactive
                </button>

                <button
                    class="badges-filter"
                    data-badge-filter="secret"
                    aria-pressed="false"
                >
                    Secret
                </button>

                <button
                    class="badges-filter"
                    data-badge-filter="vip"
                    aria-pressed="false"
                >
                    VIP exclusive
                </button>

            </div>

            <div
                class="badges-grid"
                id="badges-grid"
            ></div>

            <div
                class="badges-empty"
                id="badges-empty"
            >

                <div class="badges-empty-icon">
                    <i data-lucide="award"></i>
                </div>

                <h3 id="badges-empty-title">
                    No badges yet
                </h3>

                <p id="badges-empty-description">
                    Create achievements and reward
                    your festival community.
                </p>

                <button
                    class="primary-button"
                    id="badges-empty-create"
                    type="button"
                >

                    <i data-lucide="plus"></i>
                    Create first badge

                </button>

            </div>

        `;

        const placeholder = el("module-content");

        if (placeholder) {

            placeholder.before(section);

        } else {

            document.querySelector(".main-content")
                .appendChild(section);

        }

    }

    // =====================================
    // CREATE MODALS
    // =====================================

    function createModals() {

        modal = document.createElement("dialog");

        modal.id = "badge-modal";

        modal.className = "badge-modal";

        modal.setAttribute(
            "aria-labelledby",
            "badge-modal-title"
        );

        modal.innerHTML = `

            <div class="badge-modal-header">

                <h2 id="badge-modal-title">
                    Create badge
                </h2>

                <button
                    class="icon-button"
                    id="badge-modal-close"
                    type="button"
                    aria-label="Close"
                >
                    <i data-lucide="x"></i>
                </button>

            </div>

            <form id="badge-form">

                <div class="badge-modal-body">

                    <div class="badge-editor-preview">

                        <div
                            class="badge-emblem"
                            id="badge-preview-emblem"
                            style="--badge-color: #c084fc"
                        >
                            <i data-lucide="award"></i>
                        </div>

                        <h3 id="badge-preview-name">
                            New badge
                        </h3>

                        <span
                            class="badge-rarity"
                            id="badge-preview-rarity"
                            style="--rarity-color: #c084fc"
                        >
                            Epic
                        </span>

                    </div>

                    <div class="badge-form-field">

                        <label for="badge-name">
                            Badge name
                        </label>

                        <input
                            id="badge-name"
                            type="text"
                            maxlength="60"
                            placeholder="e.g. Festival Star"
                            required
                        >

                    </div>

                    <div class="badge-form-field">

                        <label for="badge-description">
                            Description
                        </label>

                        <textarea
                            id="badge-description"
                            maxlength="300"
                            placeholder="Describe this achievement..."
                            required
                        ></textarea>

                    </div>

                    <div class="badge-form-field">

                        <label>Badge icon</label>

                        <div
                            class="badge-icon-picker"
                            id="badge-icon-picker"
                        ></div>

                    </div>

                    <div class="badge-form-field">

                        <label>Badge color</label>

                        <div
                            class="badge-color-picker"
                            id="badge-color-picker"
                        ></div>

                    </div>

                    <div class="badge-form-row">

                        <div class="badge-form-field">

                            <label for="badge-rarity">
                                Rarity
                            </label>

                            <select id="badge-rarity">

                                <option value="common">
                                    Common
                                </option>

                                <option value="rare">
                                    Rare
                                </option>

                                <option value="epic">
                                    Epic
                                </option>

                                <option value="legendary">
                                    Legendary
                                </option>

                            </select>

                        </div>

                        <div class="badge-form-field">

                            <label for="badge-condition">
                                Unlock condition
                            </label>

                            <select id="badge-condition">

                                ${Object.entries(CONDITIONS)
                                    .map(([value, condition]) => `

                                        <option value="${value}">
                                            ${condition.label}
                                        </option>

                                    `).join("")}

                            </select>

                        </div>

                    </div>

                    <div
                        class="badge-form-field"
                        id="badge-target-field"
                    >

                        <label for="badge-target">
                            Required amount
                        </label>

                        <input
                            id="badge-target"
                            type="number"
                            min="1"
                            max="1000000000"
                            step="1"
                            value="10"
                            inputmode="numeric"
                        >

                        <small>
                            The minimum value required
                            to unlock this badge.
                        </small>

                    </div>

                    <div
                        class="badge-form-field"
                        id="badge-code-field"
                        hidden
                    >

                        <label for="badge-code">
                            Secret unlock code
                        </label>

                        <input
                            id="badge-code"
                            type="text"
                            maxlength="50"
                            placeholder="e.g. REVOLUTION2026"
                            autocomplete="off"
                        >

                        <small>
                            Configure a code that can later
                            be distributed through announcements.
                            Server validation is required.
                        </small>

                    </div>

                    <label class="badge-checkbox-row">

                        <input
                            type="checkbox"
                            id="badge-secret"
                        >

                        <span class="badge-checkbox-info">

                            <strong>Secret badge</strong>

                            <small>
                                Hide the badge identity and
                                unlock condition until discovered.
                            </small>

                        </span>

                    </label>

                    <label class="badge-checkbox-row">

                        <input
                            type="checkbox"
                            id="badge-vip"
                        >

                        <span class="badge-checkbox-info">

                            <strong>VIP exclusive</strong>

                            <small>
                                Only participants with VIP
                                tickets can unlock this badge.
                            </small>

                        </span>

                    </label>

                    <label class="badge-checkbox-row">

                        <input
                            type="checkbox"
                            id="badge-active"
                            checked
                        >

                        <span class="badge-checkbox-info">

                            <strong>Active badge</strong>

                            <small>
                                Allow participants to discover
                                and unlock this achievement.
                            </small>

                        </span>

                    </label>

                    <div
                        class="badge-form-error"
                        id="badge-form-error"
                        role="alert"
                        hidden
                    ></div>

                </div>

                <div class="badge-modal-footer">

                    <button
                        class="secondary-button"
                        id="badge-modal-cancel"
                        type="button"
                    >
                        Cancel
                    </button>

                    <button
                        class="primary-button"
                        type="submit"
                    >

                        <i data-lucide="check"></i>
                        Save badge

                    </button>

                </div>

            </form>

        `;

        awardModal = document.createElement("dialog");

        awardModal.id = "badge-award-modal";

        awardModal.className =
            "badge-modal badge-award-modal";

        awardModal.setAttribute(
            "aria-labelledby",
            "badge-award-title"
        );

        awardModal.innerHTML = `

            <div class="badge-modal-header">

                <h2 id="badge-award-title">
                    Award badge
                </h2>

                <button
                    class="icon-button"
                    id="badge-award-close"
                    type="button"
                    aria-label="Close"
                >
                    <i data-lucide="x"></i>
                </button>

            </div>

            <form id="badge-award-form">

                <div class="badge-modal-body">

                    <p
                        class="badge-award-description"
                        id="badge-award-description"
                    ></p>

                    <div class="badge-form-field">

                        <label for="badge-award-user">
                            Participant
                        </label>

                        <select
                            id="badge-award-user"
                            required
                        ></select>

                    </div>

                    <div
                        class="badge-form-error"
                        id="badge-award-error"
                        role="alert"
                        hidden
                    ></div>

                </div>

                <div class="badge-modal-footer">

                    <button
                        class="secondary-button"
                        id="badge-award-cancel"
                        type="button"
                    >
                        Cancel
                    </button>

                    <button
                        class="primary-button"
                        id="badge-award-submit"
                        type="submit"
                    >

                        <i data-lucide="award"></i>
                        Award badge

                    </button>

                </div>

            </form>

        `;

        document.body.append(modal, awardModal);

    }

    // =====================================
    // STATISTICS
    // =====================================

    function updateStats() {

        if (!section) return;

        el("badges-total").textContent =
            badges.length;

        el("badges-active").textContent =
            badges.filter(badge => badge.active).length;

        el("badges-secret").textContent =
            badges.filter(badge => badge.secret).length;

        el("badges-unlocks").textContent =
            badges.reduce((total, badge) =>

                total + getUnlockedCount(badge.id),

                0

            );

    }

    // =====================================
    // FILTERS
    // =====================================

    function getFilteredBadges() {

        const query = searchQuery.trim().toLowerCase();

        return badges.filter(badge => {

            const searchable = [

                badge.name,

                badge.description,

                CONDITIONS[badge.condition].label

            ].join(" ").toLowerCase();

            if (!searchable.includes(query)) {
                return false;
            }

            if (
                rarityFilter !== "all" &&
                badge.rarity !== rarityFilter
            ) {
                return false;
            }

            switch (activeFilter) {

                case "active":
                    return badge.active;

                case "inactive":
                    return !badge.active;

                case "secret":
                    return badge.secret;

                case "vip":
                    return badge.vipOnly;

                default:
                    return true;

            }

        }).sort((a, b) =>

            (b.createdAt || 0) -
            (a.createdAt || 0)

        );

    }

    // =====================================
    // CONDITION LABELS
    // =====================================

    function getConditionText(badge) {

        switch (badge.condition) {

            case "friends":
                return `Add ${badge.target} friends`;

            case "likes":
                return `Receive ${badge.target} likes`;

            case "posts":
                return `Publish ${badge.target} photos`;

            case "game_score":
                return `Reach ${badge.target} points`;

            case "vip":
                return "Own a VIP ticket";

            case "secret_code":
                return "Redeem a secret code";

            case "manual":
                return "Awarded by an administrator";

            default:
                return "Unknown condition";

        }

    }

    // =====================================
    // BADGE CARDS
    // =====================================

    function createCard(badge) {

        const id = escapeHTML(badge.id);

        const rarity = RARITIES[badge.rarity];

        return `

            <article
                class="badge-card ${
                    badge.active ? "" : "inactive"
                }"
            >

                <div class="badge-card-top">

                    <span
                        class="badge-rarity"
                        style="--rarity-color: ${rarity.color}"
                    >
                        ${rarity.label}
                    </span>

                    <span
                        class="badge-state ${
                            badge.active ? "active" : ""
                        }"
                    >

                        <span class="badge-state-dot"></span>

                        ${badge.active ? "Active" : "Inactive"}

                    </span>

                </div>

                <div class="badge-card-hero">

                    <div
                        class="badge-emblem"
                        style="--badge-color: ${badge.color}"
                    >

                        <i data-lucide="${badge.icon}"></i>

                    </div>

                    <h3>
                        ${escapeHTML(badge.name)}
                    </h3>

                    <p>
                        ${escapeHTML(badge.description)}
                    </p>

                    <div class="badge-card-tags">

                        ${badge.secret ? `

                            <span class="badge-tag">
                                <i data-lucide="eye-off"></i>
                                Secret
                            </span>

                        ` : ""}

                        ${badge.vipOnly ? `

                            <span class="badge-tag vip">
                                <i data-lucide="crown"></i>
                                VIP exclusive
                            </span>

                        ` : ""}

                    </div>

                </div>

                <div class="badge-condition">

                    <div class="badge-condition-icon">

                        <i data-lucide="${
                            CONDITIONS[badge.condition].icon
                        }"></i>

                    </div>

                    <div class="badge-condition-info">

                        <span>Unlock condition</span>

                        <strong>
                            ${escapeHTML(getConditionText(badge))}
                        </strong>

                    </div>

                </div>

                <div class="badge-card-footer">

                    <span class="badge-unlocked-count">

                        <i data-lucide="users"></i>

                        ${getUnlockedCount(badge.id)} unlocked

                    </span>

                    <div class="badge-card-actions">

                        <button
                            type="button"
                            class="badge-action"
                            data-badge-action="award"
                            data-badge-id="${id}"
                            title="Award badge"
                            aria-label="Award badge"
                            ${badge.active ? "" : "disabled"}
                        >

                            <i data-lucide="gift"></i>

                        </button>

                        <button
                            type="button"
                            class="badge-action"
                            data-badge-action="edit"
                            data-badge-id="${id}"
                            title="Edit badge"
                            aria-label="Edit badge"
                        >

                            <i data-lucide="pencil"></i>

                        </button>

                        <button
                            type="button"
                            class="badge-action"
                            data-badge-action="toggle"
                            data-badge-id="${id}"
                            title="${
                                badge.active
                                    ? "Deactivate"
                                    : "Activate"
                            }"
                            aria-label="${
                                badge.active
                                    ? "Deactivate badge"
                                    : "Activate badge"
                            }"
                        >

                            <i data-lucide="${
                                badge.active
                                    ? "eye-off"
                                    : "eye"
                            }"></i>

                        </button>

                        <button
                            type="button"
                            class="badge-action danger"
                            data-badge-action="delete"
                            data-badge-id="${id}"
                            title="Delete badge"
                            aria-label="Delete badge"
                        >

                            <i data-lucide="trash-2"></i>

                        </button>

                    </div>

                </div>

            </article>

        `;

    }

    function renderBadges() {

        if (!section) return;

        const filtered = getFilteredBadges();

        el("badges-grid").innerHTML =
            filtered.map(createCard).join("");

        el("badges-grid").hidden =
            filtered.length === 0;

        el("badges-empty").hidden =
            filtered.length !== 0;

        if (!filtered.length) {

            el("badges-empty-title").textContent =
                badges.length
                    ? "No matching badges"
                    : "No badges yet";

            el("badges-empty-description").textContent =
                badges.length
                    ? "Try changing your search or filters."
                    : "Create achievements and reward your festival community.";

            el("badges-empty-create").hidden =
                badges.length > 0;

        }

        icons();

    }

    function renderAll() {

        updateStats();

        renderBadges();

    }

    // =====================================
    // EDITOR PICKERS
    // =====================================

    function renderIconPicker() {

        el("badge-icon-picker").innerHTML =

            ICONS.map(icon => `

                <button
                    type="button"
                    class="badge-icon-option ${
                        icon === selectedIcon
                            ? "selected"
                            : ""
                    }"
                    data-badge-icon="${icon}"
                    title="${icon}"
                    aria-label="${icon}"
                    aria-pressed="${
                        icon === selectedIcon
                    }"
                >

                    <i data-lucide="${icon}"></i>

                </button>

            `).join("");

        icons();

    }

    function renderColorPicker() {

        el("badge-color-picker").innerHTML =

            COLORS.map(color => `

                <button
                    type="button"
                    class="badge-color-option ${
                        color === selectedColor
                            ? "selected"
                            : ""
                    }"
                    data-badge-color="${color}"
                    style="--option-color: ${color}"
                    title="${color}"
                    aria-label="Color ${color}"
                    aria-pressed="${
                        color === selectedColor
                    }"
                ></button>

            `).join("");

    }

    function updatePreview() {

        const rarity =
            RARITIES[el("badge-rarity").value];

        const emblem = el("badge-preview-emblem");

        emblem.style.setProperty(
            "--badge-color",
            selectedColor
        );

        emblem.innerHTML = `
            <i data-lucide="${selectedIcon}"></i>
        `;

        el("badge-preview-name").textContent =
            el("badge-name").value.trim() ||
            "New badge";

        const rarityElement =
            el("badge-preview-rarity");

        rarityElement.textContent =
            rarity.label;

        rarityElement.style.setProperty(
            "--rarity-color",
            rarity.color
        );

        icons();

    }

    function updateConditionFields() {

        const condition =
            el("badge-condition").value;

        const numeric =
            CONDITIONS[condition].numeric;

        const secretCode =
            condition === "secret_code";

        el("badge-target-field").hidden =
            !numeric;

        el("badge-target").required =
            numeric;

        el("badge-target").disabled =
            !numeric;

        el("badge-code-field").hidden =
            !secretCode;

        el("badge-code").required =
            secretCode;

        el("badge-code").disabled =
            !secretCode;

        if (condition === "vip") {

            el("badge-vip").checked = true;

        }

        el("badge-vip").disabled =
            condition === "vip";

    }

    function showFormError(message) {

        const error = el("badge-form-error");

        error.textContent = message;

        error.hidden = false;

    }

    function clearFormError() {

        el("badge-form-error").hidden = true;

        el("badge-form-error").textContent = "";

    }

    // =====================================
    // OPEN EDITOR
    // =====================================

    function openEditor(badge = null) {

        editingId = badge?.id || null;

        selectedIcon =
            badge?.icon || "award";

        selectedColor =
            badge?.color || "#c084fc";

        el("badge-form").reset();

        el("badge-modal-title").textContent =
            badge ? "Edit badge" : "Create badge";

        el("badge-name").value =
            badge?.name || "";

        el("badge-description").value =
            badge?.description || "";

        el("badge-rarity").value =
            badge?.rarity || "epic";

        el("badge-condition").value =
            badge?.condition || "friends";

        el("badge-target").value =
            badge?.target || 10;

        el("badge-code").value =
            badge?.secretCode || "";

        el("badge-secret").checked =
            badge?.secret === true;

        el("badge-vip").checked =
            badge?.vipOnly === true;

        el("badge-active").checked =
            badge?.active !== false;

        clearFormError();

        renderIconPicker();

        renderColorPicker();

        updateConditionFields();

        updatePreview();

        if (!modal.open) {

            modal.showModal();

        }

        el("badge-name").focus();

    }

    function closeEditor() {

        if (modal?.open) {
            modal.close();
        }

        editingId = null;

    }

    // =====================================
    // SAVE BADGE
    // =====================================

    async function saveBadge(event) {

        event.preventDefault();

        clearFormError();

        badges = loadBadges();

        const name =
            el("badge-name").value.trim();

        const description =
            el("badge-description").value.trim();

        const rarity =
            el("badge-rarity").value;

        const condition =
            el("badge-condition").value;

        const target =
            Number(el("badge-target").value);

        const secretCode =
            el("badge-code").value.trim();

        if (
            !name ||
            !description ||
            name.length > 60 ||
            description.length > 300
        ) {

            showFormError(
                "Enter a valid badge name and description."
            );

            return;

        }

        if (
            !Object.hasOwn(RARITIES, rarity) ||
            !Object.hasOwn(CONDITIONS, condition)
        ) {

            showFormError(
                "Invalid badge configuration."
            );

            return;

        }

        if (
            CONDITIONS[condition].numeric &&
            (
                !Number.isSafeInteger(target) ||
                target < 1 ||
                target > 1000000000
            )
        ) {

            showFormError(
                "Enter a valid required amount."
            );

            return;

        }

        if (
            condition === "secret_code" &&
            (
                !secretCode ||
                secretCode.length > 50
            )
        ) {

            showFormError(
                "Enter a valid secret unlock code."
            );

            return;

        }

        const duplicate = badges.some(badge =>

            badge.id !== editingId &&

            badge.name.trim().toLowerCase() ===
            name.toLowerCase()

        );

        if (duplicate) {

            showFormError(
                "A badge with this name already exists."
            );

            return;

        }

        const existing = editingId

            ? getBadge(editingId)

            : null;

        if (editingId && !existing) {

            showFormError(
                "This badge no longer exists."
            );

            return;

        }

        const badge = {

            id: existing?.id || generateId(),

            name,

            description,

            icon: selectedIcon,

            color: selectedColor,

            rarity,

            condition,

            target: CONDITIONS[condition].numeric
                ? target
                : 1,

            secretCode: condition === "secret_code"
                ? secretCode
                : "",

            secret: el("badge-secret").checked,

            vipOnly:
                condition === "vip" ||
                el("badge-vip").checked,

            active: el("badge-active").checked,

            createdAt:
                existing?.createdAt || Date.now(),

            updatedAt: Date.now()

        };

        const nextBadges = existing

            ? badges.map(item =>

                item.id === existing.id
                    ? badge
                    : item

            )

            : [...badges, badge];

        if (!await commitBadges(nextBadges)) {

            showFormError(
                "Could not save badge. Check browser storage."
            );

            return;

        }

        closeEditor();

        resetFilters();

        renderAll();

        const message = existing

            ? `Updated badge: ${name}`

            : `Created badge: ${name}`;

        activity(message);

        notify(message);

    }

    function resetFilters() {

        searchQuery = "";

        activeFilter = "all";

        rarityFilter = "all";

        el("badges-search").value = "";

        el("badges-rarity-filter").value = "all";

        section.querySelectorAll(
            "[data-badge-filter]"
        ).forEach(button => {

            const active =
                button.dataset.badgeFilter === "all";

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

    // =====================================
    // ACTIVATE / DEACTIVATE
    // =====================================

    async function toggleBadge(id) {

        badges = loadBadges();

        const badge = getBadge(id);

        if (!badge) return;

        const active = !badge.active;

        const nextBadges = badges.map(item =>

            item.id === id

                ? {
                    ...item,
                    active,
                    updatedAt: Date.now()
                }

                : item

        );

        if (!await commitBadges(nextBadges)) return;

        renderAll();

        const message = active

            ? `Activated badge: ${badge.name}`

            : `Deactivated badge: ${badge.name}`;

        activity(message);

        notify(message);

    }

    // =====================================
    // DELETE BADGE
    // =====================================

    async function deleteBadge(id) {

        badges = loadBadges();

        const badge = getBadge(id);

        if (!badge) return;

        const unlocked = getUnlockedCount(id);

        if (unlocked > 0) {

            notify(
                "This badge has already been awarded. Deactivate it instead."
            );

            return;

        }

        const confirmed = window.confirm(

            `Permanently delete "${badge.name}"?`

        );

        if (!confirmed) return;

        const nextBadges = badges.filter(
            item => item.id !== id
        );

        if (!await commitBadges(nextBadges)) return;

        renderAll();

        activity(`Deleted badge: ${badge.name}`);

        notify("Badge deleted.");

    }

    // =====================================
    // MANUAL AWARD
    // =====================================

    function openAwardModal(id) {

        badges = loadBadges();

        const badge = getBadge(id);

        if (!badge || !badge.active) {

            notify("This badge is not active.");

            return;

        }

        awardingId = id;

        const eligible =
            getEligibleParticipants(badge);

        const select = el("badge-award-user");

        el("badge-award-description").textContent =
            `Award "${badge.name}" directly to a participant.`;

        select.innerHTML = "";

        const placeholder =
            document.createElement("option");

        placeholder.value = "";

        placeholder.textContent = eligible.length

            ? "Select participant"

            : "No eligible participants";

        select.appendChild(placeholder);

        eligible.forEach(user => {

            const option =
                document.createElement("option");

            option.value = user.id;

            option.textContent =
                `${user.fullName || user.username} (@${user.username})`;

            select.appendChild(option);

        });

        select.disabled =
            eligible.length === 0;

        el("badge-award-submit").disabled =
            eligible.length === 0;

        const error = el("badge-award-error");

        error.hidden = eligible.length > 0;

        error.textContent = eligible.length

            ? ""

            : "There are no eligible participants. The account may already own this badge or not meet its VIP requirement.";

        if (!awardModal.open) {

            awardModal.showModal();

        }

        icons();

    }

    function closeAwardModal() {

        if (awardModal?.open) {

            awardModal.close();

        }

        awardingId = null;

    }

    async function awardBadge(event) {

        event.preventDefault();

        badges = loadBadges();

        const badge = getBadge(awardingId);

        const userId =
            el("badge-award-user").value;

        const error = el("badge-award-error");

        function fail(message) {

            error.textContent = message;

            error.hidden = false;

        }

        if (!badge || !badge.active) {

            fail("This badge is no longer active.");

            return;

        }

        try {

            const records =
                loadParticipantRecords();

            const user = records.find(item =>

                item &&
                item.id === userId &&
                item.role !== "admin"

            );

            if (!user || user.status === "suspended") {

                fail("Participant is not eligible.");

                return;

            }

            if (
                badge.vipOnly &&
                user.ticket !== "vip"
            ) {

                fail("This badge requires a VIP ticket.");

                return;

            }

            if (hasBadge(user, badge.id)) {

                fail("Participant already owns this badge.");

                return;

            }

            const confirmed = window.confirm(

                `Award "${badge.name}" to @${user.username}?`

            );

            if (!confirmed) return;

            await window.HackstageAPI.post(`/api/v1/admin/badges/${badge.id}/award`, { user_id: user.id });
            apiParticipants = await window.HackstageAPI.getAll("/api/v1/participants");

            closeAwardModal();

            renderAll();

            const message =
                `Awarded ${badge.name} to @${user.username}`;

            activity(message);

            notify(message);

        } catch (storageError) {

            console.error(storageError);

            fail("Could not award badge.");

        }

    }

    // =====================================
    // EVENTS
    // =====================================

    function bindEvents() {

        el("badges-create")
            .addEventListener("click", () => {

                openEditor();

            });

        el("badges-empty-create")
            .addEventListener("click", () => {

                openEditor();

            });

        el("badges-search")
            .addEventListener("input", event => {

                searchQuery = event.target.value;

                renderBadges();

            });

        el("badges-rarity-filter")
            .addEventListener("change", event => {

                rarityFilter = event.target.value;

                renderBadges();

            });

        section.querySelectorAll(
            "[data-badge-filter]"
        ).forEach(button => {

            button.addEventListener("click", () => {

                activeFilter =
                    button.dataset.badgeFilter;

                section.querySelectorAll(
                    "[data-badge-filter]"
                ).forEach(item => {

                    const active = item === button;

                    item.classList.toggle(
                        "active",
                        active
                    );

                    item.setAttribute(
                        "aria-pressed",
                        String(active)
                    );

                });

                renderBadges();

            });

        });

        el("badges-grid")
            .addEventListener("click", event => {

                const button = event.target.closest(
                    "[data-badge-action]"
                );

                if (!button || button.disabled) return;

                const id = button.dataset.badgeId;

                const action =
                    button.dataset.badgeAction;

                switch (action) {

                    case "edit": {

                        badges = loadBadges();

                        const badge = getBadge(id);

                        if (badge) {
                            openEditor(badge);
                        }

                        break;

                    }

                    case "toggle":

                        toggleBadge(id);

                        break;

                    case "delete":

                        deleteBadge(id);

                        break;

                    case "award":

                        openAwardModal(id);

                        break;

                }

            });

        el("badge-icon-picker")
            .addEventListener("click", event => {

                const button = event.target.closest(
                    "[data-badge-icon]"
                );

                if (!button) return;

                const icon = button.dataset.badgeIcon;

                if (!ICONS.includes(icon)) return;

                selectedIcon = icon;

                renderIconPicker();

                updatePreview();

            });

        el("badge-color-picker")
            .addEventListener("click", event => {

                const button = event.target.closest(
                    "[data-badge-color]"
                );

                if (!button) return;

                const color = button.dataset.badgeColor;

                if (!COLORS.includes(color)) return;

                selectedColor = color;

                renderColorPicker();

                updatePreview();

            });

        el("badge-name")
            .addEventListener("input", updatePreview);

        el("badge-rarity")
            .addEventListener("change", updatePreview);

        el("badge-condition")
            .addEventListener(
                "change",
                updateConditionFields
            );

        el("badge-form")
            .addEventListener("submit", saveBadge);

        el("badge-form")
            .addEventListener("input", clearFormError);

        el("badge-modal-close")
            .addEventListener("click", closeEditor);

        el("badge-modal-cancel")
            .addEventListener("click", closeEditor);

        el("badge-award-close")
            .addEventListener("click", closeAwardModal);

        el("badge-award-cancel")
            .addEventListener("click", closeAwardModal);

        el("badge-award-form")
            .addEventListener("submit", awardBadge);

        modal.addEventListener("close", () => {

            editingId = null;

        });

        awardModal.addEventListener("close", () => {

            awardingId = null;

        });

        [modal, awardModal].forEach(dialog => {

            dialog.addEventListener("click", event => {

                if (event.target !== dialog) return;

                const rect =
                    dialog.getBoundingClientRect();

                const outside =

                    event.clientX < rect.left ||
                    event.clientX > rect.right ||
                    event.clientY < rect.top ||
                    event.clientY > rect.bottom;

                if (outside) {

                    dialog.close();

                }

            });

        });

    }

    // =====================================
    // SYNCHRONIZATION
    // =====================================

    function syncBadges() {

        badges = loadBadges();

        renderAll();

    }

    window.addEventListener("storage", event => {

        if (

            event.key === STORAGE_KEY ||

            event.key === PARTICIPANTS_KEY ||

            event.key === null

        ) {

            syncBadges();

        }

    });

    window.addEventListener(

        "festival:participants-changed",

        renderAll

    );

    window.addEventListener(

        "festival:badges-changed",

        syncBadges

    );

    // =====================================
    // INITIALIZATION
    // =====================================

    async function init() {

        if (!section) {

            createSection();

            createModals();

            bindEvents();

        }

        section.hidden = false;
        try {
            const [badgeRows, participantRows] = await Promise.all([
                window.HackstageAPI.getAll("/api/v1/admin/badges"),
                window.HackstageAPI.getAll("/api/v1/participants")
            ]);
            badges = badgeRows.map(fromApiBadge);
            apiParticipants = participantRows;
            renderAll();
        } catch (error) {
            badges = [];
            apiParticipants = [];
            renderAll();
            notify(`Could not load badges and participants: ${error.message}`);
        }

    }

    function deactivate() {

        if (section) {

            section.hidden = true;

        }

        closeEditor();

        closeAwardModal();

    }

    return {

        init,

        deactivate,

        getBadges,

        getPublicBadges,

        getUnlockedCount,

        syncBadges

    };

})();

// =====================================
// BADGES MODULE INTEGRATION
// =====================================

(() => {

    const currentScript = document.currentScript;

    if (currentScript?.src) {

        const stylesheet =
            document.createElement("link");

        stylesheet.rel = "stylesheet";

        stylesheet.href = new URL(

            "./badges.css",

            currentScript.src

        ).href;

        document.head.appendChild(stylesheet);

    }

    function connectBadgesModule() {

        if (typeof navigateTo !== "function") {

            console.error(
                "Badges: dashboard navigation unavailable."
            );

            return;

        }

        const originalNavigateTo = navigateTo;

        navigateTo = function(pageName) {

            Badges.deactivate();

            originalNavigateTo(pageName);

            if (pageName === "badges") {

                const placeholder =
                    document.getElementById(
                        "module-content"
                    );

                try {

                    Badges.init();

                    if (placeholder) {

                        placeholder.hidden = true;

                    }

                } catch (error) {

                    Badges.deactivate();

                    console.error(
                        "Badges initialization failed.",
                        error
                    );

                    if (
                        typeof showModuleError === "function"
                    ) {

                        showModuleError(

                            "Badges",

                            "modules/badges/badges.js",

                            error

                        );

                    }

                }

            }

        };

        if (window.location.hash === "#badges") {

            navigateTo("badges");

        }

    }

    if (document.readyState === "loading") {

        document.addEventListener(

            "DOMContentLoaded",

            connectBadgesModule,

            { once: true }

        );

    } else {

        connectBadgesModule();

    }

})();
