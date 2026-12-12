
"use strict";

const Participants = (() => {

    const STORAGE_KEY = "revolution_participants_v1";

    let participants = [];
    let section = null;
    let modal = null;
    let selectedId = null;

    let searchQuery = "";
    let statusFilter = "all";
    let ticketFilter = "all";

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

    function formatDate(value) {
        if (!value) return "Not available";

        const date = new Date(value);

        if (Number.isNaN(date.getTime())) {
            return "Not available";
        }

        return date.toLocaleDateString("en-GB", {
            day: "numeric",
            month: "short",
            year: "numeric"
        });
    }

    function getInitials(name) {
        return String(name || "User")
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map(word => word.charAt(0))
            .join("")
            .toUpperCase() || "U";
    }

    function getCount(value) {
        if (Array.isArray(value)) {
            return value.length;
        }

        const number = Number(value);

        return Number.isFinite(number)
            ? Math.max(0, Math.floor(number))
            : 0;
    }

    // =====================================
    // STORAGE
    // =====================================

    function loadParticipants() {
        return participants.map(user => ({ ...user }));
    }

    function fromApiParticipant(user) {
        return {
            ...user,
            id: String(user.id),
            fullName: user.full_name || user.username || "Participant",
            status: user.status === "suspended" ? "suspended" : "active",
            ticket: user.ticket === "vip" ? "vip" : "standard"
        };
    }

    async function commitParticipants(nextParticipants) {
        try {
            participants = await window.HackstageAPI.syncCollection({
                current: participants,
                next: nextParticipants,
                createPath: "/api/v1/participants",
                updatePath: user => `/api/v1/admin/participants/${user.id}`,
                deletePath: () => { throw new Error("Participants cannot be deleted from this list."); },
                toPayload: user => ({
                    username: user.username || null,
                    full_name: user.fullName || null,
                    ticket_type: user.ticket || "standard",
                    status: user.status || "active"
                }),
                fromResponse: response => fromApiParticipant(response)
            });
            updateStats();
            window.dispatchEvent(new CustomEvent("festival:participants-changed", { detail: getParticipants() }));
            return true;
        } catch (error) {
            console.error(error);
            notify(`Could not save participant changes: ${error.message}`);
            return false;
        }
    }

    function getParticipants() {

        return JSON.parse(
            JSON.stringify(participants)
        );

    }

    function getParticipant(id) {

        return participants.find(
            user => user.id === id
        );

    }

    // =====================================
    // CREATE SECTION
    // =====================================

    function createSection() {

        section = document.createElement("section");

        section.id = "participants-content";

        section.hidden = true;

        section.innerHTML = `

            <div class="participants-stats">

                <article class="participant-stat">

                    <div class="participant-stat-icon">
                        <i data-lucide="users"></i>
                    </div>

                    <div class="participant-stat-info">
                        <span>Total participants</span>
                        <strong id="participant-total">0</strong>
                    </div>

                </article>

                <article class="participant-stat">

                    <div class="participant-stat-icon green">
                        <i data-lucide="user-check"></i>
                    </div>

                    <div class="participant-stat-info">
                        <span>Active accounts</span>
                        <strong id="participant-active">0</strong>
                    </div>

                </article>

                <article class="participant-stat">

                    <div class="participant-stat-icon gold">
                        <i data-lucide="crown"></i>
                    </div>

                    <div class="participant-stat-info">
                        <span>VIP participants</span>
                        <strong id="participant-vip">0</strong>
                    </div>

                </article>

                <article class="participant-stat">

                    <div class="participant-stat-icon red">
                        <i data-lucide="user-x"></i>
                    </div>

                    <div class="participant-stat-info">
                        <span>Suspended</span>
                        <strong id="participant-suspended">0</strong>
                    </div>

                </article>

            </div>

            <div class="participants-toolbar">

                <div class="participants-search">

                    <i data-lucide="search"></i>

                    <input
                        type="search"
                        id="participants-search"
                        placeholder="Search participants..."
                        aria-label="Search participants"
                    >

                </div>

                <div class="participants-filters">

                    <select
                        class="participants-select"
                        id="participants-status-filter"
                        aria-label="Filter by status"
                    >
                        <option value="all">All statuses</option>
                        <option value="active">Active</option>
                        <option value="suspended">Suspended</option>
                    </select>

                    <select
                        class="participants-select"
                        id="participants-ticket-filter"
                        aria-label="Filter by ticket"
                    >
                        <option value="all">All tickets</option>
                        <option value="standard">Standard</option>
                        <option value="vip">VIP</option>
                    </select>

                </div>

            </div>

            <article class="participants-panel">

                <div class="participants-panel-header">

                    <div>

                        <h2>Festival participants</h2>

                        <p id="participants-result-count">
                            0 participants
                        </p>

                    </div>

                    <button
                        class="secondary-button"
                        id="participants-refresh"
                        type="button"
                    >
                        <i data-lucide="refresh-cw"></i>
                        Refresh
                    </button>

                </div>

                <div
                    class="participants-table-wrapper"
                    id="participants-table-wrapper"
                    hidden
                >

                    <table class="participants-table">

                        <thead>
                            <tr>
                                <th>Participant</th>
                                <th>Email</th>
                                <th>Ticket</th>
                                <th>Registered</th>
                                <th>Status</th>
                                <th>Actions</th>
                            </tr>
                        </thead>

                        <tbody id="participants-table"></tbody>

                    </table>

                </div>

                <div
                    class="participants-empty"
                    id="participants-empty"
                >

                    <div class="participants-empty-icon">
                        <i data-lucide="users"></i>
                    </div>

                    <h3 id="participants-empty-title">
                        No participants yet
                    </h3>

                    <p id="participants-empty-description">
                        Registered festival participants
                        will appear here.
                    </p>

                </div>

            </article>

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
    // CREATE PROFILE MODAL
    // =====================================

    function createModal() {

        modal = document.createElement("dialog");

        modal.id = "participant-modal";

        modal.className = "participant-modal";

        modal.setAttribute(
            "aria-labelledby",
            "participant-modal-title"
        );

        modal.innerHTML = `

            <div class="participant-modal-header">

                <h2 id="participant-modal-title">
                    Participant profile
                </h2>

                <button
                    class="icon-button"
                    id="participant-modal-close"
                    aria-label="Close profile"
                    type="button"
                >
                    <i data-lucide="x"></i>
                </button>

            </div>

            <div
                class="participant-modal-body"
                id="participant-profile-content"
            ></div>

        `;

        document.body.appendChild(modal);

    }

    // =====================================
    // STATISTICS
    // =====================================

    function updateStats() {

        const stats = {

            "participants-count": participants.length,

            "participant-total": participants.length,

            "participant-active": participants.filter(
                user => user.status === "active"
            ).length,

            "participant-vip": participants.filter(
                user => user.ticket === "vip"
            ).length,

            "participant-suspended": participants.filter(
                user => user.status === "suspended"
            ).length

        };

        Object.entries(stats).forEach(([id, value]) => {

            const element = el(id);

            if (element) {
                element.textContent = value;
            }

        });

    }

    // =====================================
    // FILTERS
    // =====================================

    function getFilteredParticipants() {

        const query = searchQuery.trim().toLowerCase();

        return participants.filter(user => {

            const searchable = [
                user.fullName,
                user.username,
                user.email
            ].join(" ").toLowerCase();

            const matchesSearch =
                searchable.includes(query);

            const matchesStatus =
                statusFilter === "all" ||
                user.status === statusFilter;

            const matchesTicket =
                ticketFilter === "all" ||
                user.ticket === ticketFilter;

            return (
                matchesSearch &&
                matchesStatus &&
                matchesTicket
            );

        }).sort((a, b) => {

            return a.fullName.localeCompare(b.fullName);

        });

    }

    // =====================================
    // HTML COMPONENTS
    // =====================================

    function avatarHTML(user) {

        const photo = typeof user.photo === "string"
            ? user.photo
            : "";

        const validPhoto =
            /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/
                .test(photo);

        if (validPhoto) {

            return `
                <div class="participant-avatar">
                    <img
                        src="${escapeHTML(photo)}"
                        alt="${escapeHTML(user.fullName)}"
                    >
                </div>
            `;

        }

        return `
            <div class="participant-avatar">
                ${escapeHTML(getInitials(user.fullName))}
            </div>
        `;

    }

    function statusHTML(user) {

        const suspended = user.status === "suspended";

        return `
            <span class="participant-status ${
                suspended ? "suspended" : "active"
            }">

                <span class="participant-status-dot"></span>

                ${suspended ? "Suspended" : "Active"}

            </span>
        `;

    }

    function ticketHTML(user) {

        const vip = user.ticket === "vip";

        return `
            <span class="participant-ticket ${
                vip ? "vip" : "standard"
            }">

                ${vip
                    ? '<i data-lucide="crown"></i> VIP'
                    : "Standard"
                }

            </span>
        `;

    }

    // =====================================
    // TABLE
    // =====================================

    function renderTable() {

        if (!section) return;

        const filtered = getFilteredParticipants();

        const table = el("participants-table");

        const wrapper = el("participants-table-wrapper");

        const empty = el("participants-empty");

        el("participants-result-count").textContent =
            `${filtered.length} of ${participants.length} participants`;

        wrapper.hidden = filtered.length === 0;

        empty.hidden = filtered.length !== 0;

        if (!filtered.length) {

            table.innerHTML = "";

            el("participants-empty-title").textContent =
                participants.length
                    ? "No matching participants"
                    : "No participants yet";

            el("participants-empty-description").textContent =
                participants.length
                    ? "Try changing your search or filters."
                    : "Registered festival participants will appear here.";

            icons();

            return;

        }

        table.innerHTML = filtered.map(user => {

            const id = escapeHTML(user.id);

            const suspended =
                user.status === "suspended";

            return `

                <tr>

                    <td>

                        <div class="participant-identity">

                            ${avatarHTML(user)}

                            <div class="participant-name">

                                <strong>
                                    ${escapeHTML(user.fullName)}
                                </strong>

                                <span>
                                    @${escapeHTML(user.username)}
                                </span>

                            </div>

                        </div>

                    </td>

                    <td>
                        ${escapeHTML(user.email)}
                    </td>

                    <td>
                        ${ticketHTML(user)}
                    </td>

                    <td>
                        ${formatDate(user.createdAt)}
                    </td>

                    <td>
                        ${statusHTML(user)}
                    </td>

                    <td>

                        <div class="participant-actions">

                            <button
                                type="button"
                                class="participant-action"
                                data-participant-action="view"
                                data-participant-id="${id}"
                                title="View profile"
                                aria-label="View profile"
                            >
                                <i data-lucide="eye"></i>
                            </button>

                            <button
                                type="button"
                                class="participant-action ${
                                    suspended ? "success" : "danger"
                                }"
                                data-participant-action="status"
                                data-participant-id="${id}"
                                title="${
                                    suspended
                                        ? "Reactivate account"
                                        : "Suspend account"
                                }"
                                aria-label="${
                                    suspended
                                        ? "Reactivate account"
                                        : "Suspend account"
                                }"
                            >
                                <i data-lucide="${
                                    suspended
                                        ? "user-check"
                                        : "user-x"
                                }"></i>
                            </button>

                        </div>

                    </td>

                </tr>

            `;

        }).join("");

        icons();

    }

    function renderAll() {

        updateStats();

        renderTable();

    }

    // =====================================
    // PROFILE
    // =====================================

    function openProfile(id) {

        const user = getParticipant(id);

        if (!user) {

            notify("Participant not found.");

            return;

        }

        selectedId = id;

        renderProfile(user);

        if (!modal.open) {
            modal.showModal();
        }

        icons();

    }

    function renderProfile(user) {

        const suspended =
            user.status === "suspended";

        const vip =
            user.ticket === "vip";

        el("participant-profile-content").innerHTML = `

            <div class="participant-profile-hero">

                ${avatarHTML(user)}

                <h3>
                    ${escapeHTML(user.fullName)}
                </h3>

                <p>
                    @${escapeHTML(user.username)}
                </p>

                <div class="participant-profile-tags">

                    ${statusHTML(user)}

                    ${ticketHTML(user)}

                </div>

            </div>

            <div class="participant-details">

                <div class="participant-detail full">

                    <span>Email address</span>

                    <strong>
                        ${escapeHTML(user.email)}
                    </strong>

                </div>

                <div class="participant-detail">

                    <span>Registered on</span>

                    <strong>
                        ${formatDate(user.createdAt)}
                    </strong>

                </div>

                <div class="participant-detail">

                    <span>Account role</span>

                    <strong>Participant</strong>

                </div>

                <div class="participant-detail full">

                    <span>Profile status</span>

                    <strong>
                        ${escapeHTML(user.bio || "No profile status")}
                    </strong>

                </div>

            </div>

            <div class="participant-profile-stats">

                <div class="participant-profile-stat">

                    <strong>
                        ${getCount(user.friends)}
                    </strong>

                    <span>Friends</span>

                </div>

                <div class="participant-profile-stat">

                    <strong>
                        ${getCount(user.badges)}
                    </strong>

                    <span>Badges</span>

                </div>

                <div class="participant-profile-stat">

                    <strong>
                        ${getCount(user.posts)}
                    </strong>

                    <span>Posts</span>

                </div>

            </div>

            <div class="participant-management">

                <button
                    type="button"
                    class="secondary-button"
                    id="participant-toggle-vip"
                >

                    <i data-lucide="crown"></i>

                    ${vip
                        ? "Remove VIP status"
                        : "Grant VIP status"
                    }

                </button>

                <button
                    type="button"
                    class="${
                        suspended
                            ? "primary-button"
                            : "participant-danger-button"
                    }"
                    id="participant-toggle-status"
                >

                    <i data-lucide="${
                        suspended
                            ? "user-check"
                            : "user-x"
                    }"></i>

                    ${suspended
                        ? "Reactivate account"
                        : "Suspend account"
                    }

                </button>

            </div>

        `;

        icons();

    }

    function closeProfile() {

        if (modal && modal.open) {
            modal.close();
        }

        selectedId = null;

    }

    // =====================================
    // ACCOUNT MANAGEMENT
    // =====================================

    async function updateParticipant(id, changes) {

        participants = loadParticipants();

        const existing = getParticipant(id);

        if (!existing) {

            notify("Participant no longer exists.");

            closeProfile();

            renderAll();

            return false;

        }

        const nextParticipants = participants.map(user => {

            if (user.id !== id) {
                return user;
            }

            return {
                ...user,
                ...changes,
                updatedAt: Date.now()
            };

        });

        if (!await commitParticipants(nextParticipants)) {
            return false;
        }

        renderAll();

        if (selectedId === id && modal?.open) {
            renderProfile(getParticipant(id));
        }

        return true;

    }

    async function toggleStatus(id) {

        participants = loadParticipants();

        const user = getParticipant(id);

        if (!user) {

            notify("Participant not found.");

            renderAll();

            return;

        }

        const suspended =
            user.status === "suspended";

        const action =
            suspended ? "reactivate" : "suspend";

        const confirmed = window.confirm(
            `Are you sure you want to ${action} ${user.fullName}?`
        );

        if (!confirmed) return;

        const status =
            suspended ? "active" : "suspended";

        if (!await updateParticipant(id, { status })) {
            return;
        }

        const message = suspended
            ? `Reactivated account: ${user.username}`
            : `Suspended account: ${user.username}`;

        activity(message);

        notify(message);

    }

    async function toggleVIP(id) {

        participants = loadParticipants();

        const user = getParticipant(id);

        if (!user) {

            notify("Participant not found.");

            return;

        }

        const vip =
            user.ticket === "vip";

        const confirmed = window.confirm(
            vip
                ? `Remove VIP status from ${user.fullName}?`
                : `Grant VIP status to ${user.fullName}?`
        );

        if (!confirmed) return;

        const ticket =
            vip ? "standard" : "vip";

        if (!await updateParticipant(id, { ticket })) {
            return;
        }

        const message = vip
            ? `Removed VIP status: ${user.username}`
            : `Granted VIP status: ${user.username}`;

        activity(message);

        notify(message);

    }

    // =====================================
    // EVENTS
    // =====================================

    function bindEvents() {

        el("participants-search")
            .addEventListener("input", event => {

                searchQuery = event.target.value;

                renderTable();

            });

        el("participants-status-filter")
            .addEventListener("change", event => {

                statusFilter = event.target.value;

                renderTable();

            });

        el("participants-ticket-filter")
            .addEventListener("change", event => {

                ticketFilter = event.target.value;

                renderTable();

            });

        el("participants-refresh")
            .addEventListener("click", () => {

                participants = loadParticipants();

                renderAll();

                notify("Participants refreshed.");

            });

        el("participants-table")
            .addEventListener("click", event => {

                const button = event.target.closest(
                    "[data-participant-action]"
                );

                if (!button) return;

                const id = button.dataset.participantId;

                const action =
                    button.dataset.participantAction;

                if (action === "view") {
                    openProfile(id);
                }

                if (action === "status") {
                    toggleStatus(id);
                }

            });

        el("participant-modal-close")
            .addEventListener("click", closeProfile);

        el("participant-profile-content")
            .addEventListener("click", event => {

                if (!selectedId) return;

                if (event.target.closest(
                    "#participant-toggle-vip"
                )) {
                    toggleVIP(selectedId);
                }

                if (event.target.closest(
                    "#participant-toggle-status"
                )) {
                    toggleStatus(selectedId);
                }

            });

        modal.addEventListener("close", () => {

            selectedId = null;

        });

        modal.addEventListener("click", event => {

            if (event.target !== modal) return;

            const rect = modal.getBoundingClientRect();

            const outside =
                event.clientX < rect.left ||
                event.clientX > rect.right ||
                event.clientY < rect.top ||
                event.clientY > rect.bottom;

            if (outside) {
                closeProfile();
            }

        });

    }

    function syncParticipants() {

        participants = loadParticipants();

        renderAll();

        if (selectedId && modal?.open) {

            const user = getParticipant(selectedId);

            if (user) {
                renderProfile(user);
            } else {
                closeProfile();
            }

        }

    }

    window.addEventListener("storage", event => {

        if (
            event.key === STORAGE_KEY ||
            event.key === null
        ) {
            syncParticipants();
        }

    });

    window.addEventListener(
        "festival:participants-changed",
        syncParticipants
    );

    // =====================================
    // INITIALIZATION
    // =====================================

    async function init() {

        if (!section) {

            createSection();

            createModal();

            bindEvents();

        }

        try {
            participants = (await window.HackstageAPI.getAll("/api/v1/participants")).map(fromApiParticipant);
            section.hidden = false;
            renderAll();
        } catch (error) {
            showModuleError("Participants", "the participants API", error);
        }

    }

    function deactivate() {

        if (section) {
            section.hidden = true;
        }

        closeProfile();

    }

    return {

        init,

        deactivate,

        getParticipants,

        updateStats,

        syncParticipants

    };

})();

// =====================================
// PARTICIPANTS MODULE INTEGRATION
// =====================================

(() => {

    const currentScript = document.currentScript;

    if (currentScript?.src) {

        const stylesheet = document.createElement("link");

        stylesheet.rel = "stylesheet";

        stylesheet.href = new URL(
            "./participants.css",
            currentScript.src
        ).href;

        document.head.appendChild(stylesheet);

    }

    function connectParticipantsModule() {

        if (typeof navigateTo !== "function") {

            console.error(
                "Participants: dashboard navigation unavailable."
            );

            return;

        }

        const originalNavigateTo = navigateTo;

        navigateTo = function(pageName) {

            Participants.deactivate();

            originalNavigateTo(pageName);

            if (pageName === "participants") {

                const placeholder =
                    document.getElementById("module-content");

                try {

                    Participants.init();

                    if (placeholder) {
                        placeholder.hidden = true;
                    }

                } catch (error) {

                    console.error(
                        "Participants initialization failed.",
                        error
                    );

                    if (typeof showModuleError === "function") {

                        showModuleError(
                            "Participants",
                            "modules/participants/participants.js",
                            error
                        );

                    }

                }

            }

            Participants.updateStats();

        };

        Participants.updateStats();

        if (window.location.hash === "#participants") {

            navigateTo("participants");

        }

    }

    if (document.readyState === "loading") {

        document.addEventListener(
            "DOMContentLoaded",
            connectParticipantsModule,
            { once: true }
        );

    } else {

        connectParticipantsModule();

    }

})();
