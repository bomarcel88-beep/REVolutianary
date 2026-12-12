
"use strict";

const Schedule = (() => {

    const STORAGE_KEY = "revolution_schedule_v1";

    const TIME_ZONE = "Europe/Bucharest";

    const STAGE_COLORS = [
        "#a78bfa",
        "#60a5fa",
        "#f472b6",
        "#34d399",
        "#fb923c",
        "#facc15"
    ];

    let performances = [];
    let apiArtists = [];
    let apiStages = [];

    let section = null;
    let modal = null;
    let infoModal = null;

    let editingId = null;

    let selectedDay = "all";
    let selectedStage = "all";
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

        return `performance-${Date.now()}-${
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
    // FESTIVAL TIME
    // =====================================

    const festivalFormatter = new Intl.DateTimeFormat(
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

    function festivalParts(timestamp = Date.now()) {

        const parts = {};

        festivalFormatter
            .formatToParts(new Date(timestamp))
            .forEach(part => {

                if (part.type !== "literal") {
                    parts[part.type] = part.value;
                }

            });

        return parts;

    }

    function festivalDate(timestamp = Date.now()) {

        const p = festivalParts(timestamp);

        return `${p.year}-${p.month}-${p.day}`;

    }

    function festivalTime(timestamp) {

        const p = festivalParts(timestamp);

        return `${p.hour}:${p.minute}`;

    }

    function parseFestivalTime(date, time) {

        if (
            !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
            !/^\d{2}:\d{2}$/.test(time)
        ) {
            return NaN;
        }

        const target = Date.parse(
            `${date}T${time}:00Z`
        );

        if (!Number.isFinite(target)) {
            return NaN;
        }

        // Convert Romania local time to UTC timestamp.

        let timestamp = target;

        for (let i = 0; i < 4; i++) {

            const p = festivalParts(timestamp);

            const represented = Date.parse(
                `${p.year}-${p.month}-${p.day}T` +
                `${p.hour}:${p.minute}:${p.second}Z`
            );

            const difference = target - represented;

            timestamp += difference;

            if (difference === 0) break;

        }

        // Reject invalid or nonexistent local times.

        if (
            festivalDate(timestamp) !== date ||
            festivalTime(timestamp) !== time
        ) {
            return NaN;
        }

        return timestamp;

    }

    function formatDay(date, short = false) {

        const timestamp = Date.parse(
            `${date}T12:00:00Z`
        );

        return new Intl.DateTimeFormat("en-GB", {
            timeZone: "UTC",
            weekday: short ? "short" : "long",
            day: "numeric",
            month: short ? "short" : "long",
            ...(!short ? { year: "numeric" } : {})
        }).format(timestamp);

    }

    function formatDuration(startAt, endAt) {

        const minutes = Math.round(
            (endAt - startAt) / 60000
        );

        const hours = Math.floor(minutes / 60);

        const remaining = minutes % 60;

        if (!hours) {
            return `${remaining} min`;
        }

        return remaining
            ? `${hours}h ${remaining}m`
            : `${hours}h`;

    }

    // =====================================
    // STORAGE
    // =====================================

    function loadPerformances() {
        return performances.map(item => ({ ...item }));
    }

    function fromApiPerformance(row) {
        return {
            ...row,
            id: String(row.id),
            artistId: String(row.artist_id),
            stageId: String(row.stage_id),
            startAt: Date.parse(row.start_time),
            endAt: Date.parse(row.end_time),
            apiStatus: row.status || "PUBLISHED",
            createdAt: Date.parse(row.created_at || "") || Date.now(),
            updatedAt: Date.parse(row.updated_at || "") || Date.now()
        };
    }

    async function commitPerformances(next) {
        try {
            performances = await window.HackstageAPI.syncCollection({
                current: performances,
                next,
                createPath: "/api/v1/admin/schedule/events",
                updatePath: item => `/api/v1/admin/schedule/events/${item.id}`,
                deletePath: item => `/api/v1/admin/schedule/events/${item.id}`,
                toPayload: item => ({
                    artist_id: item.artistId,
                    stage_id: item.stageId,
                    start_time: new Date(item.startAt).toISOString(),
                    end_time: new Date(item.endAt).toISOString(),
                    description: item.description || null,
                    status: item.apiStatus || "PUBLISHED"
                }),
                fromResponse: response => fromApiPerformance(response)
            });
            window.dispatchEvent(new CustomEvent("festival:schedule-changed", { detail: getPerformances() }));
            return true;
        } catch (error) {
            console.error("Could not save schedule.", error);
            notify(`Could not save schedule: ${error.message}`);
            return false;
        }
    }

    // =====================================
    // ARTISTS AND STAGES
    // =====================================

    function getArtists() {

        if (typeof Artists === "undefined") {
            return [];
        }

        const loaded = Artists.getArtists();
        return loaded.length ? loaded : apiArtists;

    }

    function getStages() {

        if (typeof FestivalMap === "undefined") {
            return [];
        }

        const loaded = FestivalMap.getLocations().filter(
            location => location.category === "stage"
        );
        return loaded.length ? loaded : apiStages;

    }

    function getPublishedStages() {

        return getStages().filter(
            stage => stage.status === "active"
        );

    }

    function getArtist(id) {

        return getArtists().find(
            artist => artist.id === id
        ) || null;

    }

    function getStage(id) {

        return getStages().find(
            stage => stage.id === id
        ) || null;

    }

    function getStageColor(id) {

        let hash = 0;

        for (const character of String(id)) {

            hash = (
                hash * 31 + character.charCodeAt(0)
            ) >>> 0;

        }

        return STAGE_COLORS[
            hash % STAGE_COLORS.length
        ];

    }

    function isPublishedPerformance(performance) {

        const artist = getArtist(performance.artistId);

        const stage = getStage(performance.stageId);

        return Boolean(
            artist &&
            stage &&
            stage.status === "active"
        );

    }

    // =====================================
    // CHRONOLOGICAL ORDER
    // =====================================

    function getPerformances() {

        return performances
            .map(item => ({ ...item }))
            .sort((a, b) =>

                a.startAt - b.startAt ||

                a.endAt - b.endAt ||

                a.id.localeCompare(b.id)

            );

    }

    function getPublicSchedule() {

        return getPerformances()
            .filter(isPublishedPerformance)
            .map(performance => {

                const artist = getArtist(
                    performance.artistId
                );

                const stage = getStage(
                    performance.stageId
                );

                return {

                    ...performance,

                    date: festivalDate(
                        performance.startAt
                    ),

                    startTime: festivalTime(
                        performance.startAt
                    ),

                    endTime: festivalTime(
                        performance.endAt
                    ),

                    artist: { ...artist },

                    stage: { ...stage }

                };

            });

    }

    function groupByDay(items) {

        const groups = new Map();

        items.forEach(item => {

            const date = festivalDate(item.startAt);

            if (!groups.has(date)) {
                groups.set(date, []);
            }

            groups.get(date).push(item);

        });

        return [...groups.entries()]
            .sort((a, b) => a[0].localeCompare(b[0]));

    }

    // =====================================
    // STATUS
    // =====================================

    function getStatus(performance) {

        if (!isPublishedPerformance(performance)) {

            return {
                label: "Needs attention",
                className: "invalid"
            };

        }

        const now = Date.now();

        if (now >= performance.endAt) {

            return {
                label: "Finished",
                className: "finished"
            };

        }

        if (now >= performance.startAt) {

            return {
                label: "Live now",
                className: "live"
            };

        }

        return {
            label: "Upcoming",
            className: "upcoming"
        };

    }

    function statusHTML(performance) {

        const status = getStatus(performance);

        return `
            <span class="schedule-status ${status.className}"
                  data-schedule-status="${escapeHTML(performance.id)}">

                ${status.label}

            </span>
        `;

    }

    // =====================================
    // MODULE INTERFACE
    // =====================================

    function createSection() {

        section = document.createElement("section");

        section.id = "schedule-content";

        section.hidden = true;

        section.innerHTML = `

            <div class="schedule-stats">

                <article class="schedule-stat">

                    <div class="schedule-stat-icon">
                        <i data-lucide="calendar-days"></i>
                    </div>

                    <div class="schedule-stat-info">
                        <span>Performances</span>
                        <strong id="schedule-total">0</strong>
                    </div>

                </article>

                <article class="schedule-stat">

                    <div class="schedule-stat-icon">
                        <i data-lucide="mic-vocal"></i>
                    </div>

                    <div class="schedule-stat-info">
                        <span>Published stages</span>
                        <strong id="schedule-stages">0</strong>
                    </div>

                </article>

                <article class="schedule-stat">

                    <div class="schedule-stat-icon">
                        <i data-lucide="calendar-range"></i>
                    </div>

                    <div class="schedule-stat-info">
                        <span>Festival days</span>
                        <strong id="schedule-days-count">0</strong>
                    </div>

                </article>

                <article class="schedule-stat">

                    <div class="schedule-stat-icon">
                        <i data-lucide="radio"></i>
                    </div>

                    <div class="schedule-stat-info">
                        <span>Live now</span>
                        <strong id="schedule-live-count">0</strong>
                    </div>

                </article>

            </div>

            <div class="schedule-toolbar">

                <div class="schedule-filters">

                    <div class="schedule-search">

                        <i data-lucide="search"></i>

                        <input
                            type="search"
                            id="schedule-search-input"
                            placeholder="Search artists or stages..."
                            aria-label="Search schedule"
                        >

                    </div>

                    <select
                        class="schedule-select"
                        id="schedule-stage-filter"
                        aria-label="Filter by stage"
                    >
                        <option value="all">
                            All stages
                        </option>
                    </select>

                </div>

                <button
                    type="button"
                    class="primary-button schedule-add-button"
                    id="schedule-add-button"
                >

                    <i data-lucide="plus"></i>
                    Add performance

                </button>

            </div>

            <div
                class="schedule-days"
                id="schedule-day-filters"
            ></div>

            <div id="schedule-timeline-container"></div>

            <div
                class="schedule-empty"
                id="schedule-empty"
                hidden
            >

                <div class="schedule-empty-icon">
                    <i data-lucide="calendar-days"></i>
                </div>

                <h3 id="schedule-empty-title">
                    No performances scheduled
                </h3>

                <p id="schedule-empty-description">
                    Create your festival schedule.
                </p>

                <button
                    type="button"
                    class="primary-button"
                    id="schedule-empty-action"
                >

                    <i data-lucide="plus"></i>
                    Add performance

                </button>

            </div>

        `;

        el("module-content").before(section);

    }

    // =====================================
    // MODALS
    // =====================================

    function createModals() {

        modal = document.createElement("dialog");

        modal.id = "schedule-modal";

        modal.className = "schedule-modal";

        modal.setAttribute(
            "aria-labelledby",
            "schedule-modal-title"
        );

        modal.innerHTML = `

            <div class="schedule-modal-header">

                <div>

                    <h2 id="schedule-modal-title">
                        Add performance
                    </h2>

                    <p>
                        Assign an artist to a festival stage.
                    </p>

                </div>

                <button
                    type="button"
                    class="icon-button"
                    id="schedule-close-modal"
                    aria-label="Close dialog"
                >

                    <i data-lucide="x"></i>

                </button>

            </div>

            <form id="schedule-form">

                <div class="schedule-field">

                    <label for="schedule-artist">
                        Artist
                    </label>

                    <select
                        id="schedule-artist"
                        required
                    ></select>

                </div>

                <div
                    id="schedule-artist-preview"
                    class="schedule-artist-preview"
                    hidden
                ></div>

                <div class="schedule-field">

                    <label for="schedule-stage">
                        Stage
                    </label>

                    <select
                        id="schedule-stage"
                        required
                    ></select>

                </div>

                <div class="schedule-time-grid">

                    <div class="schedule-field">

                        <label for="schedule-start-date">
                            Start date
                        </label>

                        <input
                            type="date"
                            id="schedule-start-date"
                            required
                        >

                    </div>

                    <div class="schedule-field">

                        <label for="schedule-start-time">
                            Start time
                        </label>

                        <input
                            type="time"
                            id="schedule-start-time"
                            required
                        >

                    </div>

                </div>

                <div class="schedule-time-grid">

                    <div class="schedule-field">

                        <label for="schedule-end-date">
                            End date
                        </label>

                        <input
                            type="date"
                            id="schedule-end-date"
                            required
                        >

                    </div>

                    <div class="schedule-field">

                        <label for="schedule-end-time">
                            End time
                        </label>

                        <input
                            type="time"
                            id="schedule-end-time"
                            required
                        >

                    </div>

                </div>

                <p class="schedule-form-hint">

                    Festival time: Europe/Bucharest.

                    For performances ending after midnight,
                    select the following date as the end date.

                </p>

                <div
                    class="schedule-error"
                    id="schedule-form-error"
                    role="alert"
                    hidden
                ></div>

                <div class="schedule-modal-footer">

                    <button
                        type="button"
                        class="secondary-button"
                        id="schedule-cancel-modal"
                    >
                        Cancel
                    </button>

                    <button
                        type="submit"
                        class="primary-button"
                    >

                        <i data-lucide="check"></i>
                        Save performance

                    </button>

                </div>

            </form>

        `;

        document.body.appendChild(modal);

        infoModal = document.createElement("dialog");

        infoModal.className =
            "schedule-modal schedule-info-modal";

        infoModal.setAttribute(
            "aria-labelledby",
            "schedule-info-title"
        );

        infoModal.innerHTML = `

            <div class="schedule-modal-header">

                <h2 id="schedule-info-title"></h2>

                <button
                    type="button"
                    class="icon-button"
                    id="schedule-info-close"
                    aria-label="Close message"
                >

                    <i data-lucide="x"></i>

                </button>

            </div>

            <div class="schedule-info-body">

                <p id="schedule-info-message"></p>

            </div>

            <div class="schedule-info-footer">

                <button
                    type="button"
                    class="secondary-button"
                    id="schedule-info-cancel"
                >
                    Close
                </button>

                <button
                    type="button"
                    class="primary-button"
                    id="schedule-info-action"
                    hidden
                ></button>

            </div>

        `;

        document.body.appendChild(infoModal);

    }

    // =====================================
    // INFORMATION DIALOG
    // =====================================

    function showInfo(title, message, action = null) {

        el("schedule-info-title").textContent = title;

        el("schedule-info-message").textContent = message;

        const button = el("schedule-info-action");

        button.hidden = !action;

        button.onclick = null;

        if (action) {

            button.textContent = action.label;

            button.onclick = () => {

                infoModal.close();

                action.callback();

            };

        }

        if (!infoModal.open) {
            infoModal.showModal();
        }

        icons();

    }

    // =====================================
    // STATISTICS
    // =====================================

    function updateStats() {

        const values = {

            "schedule-total": performances.length,

            "schedule-stages": getPublishedStages().length,

            "schedule-days-count": new Set(
                performances.map(item =>
                    festivalDate(item.startAt)
                )
            ).size,

            "schedule-live-count": performances.filter(
                item => getStatus(item).className === "live"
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
    // DAY FILTERS
    // =====================================

    function renderDayFilters() {

        const container = el("schedule-day-filters");

        const days = [
            ...new Set(
                performances.map(item =>
                    festivalDate(item.startAt)
                )
            )
        ].sort();

        if (
            selectedDay !== "all" &&
            !days.includes(selectedDay)
        ) {
            selectedDay = "all";
        }

        container.replaceChildren();

        const options = [

            {
                value: "all",
                label: "All days"
            },

            ...days.map((day, index) => ({

                value: day,

                label: `Day ${index + 1} · ${formatDay(day, true)}`

            }))

        ];

        options.forEach(option => {

            const button = document.createElement("button");

            button.type = "button";

            button.className = "schedule-day-button";

            button.dataset.scheduleDay = option.value;

            button.textContent = option.label;

            const active = selectedDay === option.value;

            button.classList.toggle("active", active);

            button.setAttribute(
                "aria-pressed",
                String(active)
            );

            container.appendChild(button);

        });

    }

    // =====================================
    // STAGE FILTER
    // =====================================

    function renderStageFilter() {

        const select = el("schedule-stage-filter");

        const stages = getStages();

        select.replaceChildren();

        const all = document.createElement("option");

        all.value = "all";
        all.textContent = "All stages";

        select.appendChild(all);

        stages.forEach(stage => {

            const option = document.createElement("option");

            option.value = stage.id;

            option.textContent = stage.name;

            select.appendChild(option);

        });

        if (
            selectedStage !== "all" &&
            !stages.some(stage =>
                stage.id === selectedStage
            )
        ) {
            selectedStage = "all";
        }

        select.value = selectedStage;

    }

    // =====================================
    // SEARCH AND FILTER
    // =====================================

    function getFilteredPerformances() {

        return getPerformances().filter(performance => {

            const artist = getArtist(
                performance.artistId
            );

            const stage = getStage(
                performance.stageId
            );

            if (
                selectedDay !== "all" &&
                festivalDate(performance.startAt) !== selectedDay
            ) {
                return false;
            }

            if (
                selectedStage !== "all" &&
                performance.stageId !== selectedStage
            ) {
                return false;
            }

            const searchable = [

                artist?.name || "Deleted artist",

                artist?.genre || "",

                stage?.name || "Deleted stage"

            ].join(" ").toLowerCase();

            return searchable.includes(searchQuery);

        });

    }

    // =====================================
    // ARTIST PHOTO
    // =====================================

    function photoHTML(artist) {

        const photo = artist?.photo;

        const validPhoto =

            typeof photo === "string" &&

            /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/
                .test(photo);

        return `

            <div class="schedule-artist-photo">

                ${validPhoto ? `

                    <img
                        src="${escapeHTML(photo)}"
                        alt="${escapeHTML(artist.name)}"
                        loading="lazy"
                        decoding="async"
                    >

                ` : `

                    <div class="schedule-photo-placeholder">

                        <i data-lucide="user-round"></i>

                    </div>

                `}

            </div>

        `;

    }

    // =====================================
    // PERFORMANCE CARD
    // =====================================

    function createPerformanceCard(performance, index) {

        const artist = getArtist(
            performance.artistId
        );

        const stage = getStage(
            performance.stageId
        );

        const color = getStageColor(
            performance.stageId
        );

        const startDay = festivalDate(
            performance.startAt
        );

        const endDay = festivalDate(
            performance.endAt
        );

        const endLabel =

            festivalTime(performance.endAt) +

            (
                startDay !== endDay

                    ? ` · ${formatDay(endDay, true)}`

                    : ""
            );

        return `

            <li class="schedule-timeline-item">

                <div
                    class="schedule-order"
                    aria-hidden="true"
                >
                    ${String(index + 1).padStart(2, "0")}
                </div>

                <article
                    class="schedule-performance"
                    style="--stage-color:${color}"
                >

                    <div class="schedule-time">

                        <strong class="schedule-start-time">

                            ${festivalTime(performance.startAt)}

                        </strong>

                        <span class="schedule-end-time">

                            ${escapeHTML(endLabel)}

                        </span>

                        <span class="schedule-duration">

                            ${formatDuration(
                                performance.startAt,
                                performance.endAt
                            )}

                        </span>

                    </div>

                    ${photoHTML(artist)}

                    <div class="schedule-artist-info">

                        <h3>

                            ${escapeHTML(
                                artist?.name || "Deleted artist"
                            )}

                        </h3>

                        <p class="schedule-artist-genre">

                            ${escapeHTML(
                                artist?.genre || "Artist unavailable"
                            )}

                        </p>

                        <span class="schedule-stage">

                            <i data-lucide="map-pin"></i>

                            ${escapeHTML(
                                stage?.name || "Deleted stage"
                            )}

                            ${stage?.status === "inactive"
                                ? " · Hidden"
                                : ""}

                        </span>

                    </div>

                    ${statusHTML(performance)}

                    <div class="schedule-actions">

                        <button
                            type="button"
                            class="schedule-action"
                            data-schedule-action="edit"
                            data-performance-id="${escapeHTML(performance.id)}"
                            aria-label="Edit performance"
                            title="Edit performance"
                        >

                            <i data-lucide="pencil"></i>

                        </button>

                        <button
                            type="button"
                            class="schedule-action danger"
                            data-schedule-action="delete"
                            data-performance-id="${escapeHTML(performance.id)}"
                            aria-label="Delete performance"
                            title="Delete performance"
                        >

                            <i data-lucide="trash-2"></i>

                        </button>

                    </div>

                </article>

            </li>

        `;

    }

    // =====================================
    // RENDER TIMELINE
    // =====================================

    function renderTimeline() {

        const container = el(
            "schedule-timeline-container"
        );

        const empty = el("schedule-empty");

        const filtered = getFilteredPerformances();

        const groups = groupByDay(filtered);

        container.replaceChildren();

        container.hidden = !filtered.length;

        empty.hidden = Boolean(filtered.length);

        if (!filtered.length) {

            const hasPerformances =
                performances.length > 0;

            el("schedule-empty-title").textContent =

                hasPerformances

                    ? "No matching performances"

                    : "No performances scheduled";

            el("schedule-empty-description").textContent =

                hasPerformances

                    ? "Try another day, stage or search."

                    : "Add artists and assign them to festival stages.";

            el("schedule-empty-action").hidden =
                hasPerformances;

            icons();

            return;

        }

        groups.forEach(([date, items]) => {

            const group = document.createElement("section");

            group.className = "schedule-day-group";

            group.innerHTML = `

                <div class="schedule-day-header">

                    <div class="schedule-day-icon">

                        <i data-lucide="calendar-days"></i>

                    </div>

                    <div>

                        <h2>${escapeHTML(formatDay(date))}</h2>

                        <p>${items.length} performances</p>

                    </div>

                    <div class="schedule-day-line"></div>

                </div>

                <ol class="schedule-timeline">

                    ${items.map(
                        createPerformanceCard
                    ).join("")}

                </ol>

            `;

            container.appendChild(group);

        });

        icons();

    }

    function renderAll() {

        updateStats();

        if (!section) return;

        renderDayFilters();

        renderStageFilter();

        renderTimeline();

    }

    // =====================================
    // ADD PERFORMANCE CHECKS
    // =====================================

    function handleAddPerformance() {

        const artists = getArtists();

        const stages = getPublishedStages();

        if (!artists.length) {

            showInfo(

                "No artists available",

                "Add at least one artist in Artists Management before creating a performance.",

                {
                    label: "Open Artists",

                    callback: () =>
                        requestNavigation("artists")
                }

            );

            return;

        }

        if (!stages.length) {

            showInfo(

                "No published stages",

                "Add or publish at least one stage on the Festival Map before creating a performance.",

                {
                    label: "Open Festival Map",

                    callback: () =>
                        requestNavigation("map")
                }

            );

            return;

        }

        openEditor();

    }

    // =====================================
    // SELECT OPTIONS
    // =====================================

    function populateSelect(
        select,
        items,
        placeholder,
        selectedId
    ) {

        select.replaceChildren();

        const empty = document.createElement("option");

        empty.value = "";

        empty.textContent = placeholder;

        empty.disabled = true;

        select.appendChild(empty);

        items.forEach(item => {

            const option = document.createElement("option");

            option.value = item.id;

            option.textContent = item.name;

            select.appendChild(option);

        });

        select.value = items.some(
            item => item.id === selectedId
        ) ? selectedId : "";

    }

    // =====================================
    // ARTIST PREVIEW
    // =====================================

    function renderArtistPreview() {

        const artist = getArtist(
            el("schedule-artist").value
        );

        const preview = el(
            "schedule-artist-preview"
        );

        preview.hidden = !artist;

        if (!artist) {

            preview.replaceChildren();

            return;

        }

        preview.innerHTML = `

            ${photoHTML(artist)}

            <div>

                <strong>
                    ${escapeHTML(artist.name)}
                </strong>

                <p>
                    ${escapeHTML(artist.genre)}
                </p>

            </div>

        `;

        icons();

    }

    // =====================================
    // FORM ERROR
    // =====================================

    function showError(message) {

        const error = el("schedule-form-error");

        error.textContent = message;

        error.hidden = false;

    }

    function clearError() {

        const error = el("schedule-form-error");

        error.textContent = "";

        error.hidden = true;

    }

    // =====================================
    // OPEN EDITOR
    // =====================================

    function openEditor(performance = null) {

        if (modal.open) return;

        editingId = performance?.id || null;

        el("schedule-form").reset();

        el("schedule-modal-title").textContent =

            performance

                ? "Edit performance"

                : "Add performance";

        populateSelect(

            el("schedule-artist"),

            getArtists().sort(
                (a, b) => a.name.localeCompare(b.name)
            ),

            "Select artist",

            performance?.artistId

        );

        populateSelect(

            el("schedule-stage"),

            getPublishedStages(),

            "Select stage",

            performance?.stageId

        );

        const defaultDate =

            selectedDay !== "all"

                ? selectedDay

                : festivalDate();

        el("schedule-start-date").value =

            performance

                ? festivalDate(performance.startAt)

                : defaultDate;

        el("schedule-end-date").value =

            performance

                ? festivalDate(performance.endAt)

                : defaultDate;

        el("schedule-start-time").value =

            performance

                ? festivalTime(performance.startAt)

                : "18:00";

        el("schedule-end-time").value =

            performance

                ? festivalTime(performance.endAt)

                : "19:00";

        clearError();

        renderArtistPreview();

        modal.showModal();

        if (
            performance &&
            !isPublishedPerformance(performance)
        ) {

            showError(
                "The original artist or stage is unavailable. Select a valid replacement."
            );

        }

        icons();

    }

    // =====================================
    // CONFLICT VALIDATION
    // =====================================

    function findConflict(candidate) {

        for (const existing of performances) {

            if (existing.id === candidate.id) {
                continue;
            }

            const overlaps =

                candidate.startAt < existing.endAt &&

                candidate.endAt > existing.startAt;

            if (!overlaps) continue;

            if (existing.stageId === candidate.stageId) {

                const artist = getArtist(
                    existing.artistId
                );

                return {

                    type: "stage",

                    message:
                        `This stage is already booked by ${
                            artist?.name || "another performance"
                        } from ${
                            festivalTime(existing.startAt)
                        } to ${
                            festivalTime(existing.endAt)
                        }.`

                };

            }

            if (existing.artistId === candidate.artistId) {

                const stage = getStage(
                    existing.stageId
                );

                return {

                    type: "artist",

                    message:
                        `This artist already has a performance on ${
                            stage?.name || "another stage"
                        } from ${
                            festivalTime(existing.startAt)
                        } to ${
                            festivalTime(existing.endAt)
                        }.`

                };

            }

        }

        return null;

    }

    // =====================================
    // SAVE PERFORMANCE
    // =====================================

    async function savePerformance(event) {

        event.preventDefault();

        clearError();

        performances = loadPerformances();

        const artistId = el("schedule-artist").value;

        const stageId = el("schedule-stage").value;

        const artist = getArtist(artistId);

        const stage = getStage(stageId);

        if (!artist) {

            showError("Select a valid artist.");

            return;

        }

        if (!stage || stage.status !== "active") {

            showError("Select a published festival stage.");

            return;

        }

        const startDate = el(
            "schedule-start-date"
        ).value;

        const startTime = el(
            "schedule-start-time"
        ).value;

        const endDate = el(
            "schedule-end-date"
        ).value;

        const endTime = el(
            "schedule-end-time"
        ).value;

        const startAt = parseFestivalTime(
            startDate,
            startTime
        );

        const endAt = parseFestivalTime(
            endDate,
            endTime
        );

        if (
            !Number.isFinite(startAt) ||
            !Number.isFinite(endAt)
        ) {

            showError("Enter valid dates and times.");

            return;

        }

        if (endAt <= startAt) {

            showError(
                "End time must be after start time. For an overnight performance, select the following end date."
            );

            return;

        }

        const existing = performances.find(
            item => item.id === editingId
        );

        if (editingId && !existing) {

            showError(
                "This performance no longer exists."
            );

            return;

        }

        const performance = {

            id: editingId || generateId(),

            artistId,

            stageId,

            startAt,

            endAt,

            createdAt: existing?.createdAt || Date.now(),

            updatedAt: Date.now()

        };

        const conflict = findConflict(performance);

        if (conflict) {

            showError(conflict.message);

            return;

        }

        const next = [

            ...performances.filter(
                item => item.id !== performance.id
            ),

            performance

        ];

        if (!await commitPerformances(next)) {

            showError(
                "The performance could not be saved."
            );

            return;

        }

        const wasEditing = Boolean(editingId);

        editingId = null;

        modal.close();

        selectedDay = "all";

        selectedStage = "all";

        searchQuery = "";

        el("schedule-search-input").value = "";

        renderAll();

        updateOverview();

        activity(

            `${wasEditing ? "Updated" : "Scheduled"} ${
                artist.name
            } on ${stage.name} at ${
                festivalTime(startAt)
            }.`

        );

        notify(

            wasEditing

                ? "Performance updated successfully."

                : "Performance added successfully."

        );

    }

    // =====================================
    // DELETE PERFORMANCE
    // =====================================

    function deletePerformance(id) {

        const performance = performances.find(
            item => item.id === id
        );

        if (!performance) return;

        const artist = getArtist(
            performance.artistId
        );

        showInfo(

            "Delete performance?",

            `Remove ${
                artist?.name || "this artist"
            } from the schedule? The artist profile and stage will not be deleted.`,

            {

                label: "Delete performance",

                callback: async () => {

                    performances = loadPerformances();

                    const next = performances.filter(
                        item => item.id !== id
                    );

                    if (!await commitPerformances(next)) {
                        return;
                    }

                    renderAll();

                    updateOverview();

                    activity(
                        `Removed performance: ${
                            artist?.name || "Unknown artist"
                        }.`
                    );

                    notify("Performance deleted.");

                }

            }

        );

    }

    // =====================================
    // OVERVIEW INTEGRATION
    // =====================================

    function updateOverview() {

        const table = el("performances-table");

        if (!table) return;

        const now = Date.now();

        const upcoming = getPerformances()

            .filter(item =>

                item.startAt > now &&

                isPublishedPerformance(item)

            )

            .slice(0, 5);

        if (!upcoming.length) {

            table.innerHTML = `

                <tr>

                    <td colspan="4">

                        <div class="empty-state">

                            <div class="empty-icon">

                                <i data-lucide="calendar-days"></i>

                            </div>

                            <strong>
                                No upcoming performances
                            </strong>

                            <p>
                                Future performances will appear here.
                            </p>

                            <button
                                type="button"
                                class="text-button"
                                data-target="schedule"
                            >

                                Manage schedule

                                <i data-lucide="arrow-right"></i>

                            </button>

                        </div>

                    </td>

                </tr>

            `;

            icons();

            return;

        }

        table.innerHTML = upcoming.map(performance => {

            const artist = getArtist(
                performance.artistId
            );

            const stage = getStage(
                performance.stageId
            );

            return `

                <tr>

                    <td>

                        <div class="schedule-overview-artist">

                            ${photoHTML(artist)}

                            <div>

                                <strong>

                                    ${escapeHTML(artist.name)}

                                </strong>

                                <small>

                                    ${escapeHTML(artist.genre)}

                                </small>

                            </div>

                        </div>

                    </td>

                    <td>

                        ${escapeHTML(stage.name)}

                    </td>

                    <td>

                        <strong>

                            ${festivalTime(performance.startAt)}

                        </strong>

                        <small style="display:block;margin-top:4px">

                            ${escapeHTML(
                                formatDay(
                                    festivalDate(performance.startAt),
                                    true
                                )
                            )}

                        </small>

                    </td>

                    <td>

                        ${statusHTML(performance)}

                    </td>

                </tr>

            `;

        }).join("");

        icons();

    }

    // =====================================
    // LIVE STATUS UPDATE
    // =====================================

    function refreshStatuses() {

        updateStats();

        if (section && !section.hidden) {

            section.querySelectorAll(
                "[data-schedule-status]"
            ).forEach(element => {

                const performance = performances.find(
                    item => item.id ===
                        element.dataset.scheduleStatus
                );

                if (!performance) return;

                const status = getStatus(performance);

                element.className =
                    `schedule-status ${status.className}`;

                element.textContent = status.label;

            });

        }

        const overview = el("overview-content");

        if (overview && !overview.hidden) {
            updateOverview();
        }

    }

    // =====================================
    // EVENT LISTENERS
    // =====================================

    function bindEvents() {

        el("schedule-add-button").addEventListener(
            "click",
            handleAddPerformance
        );

        el("schedule-empty-action").addEventListener(
            "click",
            handleAddPerformance
        );

        el("schedule-close-modal").addEventListener(
            "click",
            () => modal.close()
        );

        el("schedule-cancel-modal").addEventListener(
            "click",
            () => modal.close()
        );

        el("schedule-info-close").addEventListener(
            "click",
            () => infoModal.close()
        );

        el("schedule-info-cancel").addEventListener(
            "click",
            () => infoModal.close()
        );

        el("schedule-form").addEventListener(
            "submit",
            savePerformance
        );

        el("schedule-form").addEventListener(
            "input",
            clearError
        );

        el("schedule-artist").addEventListener(
            "change",
            renderArtistPreview
        );

        el("schedule-start-date").addEventListener(
            "change",
            () => {

                const startDate = el(
                    "schedule-start-date"
                ).value;

                const endDate = el(
                    "schedule-end-date"
                );

                if (
                    !endDate.value ||
                    endDate.value < startDate
                ) {

                    endDate.value = startDate;

                }

            }
        );

        el("schedule-search-input").addEventListener(
            "input",
            event => {

                searchQuery =
                    event.target.value.trim().toLowerCase();

                renderTimeline();

            }
        );

        el("schedule-stage-filter").addEventListener(
            "change",
            event => {

                selectedStage = event.target.value;

                renderTimeline();

            }
        );

        el("schedule-day-filters").addEventListener(
            "click",
            event => {

                const button = event.target.closest(
                    "[data-schedule-day]"
                );

                if (!button) return;

                selectedDay =
                    button.dataset.scheduleDay;

                renderDayFilters();

                renderTimeline();

            }
        );

        el("schedule-timeline-container")
            .addEventListener("click", event => {

                const button = event.target.closest(
                    "[data-schedule-action]"
                );

                if (!button) return;

                const id = button.dataset.performanceId;

                const performance = performances.find(
                    item => item.id === id
                );

                if (!performance) return;

                if (
                    button.dataset.scheduleAction === "edit"
                ) {

                    openEditor(performance);

                }

                if (
                    button.dataset.scheduleAction === "delete"
                ) {

                    deletePerformance(id);

                }

            });

        modal.addEventListener("close", () => {

            editingId = null;

        });

    }

    // =====================================
    // SYNCHRONIZATION
    // =====================================

    function syncDependencies() {

        renderAll();

        updateOverview();

    }

    window.addEventListener(
        "festival:artists-changed",
        syncDependencies
    );

    window.addEventListener(
        "festival:locations-changed",
        syncDependencies
    );

    window.addEventListener("storage", event => {

        if (
            event.key === STORAGE_KEY ||
            event.key === null
        ) {

            performances = loadPerformances();

            syncDependencies();

        }

        if (
            event.key === "revolution_artists_v1" ||
            event.key === "revolution_festival_locations_v1"
        ) {

            // Allow existing module storage listeners
            // to update their data first.

            setTimeout(syncDependencies, 0);

        }

    });

    // =====================================
    // MODULE INITIALIZATION
    // =====================================

    async function init() {

        if (!section) {

            createSection();

            createModals();

            bindEvents();

        }

        try {
            const [artistRows, stageRows, performanceRows] = await Promise.all([
                window.HackstageAPI.getAll("/api/v1/admin/artists"),
                window.HackstageAPI.getAll("/api/v1/stages"),
                window.HackstageAPI.getAll("/api/v1/admin/schedule/events")
            ]);
            apiArtists = artistRows;
            apiStages = stageRows.map(row => ({
                ...row,
                category: "stage",
                lat: Number(row.latitude),
                lng: Number(row.longitude),
                status: row.is_active ? "active" : "inactive"
            }));
            performances = performanceRows.filter(row => row.status !== "CANCELLED").map(fromApiPerformance);
            section.hidden = false;
            renderAll();
        } catch (error) {
            showModuleError("Schedule", "the schedule, artists and stages APIs", error);
        }

    }

    function deactivate() {

        if (section) {
            section.hidden = true;
        }

        if (modal?.open) {
            modal.close();
        }

        if (infoModal?.open) {
            infoModal.close();
        }

    }

    // =====================================
    // PUBLIC API
    // =====================================

    return {

        init,

        deactivate,

        getPerformances,

        getPublicSchedule,

        updateOverview,

        refreshStatuses

    };

})();

// =====================================
// DASHBOARD INTEGRATION
// =====================================

(() => {

    const currentScript = document.currentScript;

    // Automatically load module CSS.

    const stylesheet = document.createElement("link");

    stylesheet.rel = "stylesheet";

    stylesheet.href = new URL(
        "./schedule.css",
        currentScript.src
    ).href;

    document.head.appendChild(stylesheet);

    function connectScheduleModule() {

        if (typeof navigateTo !== "function") {

            console.error(
                "Schedule: dashboard navigation unavailable."
            );

            return;

        }

        const originalNavigateTo = navigateTo;

        navigateTo = function (pageName) {

            Schedule.deactivate();

            originalNavigateTo(pageName);

            if (pageName === "schedule") {

                document.getElementById(
                    "module-content"
                ).hidden = true;

                Schedule.init();

            }

            Schedule.updateOverview();

        };

        Schedule.updateOverview();

        if (window.location.hash === "#schedule") {

            navigateTo("schedule");

        }

        // Refresh live and upcoming status every 15 seconds.

        setInterval(
            Schedule.refreshStatuses,
            15000
        );

        document.addEventListener(
            "visibilitychange",
            () => {

                if (!document.hidden) {
                    Schedule.refreshStatuses();
                }

            }
        );

    }

    if (document.readyState === "loading") {

        document.addEventListener(

            "DOMContentLoaded",

            connectScheduleModule,

            { once: true }

        );

    } else {

        connectScheduleModule();

    }

})();
