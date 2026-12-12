
"use strict";

const Announcements = (() => {


    let TIME_ZONE = "UTC";
    let participants = [];

    const TYPES = {
        notification: "Notification",
        popup: "Pop-up"
    };

    const PRIORITIES = {
        low: "Low",
        normal: "Normal",
        important: "Important",
        urgent: "Urgent"
    };

    const STATUSES = {
        published: "Published",
        scheduled: "Scheduled",
        draft: "Draft",
        archived: "Archived",
        expired: "Expired"
    };

    let announcements = [];

    let section = null;
    let modal = null;
    let previewModal = null;

    let editingId = null;

    let activeFilter = "all";
    let searchQuery = "";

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

    function generateId() {

        if (globalThis.crypto?.randomUUID) {
            return crypto.randomUUID();
        }

        return `announcement-${Date.now()}-${
            Math.random().toString(36).slice(2, 10)
        }`;

    }

    function escapeHTML(value) {

        return String(value ?? "").replace(
            /[&<>"']/g,
            character => ({
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#39;"
            })[character]
        );

    }

    // =====================================
    // DATE AND TIME
    // =====================================

    let formatter;
    const buildFormatter = () => new Intl.DateTimeFormat(
        "en-GB",
        {
            timeZone: TIME_ZONE,
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            hourCycle: "h23"
        }
    );

    function dateParts(timestamp) {

        const parts = {};

        formatter.formatToParts(
            new Date(timestamp)
        ).forEach(part => {

            if (part.type !== "literal") {
                parts[part.type] = part.value;
            }

        });

        return parts;

    }

    function toDateInput(timestamp) {

        if (!Number.isFinite(timestamp)) {
            return "";
        }

        const p = dateParts(timestamp);

        return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;

    }

    function parseDateInput(value) {

        if (
            !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)
        ) {
            return NaN;
        }

        const target = Date.parse(`${value}:00Z`);

        if (!Number.isFinite(target)) {
            return NaN;
        }

        let timestamp = target;

        for (let i = 0; i < 4; i++) {

            const p = dateParts(timestamp);

            const represented = Date.parse(
                `${p.year}-${p.month}-${p.day}T` +
                `${p.hour}:${p.minute}:${p.second}Z`
            );

            const difference = target - represented;

            timestamp += difference;

            if (difference === 0) break;

        }

        if (toDateInput(timestamp) !== value) {
            return NaN;
        }

        return timestamp;

    }

    function formatDate(timestamp) {

        if (!Number.isFinite(timestamp)) {
            return "Not set";
        }

        return new Intl.DateTimeFormat("en-GB", {
            timeZone: TIME_ZONE,
            day: "numeric",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            hourCycle: "h23"
        }).format(timestamp);

    }

    // =====================================
    // STORAGE
    // =====================================

    function validTimestamp(value) {

        return Number.isFinite(value) &&
            Math.abs(value) <= 8640000000000000;

    }

    function loadAnnouncements() {
        return announcements.map(item => ({ ...item }));
    }

    function fromApiAnnouncement(row) {
        const status = String(row.status || "DRAFT").toLowerCase();
        const priority = ({ LOW: "low", NORMAL: "normal", HIGH: "important", URGENT: "urgent" })[row.priority] || "normal";

        return {
            ...row,
            id: String(row.id),
            type: "popup",
            category: row.type,
            priority,
            status,
            publishAt: row.publish_at ? Date.parse(row.publish_at) : null,
            expiresAt: row.expires_at ? Date.parse(row.expires_at) : null,
            createdAt: Date.parse(row.created_at || "") || Date.now(),
            updatedAt: Date.parse(row.updated_at || "") || Date.now()
        };
    }

    async function commitAnnouncements(next) {
        try {
            announcements = await window.HackstageAPI.syncCollection({
                current: announcements,
                next,
                createPath: "/api/v1/admin/notifications",
                updatePath: item => `/api/v1/admin/notifications/${item.id}`,
                deletePath: item => `/api/v1/admin/notifications/${item.id}`,
                toPayload: (item, previous) => ({
                    title: item.title,
                    message: item.message,
                    type: item.category,
                    ...(["published","archived"].includes(previous?.status) ? {} :
                        {target_user_ids: item.target_user_ids?.length ? item.target_user_ids : null}),
                    priority: ({ low: "LOW", normal: "NORMAL", important: "HIGH", urgent: "URGENT" })[item.priority] || "NORMAL",
                    status: ({ published: "PUBLISHED", scheduled: "SCHEDULED", draft: "DRAFT", archived: "ARCHIVED" })[item.status] || "DRAFT",
                    publish_at: item.status === "published" && previous?.status !== "published" ? null :
                        (item.publishAt ? new Date(item.publishAt).toISOString() : null),
                    expires_at: item.expiresAt ? new Date(item.expiresAt).toISOString() : null,
                    module_type: item.type
                }),
                fromResponse: response => fromApiAnnouncement(response)
            });
            window.dispatchEvent(new CustomEvent("festival:announcements-changed", { detail: getAnnouncements() }));
            return true;
        } catch (error) {
            console.error("Could not save announcements.", error);
            notify(`Could not save announcement: ${error.message}`);
            return false;
        }
    }

    // =====================================
    // EFFECTIVE STATUS
    // =====================================

    function getStatus(item, now = Date.now()) {

        if (item.status === "draft") {
            return "draft";
        }

        if (item.status === "archived") {
            return "archived";
        }

        if (
            item.expiresAt !== null &&
            now >= item.expiresAt
        ) {
            return "expired";
        }

        return item.status;

    }

    function getAnnouncements() {

        const now = Date.now();

        return announcements

            .map(item => ({

                ...item,

                effectiveStatus: getStatus(item, now)

            }))

            .sort((a, b) =>

                b.createdAt - a.createdAt ||

                a.id.localeCompare(b.id)

            );

    }

    // =====================================
    // PUBLIC API DATA
    // =====================================

    function getPublicAnnouncements() {

        const priorityOrder = {
            urgent: 0,
            important: 1,
            normal: 2, low: 3
        };

        return getAnnouncements()

            .filter(item =>
                item.effectiveStatus === "published"
            )

            .sort((a, b) =>

                priorityOrder[a.priority] -
                priorityOrder[b.priority] ||

                b.publishAt - a.publishAt

            );

    }

    function getPublicNotifications() {

        return getPublicAnnouncements().filter(
            item => item.type === "notification"
        );

    }

    function getPublicPopups() {

        return getPublicAnnouncements().filter(
            item => item.type === "popup"
        );

    }

    // =====================================
    // CREATE MODULE INTERFACE
    // =====================================

    function createSection() {

        section = document.createElement("section");

        section.id = "announcements-content";

        section.hidden = true;

        section.innerHTML = `

            <div class="announcement-stats">

                <article class="announcement-stat">

                    <div class="announcement-stat-icon">
                        <i data-lucide="megaphone"></i>
                    </div>

                    <div class="announcement-stat-info">

                        <span>Total announcements</span>

                        <strong id="announcement-total">0</strong>

                    </div>

                </article>

                <article class="announcement-stat">

                    <div class="announcement-stat-icon">
                        <i data-lucide="radio"></i>
                    </div>

                    <div class="announcement-stat-info">

                        <span>Published</span>

                        <strong id="announcement-published">0</strong>

                    </div>

                </article>

                <article class="announcement-stat">

                    <div class="announcement-stat-icon">
                        <i data-lucide="clock"></i>
                    </div>

                    <div class="announcement-stat-info">

                        <span>Scheduled</span>

                        <strong id="announcement-scheduled">0</strong>

                    </div>

                </article>

                <article class="announcement-stat">

                    <div class="announcement-stat-icon">
                        <i data-lucide="file-text"></i>
                    </div>

                    <div class="announcement-stat-info">

                        <span>Drafts</span>

                        <strong id="announcement-drafts">0</strong>

                    </div>

                </article>

            </div>

            <div class="announcement-toolbar">

                <div class="announcement-search">

                    <i data-lucide="search"></i>

                    <input
                        type="search"
                        id="announcement-search"
                        placeholder="Search announcements..."
                        aria-label="Search announcements"
                    >

                </div>

                <button
                    type="button"
                    class="primary-button announcement-create"
                    id="announcement-create"
                >

                    <i data-lucide="plus"></i>

                    Create announcement

                </button>

            </div>

            <div
                class="announcement-filters"
                id="announcement-filters"
            >

                <button
                    type="button"
                    class="announcement-filter active"
                    data-announcement-filter="all"
                    aria-pressed="true"
                >
                    All announcements
                </button>

                <button
                    type="button"
                    class="announcement-filter"
                    data-announcement-filter="published"
                    aria-pressed="false"
                >
                    Published
                </button>

                <button
                    type="button"
                    class="announcement-filter"
                    data-announcement-filter="scheduled"
                    aria-pressed="false"
                >
                    Scheduled
                </button>

                <button
                    type="button"
                    class="announcement-filter"
                    data-announcement-filter="draft"
                    aria-pressed="false"
                >
                    Drafts
                </button>

                <button
                    type="button"
                    class="announcement-filter"
                    data-announcement-filter="archived"
                    aria-pressed="false"
                >
                    Archived
                </button>

                <button
                    type="button"
                    class="announcement-filter"
                    data-announcement-filter="expired"
                    aria-pressed="false"
                >
                    Expired
                </button>

            </div>

            <div
                class="announcement-list"
                id="announcement-list"
            ></div>

            <div
                class="announcement-empty"
                id="announcement-empty"
                hidden
            >

                <div class="announcement-empty-icon">

                    <i data-lucide="megaphone"></i>

                </div>

                <h3 id="announcement-empty-title">

                    No announcements yet

                </h3>

                <p id="announcement-empty-description">

                    Create your first festival announcement.

                </p>

                <button
                    type="button"
                    class="primary-button"
                    id="announcement-empty-create"
                >

                    <i data-lucide="plus"></i>

                    Create announcement

                </button>

            </div>

        `;

        el("module-content").before(section);

    }

    // =====================================
    // CREATE EDITOR MODAL
    // =====================================

    function createModals() {

        modal = document.createElement("dialog");

        modal.id = "announcement-modal";

        modal.className = "announcement-modal";

        modal.setAttribute(
            "aria-labelledby",
            "announcement-modal-title"
        );

        modal.innerHTML = `

            <div class="announcement-modal-header">

                <div>

                    <h2 id="announcement-modal-title">

                        Create announcement

                    </h2>

                    <p>

                        Share important updates with festival participants.

                    </p>

                </div>

                <button
                    type="button"
                    class="icon-button"
                    id="announcement-close-modal"
                    aria-label="Close dialog"
                >

                    <i data-lucide="x"></i>

                </button>

            </div>

            <form id="announcement-form">

                <div class="announcement-field">

                    <label for="announcement-title">

                        Announcement title

                    </label>

                    <input
                        type="text"
                        id="announcement-title"
                        placeholder="e.g. Main Stage update"
                        maxlength="180"
                        required
                    >

                </div>

                <div class="announcement-field">

                    <label for="announcement-message">

                        Message

                    </label>

                    <textarea
                        id="announcement-message"
                        placeholder="Write your announcement..."
                        maxlength="1000"
                        required
                    ></textarea>

                    <small
                        class="announcement-counter"
                        id="announcement-counter"
                    >
                        0 / 1000
                    </small>

                </div>

                <div class="announcement-form-grid">

                    <div class="announcement-field">

                        <label for="announcement-type">

                            Delivery type

                        </label>

                        <select id="announcement-type">


                            <option value="popup">

                                Pop-up

                            </option>

                        </select>

                    </div>

                    <div class="announcement-field">

                        <label for="announcement-priority">

                            Priority

                        </label>

                        <select id="announcement-priority">
                                    <option value="low">Low</option>
                            <option value="normal">

                                Normal

                            </option>

                            <option value="important">

                                Important

                            </option>

                            <option value="urgent">

                                Urgent

                            </option>

                        </select>

                    </div>

                </div>

                    <div class="announcement-field">
                        <label for="announcement-category">Category</label>
                        <select id="announcement-category">
                            <option>GENERAL</option><option>SCHEDULE</option><option>ARTIST</option>
                            <option>WEATHER</option><option>SAFETY</option><option>EMERGENCY</option>
                        </select>
                    </div>
                <div class="announcement-field">

                    <label for="announcement-audience">

                        Audience

                    </label>

                        <select id="announcement-audience" multiple size="4"></select>
                        <small>Leave empty for all participants.</small>

                </div>

                <div class="announcement-field">

                    <label for="announcement-publication">

                        Publication

                    </label>

                    <select id="announcement-publication">

                        <option value="draft">

                            Save as draft

                        </option>

                        <option value="now">

                            Publish now

                        </option>

                        <option value="scheduled">

                            Schedule publication

                        </option>

                        <option value="keep" hidden>

                            Keep current publication

                        </option>

                    </select>

                </div>

                <div
                    class="announcement-field"
                    id="announcement-publish-field"
                    hidden
                >

                    <label for="announcement-publish-at">

                        Publication date and time

                    </label>

                    <input
                        type="datetime-local"
                        id="announcement-publish-at"
                    >

                    <small>

                        Festival time: ${escapeHTML(TIME_ZONE)}.

                    </small>

                </div>

                <div class="announcement-field">

                    <label for="announcement-expires-at">

                        Expiration date (optional)

                    </label>

                    <input
                        type="datetime-local"
                        id="announcement-expires-at"
                    >

                    <small>

                        Leave empty to keep the announcement active
                        until you unpublish it.

                        Time zone: ${escapeHTML(TIME_ZONE)}.

                    </small>

                </div>

                <div
                    class="announcement-error"
                    id="announcement-error"
                    role="alert"
                    hidden
                ></div>

                <div class="announcement-modal-footer">

                    <button
                        type="button"
                        class="secondary-button"
                        id="announcement-cancel"
                    >

                        Cancel

                    </button>

                    <button
                        type="button"
                        class="secondary-button"
                        id="announcement-preview-button"
                    >

                        <i data-lucide="eye"></i>

                        Preview

                    </button>

                    <button
                        type="submit"
                        class="primary-button"
                    >

                        <i data-lucide="check"></i>

                        <span id="announcement-save-label">

                            Save draft

                        </span>

                    </button>

                </div>

            </form>

        `;

        document.body.appendChild(modal);

        // PREVIEW MODAL

        previewModal = document.createElement("dialog");

        previewModal.id = "announcement-preview-modal";

        previewModal.className =
            "announcement-modal announcement-preview-modal";

        previewModal.setAttribute(
            "aria-labelledby",
            "announcement-preview-title"
        );

        previewModal.innerHTML = `

            <div class="announcement-modal-header">

                <div>

                    <h2 id="announcement-preview-title">

                        Announcement preview

                    </h2>

                    <p>

                        Participant mobile experience.

                    </p>

                </div>

                <button
                    type="button"
                    class="icon-button"
                    id="announcement-close-preview"
                    aria-label="Close preview"
                >

                    <i data-lucide="x"></i>

                </button>

            </div>

            <div class="announcement-preview-body">

                <div class="announcement-preview-label">

                    MOBILE PREVIEW

                </div>

                <div class="announcement-phone">

                    <div class="announcement-phone-brand">

                        REVOLUTION.

                    </div>

                    <div
                        id="announcement-preview-content"
                        style="width:100%;margin-top:30px"
                    ></div>

                </div>

            </div>

            <div class="announcement-preview-footer">

                <button
                    type="button"
                    class="secondary-button"
                    id="announcement-preview-done"
                >

                    Close preview

                </button>

            </div>

        `;

        document.body.appendChild(previewModal);

    }

    // =====================================
    // STATISTICS
    // =====================================

    function updateStats() {

        const items = getAnnouncements();

        const values = {

            "announcement-total": items.length,

            "announcement-published": items.filter(
                item => item.effectiveStatus === "published"
            ).length,

            "announcement-scheduled": items.filter(
                item => item.effectiveStatus === "scheduled"
            ).length,

            "announcement-drafts": items.filter(
                item => item.effectiveStatus === "draft"
            ).length

        };

        Object.entries(values).forEach(([id, value]) => {

            const element = el(id);

            if (element) {
                element.textContent = value;
            }

        });

    }

    // =====================================
    // FILTERS
    // =====================================

    function getFilteredAnnouncements() {

        return getAnnouncements().filter(item => {

            if (
                activeFilter !== "all" &&
                item.effectiveStatus !== activeFilter
            ) {
                return false;
            }

            const searchable = [

                item.title,

                item.message,

                TYPES[item.type],

                PRIORITIES[item.priority]

            ].join(" ").toLowerCase();

            return searchable.includes(searchQuery);

        });

    }

    function renderFilters() {

        section.querySelectorAll(
            "[data-announcement-filter]"
        ).forEach(button => {

            const active =
                button.dataset.announcementFilter ===
                activeFilter;

            button.classList.toggle("active", active);

            button.setAttribute(
                "aria-pressed",
                String(active)
            );

        });

    }

    // =====================================
    // ANNOUNCEMENT CARD
    // =====================================

    function createCard(item) {

        const status = item.effectiveStatus;

        const icon = item.type === "popup"
            ? "megaphone"
            : "bell";

        const canUnpublish =

            status === "published" ||
            status === "scheduled";

        const dateLabel =

            status === "draft" ||
            status === "archived"

                ? `Updated: ${formatDate(item.updatedAt)}`

                : `Publication: ${formatDate(item.publishAt)}`;

        return `

            <article
                class="announcement-card priority-${item.priority}"
            >

                <div class="announcement-card-header">

                    <div class="announcement-type-icon">

                        <i data-lucide="${icon}"></i>

                    </div>

                    <div class="announcement-card-title">

                        <h3>

                            ${escapeHTML(item.title)}

                        </h3>

                        <p>

                            ${TYPES[item.type]}

                        </p>

                    </div>

                    <span class="announcement-status ${status}">

                        ${STATUSES[status]}

                    </span>

                </div>

                <p class="announcement-message">${escapeHTML(item.message)}</p>

                <div class="announcement-meta">

                    <span
                        class="announcement-priority ${item.priority}"
                    >

                        ${PRIORITIES[item.priority]}

                    </span>

                    <span class="announcement-meta-item">

                        <i data-lucide="clock"></i>

                        ${escapeHTML(dateLabel)}

                    </span>

                    ${item.expiresAt !== null ? `

                        <span class="announcement-meta-item">

                            <i data-lucide="timer"></i>

                            Expires:
                            ${escapeHTML(formatDate(item.expiresAt))}

                        </span>

                    ` : ""}

                </div>

                <div class="announcement-card-footer">

                    <div class="announcement-audience">

                        <i data-lucide="users"></i>

                            ${item.target?.scope === "SELECTED" ? "Selected participants" : "All participants"} · ${escapeHTML(item.category)}

                    </div>

                    <div class="announcement-actions">

                        <button
                            type="button"
                            class="announcement-action"
                            data-announcement-action="preview"
                            data-announcement-id="${escapeHTML(item.id)}"
                            title="Preview"
                            aria-label="Preview announcement"
                        >

                            <i data-lucide="eye"></i>

                        </button>

                        <button
                            type="button"
                            class="announcement-action"
                            data-announcement-action="edit"
                            data-announcement-id="${escapeHTML(item.id)}"
                            title="Edit"
                            aria-label="Edit announcement"
                        >

                            <i data-lucide="pencil"></i>

                        </button>

                        ${canUnpublish ? `

                            <button
                                type="button"
                                class="announcement-action"
                                data-announcement-action="archive"
                                data-announcement-id="${escapeHTML(item.id)}"
                                title="Unpublish"
                                aria-label="Unpublish announcement"
                            >

                                <i data-lucide="archive"></i>

                            </button>

                        ` : `

                            <button
                                type="button"
                                class="announcement-action"
                                data-announcement-action="publish"
                                data-announcement-id="${escapeHTML(item.id)}"
                                title="Publish"
                                aria-label="Publish announcement"
                            >

                                <i data-lucide="send"></i>

                            </button>

                        `}

                        <button
                            type="button"
                            class="announcement-action danger"
                            data-announcement-action="delete" ${status === "archived" ? "disabled" : ""}
                            data-announcement-id="${escapeHTML(item.id)}"
                            title="Archive"
                            aria-label="Archive announcement"
                        >

                            <i data-lucide="trash-2"></i>

                        </button>

                    </div>

                </div>

            </article>

        `;

    }

    // =====================================
    // RENDER
    // =====================================

    function renderList() {

        const items = getFilteredAnnouncements();

        const list = el("announcement-list");

        const empty = el("announcement-empty");

        list.hidden = !items.length;

        empty.hidden = Boolean(items.length);

        list.innerHTML = items.map(createCard).join("");

        if (!items.length) {

            const hasAnnouncements =
                announcements.length > 0;

            el("announcement-empty-title").textContent =

                hasAnnouncements

                    ? "No matching announcements"

                    : "No announcements yet";

            el("announcement-empty-description").textContent =

                hasAnnouncements

                    ? "Try another filter or search."

                    : "Create your first festival announcement.";

            el("announcement-empty-create").hidden =
                hasAnnouncements;

        }

        icons();

    }

    function renderAll() {

        if (!section) return;

        updateStats();

        renderFilters();

        renderList();

    }

    // =====================================
    // FORM HELPERS
    // =====================================

    function showError(message) {

        const error = el("announcement-error");

        error.textContent = message;

        error.hidden = false;

    }

    function clearError() {

        const error = el("announcement-error");

        error.textContent = "";

        error.hidden = true;

    }

    function updateCounter() {

        const length = el(
            "announcement-message"
        ).value.length;

        el("announcement-counter").textContent =
            `${length} / 1000`;

    }

    function updatePublicationFields() {

        const mode = el(
            "announcement-publication"
        ).value;

        const scheduled = mode === "scheduled";

        el("announcement-publish-field").hidden =
            !scheduled;

        el("announcement-publish-at").required =
            scheduled;

        const labels = {

            draft: "Save draft",

            now: "Publish announcement",

            scheduled: "Schedule announcement",

            keep: "Save changes"

        };

        el("announcement-save-label").textContent =
            labels[mode] || "Save";

    }

    // =====================================
    // OPEN EDITOR
    // =====================================

    function openEditor(item = null, publish = false) {

        if (modal.open) return;

        editingId = item?.id || null;

        el("announcement-form").reset();

        el("announcement-modal-title").textContent =

            item

                ? "Edit announcement"

                : "Create announcement";

        el("announcement-title").value =
            item?.title || "";

        el("announcement-message").value =
            item?.message || "";

        el("announcement-type").value = "popup";
        el("announcement-category").value = item?.category || "GENERAL";
        const audience = el("announcement-audience");
        audience.disabled = ["published","archived"].includes(item?.status);
        audience.replaceChildren();
        for (const user of participants) {
            const option = new Option(user.username || user.display_name || user.id, user.id);
            option.selected = !!item?.target_user_ids?.includes(user.id);
            audience.add(option);
        }

        el("announcement-priority").value =
            item?.priority || "normal";

        const publication = el(
            "announcement-publication"
        );

        const keepOption = publication.querySelector(
            'option[value="keep"]'
        );

        const status = item
            ? getStatus(item)
            : "draft";

        keepOption.hidden = !item;

        keepOption.disabled = !item;

        if (publish) {

            publication.value = "now";

        } else if (
            status === "published" ||
            status === "archived" ||
            status === "expired"
        ) {

            publication.value = "keep";

        } else if (status === "scheduled") {

            publication.value = "scheduled";

        } else {

            publication.value = "draft";

        }

        el("announcement-publish-at").value =

            item?.publishAt !== null &&
            item?.publishAt !== undefined

                ? toDateInput(item.publishAt)

                : toDateInput(Date.now() + 3600000);

        el("announcement-expires-at").value =

            item?.expiresAt !== null &&
            item?.expiresAt !== undefined &&
            !(publish && item.expiresAt <= Date.now())

                ? toDateInput(item.expiresAt)

                : "";

        clearError();

        updateCounter();

        updatePublicationFields();

        modal.showModal();

        el("announcement-title").focus();

        icons();

    }

    // =====================================
    // READ AND VALIDATE FORM
    // =====================================

    function readContent() {

        const title = el(
            "announcement-title"
        ).value.trim();

        const message = el(
            "announcement-message"
        ).value.trim();

        const type = el(
            "announcement-type"
        ).value;

        const priority = el(
            "announcement-priority"
        ).value;

        if (!title || title.length > 180) {

            showError(
                "Enter a title between 1 and 180 characters."
            );

            return null;

        }

        if (!message || message.length > 1000) {

            showError(
                "Enter a message between 1 and 1000 characters."
            );

            return null;

        }

        if (
            !Object.hasOwn(TYPES, type) ||
            !Object.hasOwn(PRIORITIES, priority)
        ) {

            showError("Invalid announcement settings.");

            return null;

        }

        return {

            title,

            message,

            type,

            priority,

            category: el("announcement-category").value,
            target_user_ids: Array.from(el("announcement-audience").selectedOptions, o => o.value)

        };

    }

    // =====================================
    // SAVE ANNOUNCEMENT
    // =====================================

    function saveAnnouncement(event) {
        event.preventDefault();
        return submitOnce(event.currentTarget, saveAnnouncementOnce);
    }

    async function saveAnnouncementOnce() {

        clearError();

        const content = readContent();

        if (!content) return;

        announcements = loadAnnouncements();

        const existing = announcements.find(
            item => item.id === editingId
        );

        if (editingId && !existing) {

            showError(
                "This announcement no longer exists."
            );

            return;

        }

        const mode = el(
            "announcement-publication"
        ).value;

        const now = Date.now();

        let status = "draft";

        let publishAt = null;

        let expiresAt = null;

        if (mode === "now") {

            status = "published";

            publishAt = now;

        } else if (mode === "scheduled") {

            publishAt = parseDateInput(
                el("announcement-publish-at").value
            );

            if (
                !Number.isFinite(publishAt) ||
                publishAt <= now
            ) {

                showError(
                    "Publication must be scheduled in the future."
                );

                return;

            }

            status = "scheduled";

        } else if (mode === "keep" && existing) {

            status = existing.status;

            publishAt = existing.publishAt;

        } else if (mode !== "draft") {

            showError("Invalid publication mode.");

            return;

        }

        const expirationValue = el(
            "announcement-expires-at"
        ).value;

        if (expirationValue) {

            expiresAt = parseDateInput(expirationValue);

            if (!Number.isFinite(expiresAt)) {

                showError("Enter a valid expiration date.");

                return;

            }

            const unchangedExpiration =

                existing &&
                existing.expiresAt !== null &&
                toDateInput(existing.expiresAt) ===
                    expirationValue;

            const preservePastExpiration =

                mode === "keep" &&
                unchangedExpiration;

            if (
                expiresAt <= now &&
                !preservePastExpiration
            ) {

                showError(
                    "Expiration must be in the future."
                );

                return;

            }

            if (
                publishAt !== null &&
                expiresAt <= publishAt
            ) {

                showError(
                    "Expiration must be after publication."
                );

                return;

            }

        }

        const item = {
            ...existing,
            id: existing?.id || generateId(),

            ...content,

            status,

            publishAt,

            expiresAt,

            createdAt: existing?.createdAt || now,

            updatedAt: now

        };

        if (
            mode === "now" ||
            mode === "scheduled"
        ) {

            const confirmed = window.confirm(

                mode === "now"

                ? `Publish "${item.title}" to ${item.target_user_ids.length || "all"} participants?`

                    : `Schedule "${item.title}" for ${formatDate(publishAt)}?`

            );

            if (!confirmed) return;

        }

        const next = [

            ...announcements.filter(
                announcement => announcement.id !== item.id
            ),

            item

        ];

        if (!await commitAnnouncements(next)) {

            showError(
                "The announcement could not be saved."
            );

            return;

        }

        const wasEditing = Boolean(editingId);

        modal.close();

        editingId = null;

        activeFilter = "all";

        searchQuery = "";

        el("announcement-search").value = "";

        renderAll();

        const effectiveStatus = getStatus(item);

        const messages = {

            published: "Announcement published.",

            scheduled: "Announcement scheduled.",

            draft: "Draft saved successfully.",

            archived: "Archived announcement updated.",

            expired: "Expired announcement updated."

        };

        activity(

            `${wasEditing ? "Updated" : "Created"} announcement: ` +
            `${item.title} (${STATUSES[effectiveStatus]}).`

        );

        notify(messages[effectiveStatus]);

    }

    // =====================================
    // PREVIEW
    // =====================================

    function openPreview(item) {

        const container = el(
            "announcement-preview-content"
        );

        const icon = item.priority === "urgent"

            ? "triangle-alert"

            : item.priority === "important"

                ? "info"

                : "megaphone";

        if (item.type === "popup") {

            container.innerHTML = `

                <div
                    class="announcement-preview-popup ${item.priority}"
                >

                    <div class="announcement-preview-icon">

                        <i data-lucide="${icon}"></i>

                    </div>

                    <h3>

                        ${escapeHTML(item.title)}

                    </h3>

                    <p>${escapeHTML(item.message)}</p>

                    <button
                        type="button"
                        class="primary-button"
                        id="announcement-preview-got-it"
                    >

                        Got it

                    </button>

                </div>

            `;

            el("announcement-preview-got-it")
                .addEventListener("click", () => {

                    previewModal.close();

                });

        } else {

            container.innerHTML = `

                <div class="announcement-preview-notification">

                    <div class="announcement-preview-notification-header">

                        <i data-lucide="bell"></i>

                        REVOLUTION · Now

                    </div>

                    <h3>

                        ${escapeHTML(item.title)}

                    </h3>

                    <p>${escapeHTML(item.message)}</p>

                    <span
                        class="announcement-priority ${item.priority}"
                        style="margin-top:12px"
                    >

                        ${PRIORITIES[item.priority]}

                    </span>

                </div>

            `;

        }

        if (!previewModal.open) {
            previewModal.showModal();
        }

        icons();

    }

    function previewForm() {

        clearError();

        const item = readContent();

        if (!item) return;

        openPreview(item);

    }

    // =====================================
    // UNPUBLISH
    // =====================================

    async function archiveAnnouncement(id) {

        announcements = loadAnnouncements();

        const item = announcements.find(
            announcement => announcement.id === id
        );

        if (!item) return;

        const confirmed = window.confirm(

            `Unpublish "${item.title}"? ` +
            "It will no longer be included in the active announcements."

        );

        if (!confirmed) return;

        const next = announcements.map(announcement =>

            announcement.id === id

                ? {

                    ...announcement,

                    status: "archived",

                    updatedAt: Date.now()

                }

                : announcement

        );

        if (!await commitAnnouncements(next)) return;

        renderAll();

        activity(
            `Unpublished announcement: ${item.title}.`
        );

        notify("Announcement unpublished.");

    }

    // =====================================
    // DELETE
    // =====================================

    async function deleteAnnouncement(id) {

        announcements = loadAnnouncements();

        const item = announcements.find(
            announcement => announcement.id === id
        );

        if (!item) return;

        const confirmed = window.confirm(

            `Deactivate "${item.title}"?`

        );

        if (!confirmed) return;

        const next = announcements.filter(
            announcement => announcement.id !== id
        );

        if (!await commitAnnouncements(next)) return;

        announcements.push({...item, status:"archived"});
        renderAll();

        activity(
            `Archived announcement: ${item.title}.`
        );

        notify("Announcement archived.");

    }

    // =====================================
    // EVENTS
    // =====================================

    function bindEvents() {

        el("announcement-create").addEventListener(

            "click",

            () => openEditor()

        );

        el("announcement-empty-create").addEventListener(

            "click",

            () => openEditor()

        );

        el("announcement-close-modal").addEventListener(

            "click",

            () => modal.close()

        );

        el("announcement-cancel").addEventListener(

            "click",

            () => modal.close()

        );

        el("announcement-close-preview").addEventListener(

            "click",

            () => previewModal.close()

        );

        el("announcement-preview-done").addEventListener(

            "click",

            () => previewModal.close()

        );

        el("announcement-form").addEventListener(

            "submit",

            saveAnnouncement

        );

        el("announcement-form").addEventListener(

            "input",

            clearError

        );

        el("announcement-message").addEventListener(

            "input",

            updateCounter

        );

        el("announcement-publication").addEventListener(

            "change",

            updatePublicationFields

        );

        el("announcement-preview-button").addEventListener(

            "click",

            previewForm

        );

        el("announcement-search").addEventListener(

            "input",

            event => {

                searchQuery =
                    event.target.value.trim().toLowerCase();

                renderList();

            }

        );

        el("announcement-filters").addEventListener(

            "click",

            event => {

                const button = event.target.closest(
                    "[data-announcement-filter]"
                );

                if (!button) return;

                activeFilter =
                    button.dataset.announcementFilter;

                renderFilters();

                renderList();

            }

        );

        el("announcement-list").addEventListener(

            "click",

            event => {

                const button = event.target.closest(
                    "[data-announcement-action]"
                );

                if (!button) return;

                const id = button.dataset.announcementId;

                const item = announcements.find(
                    announcement => announcement.id === id
                );

                if (!item) return;

                const action =
                    button.dataset.announcementAction;

                if (action === "preview") {

                    openPreview(item);

                } else if (action === "edit") {

                    openEditor(item);

                } else if (action === "publish") {

                    openEditor(item, true);

                } else if (action === "archive") {

                    archiveAnnouncement(id);

                } else if (action === "delete") {

                    deleteAnnouncement(id);

                }

            }

        );

        modal.addEventListener("close", () => {

            editingId = null;

            if (previewModal.open) {
                previewModal.close();
            }

        });

    }

    // =====================================
    // AUTOMATIC STATUS REFRESH
    // =====================================

    let lastStatusSignature = "";

    async function refreshStatuses() {
        if (!section || section.hidden || modal?.open || document.hidden) return;
        const previous = announcements;
        if (previous.some(item => item.status === "scheduled" && item.publishAt <= Date.now())) {
            try {
                const rows = await HackstageAPI.getAll("/api/v1/admin/notifications");
                if (announcements !== previous || modal?.open) return;
                announcements = rows.map(fromApiAnnouncement);
            } catch (error) { notify(error.message); return; }
        }

        const signature = getAnnouncements()

            .map(item =>
                `${item.id}:${item.effectiveStatus}`
            )

            .join("|");

        if (signature === lastStatusSignature) {
            return;
        }

        lastStatusSignature = signature;

        if (section && !section.hidden) {

            renderAll();

        }

        window.dispatchEvent(
            new CustomEvent(
                "festival:announcement-status-changed",
                {
                    detail: getPublicAnnouncements()
                }
            )
        );

    }

    // =====================================
    // STORAGE SYNCHRONIZATION
    // =====================================

    window.addEventListener("festival:announcements-changed", () => {
        if (section && !section.hidden) renderAll();
        refreshStatuses();
    });

    // =====================================
    // INITIALIZATION
    // =====================================

    async function init() {
        const festival = await HackstageAPI.get("/api/v1/festivals/active");
        TIME_ZONE = festival.timezone;
        formatter = buildFormatter();
        if (!section) {

            createSection();

            createModals();

            bindEvents();

        }

        try {
            const [rows, people] = await Promise.all([
                HackstageAPI.getAll("/api/v1/admin/notifications"), HackstageAPI.getAll("/api/v1/participants")
            ]);
            participants = people.filter(p => p.status === "active");
            announcements = rows.map(fromApiAnnouncement);
            section.hidden = false;
            renderAll();
        } catch (error) {
            showModuleError("Announcements", "the notifications API", error);
        }

    }

    function deactivate() {

        if (section) {
            section.hidden = true;
        }

        if (previewModal?.open) {
            previewModal.close();
        }

        if (modal?.open) {
            modal.close();
        }

    }

    // =====================================
    // PUBLIC API
    // =====================================

    return {

        init,

        deactivate,

        getAnnouncements,

        getPublicAnnouncements,

        getPublicNotifications,

        getPublicPopups,

        refreshStatuses

    };

})();


// Check the scheduler's persisted status instead of publishing from the browser clock.
setInterval(Announcements.refreshStatuses, 10000);
document.addEventListener("visibilitychange", () => {
    if (!document.hidden) Announcements.refreshStatuses();
});
