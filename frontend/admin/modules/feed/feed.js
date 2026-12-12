
"use strict";

const Feed = (() => {

    const STORAGE_KEY = "revolution_feed_posts_v1";
    const WALL_KEY = "revolution_wall_settings_v1";

    let posts = loadPosts();
    let wallSettings = loadWallSettings();

    let section = null;
    let postModal = null;
    let wallModal = null;

    let searchQuery = "";
    let activeFilter = "all";
    let sortMode = "newest";

    let previewIndex = 0;
    let previewTimer = null;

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

    function validImage(value) {

        return typeof value === "string" &&
            /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/
                .test(value);

    }

    function formatDate(value) {

        const date = new Date(value);

        if (Number.isNaN(date.getTime())) {
            return "Unknown date";
        }

        return date.toLocaleString("en-GB", {
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
            timeZone: "Europe/Bucharest"
        });

    }

    function normalizeCount(value) {

        const number = Number(value);

        return Number.isFinite(number)
            ? Math.max(0, Math.floor(number))
            : 0;

    }

    // =====================================
    // STORAGE
    // =====================================

    function loadPosts() {

        try {

            const saved = JSON.parse(
                localStorage.getItem(STORAGE_KEY) || "[]"
            );

            if (!Array.isArray(saved)) {
                return [];
            }

            return saved.filter(post =>

                post &&
                typeof post.id === "string" &&
                typeof post.userId === "string" &&
                typeof post.username === "string" &&
                Number.isFinite(post.createdAt)

            ).map(post => ({

                ...post,

                caption: typeof post.caption === "string"
                    ? post.caption
                    : "",

                image: validImage(post.image)
                    ? post.image
                    : "",

                likes: normalizeCount(post.likes),

                comments: normalizeCount(post.comments),

                status: [
                    "published",
                    "pending",
                    "hidden"
                ].includes(post.status)
                    ? post.status
                    : "pending",

                onWall: post.onWall === true

            }));

        } catch (error) {

            console.error("Could not load feed.", error);

            return [];

        }

    }

    function loadWallSettings() {

        const defaults = {
            enabled: false,
            mode: "manual",
            limit: 10,
            interval: 5
        };

        try {

            const saved = JSON.parse(
                localStorage.getItem(WALL_KEY) || "{}"
            );

            if (!saved || typeof saved !== "object") {
                return defaults;
            }

            return {

                enabled: saved.enabled === true,

                mode: saved.mode === "automatic"
                    ? "automatic"
                    : "manual",

                limit: [5, 10, 20].includes(saved.limit)
                    ? saved.limit
                    : 10,

                interval: [3, 5, 10, 15].includes(saved.interval)
                    ? saved.interval
                    : 5

            };

        } catch {

            return defaults;

        }

    }

    function commitPosts(nextPosts) {

        try {

            localStorage.setItem(
                STORAGE_KEY,
                JSON.stringify(nextPosts)
            );

            posts = nextPosts;

            window.dispatchEvent(
                new CustomEvent("festival:feed-changed", {
                    detail: getPosts()
                })
            );

            return true;

        } catch (error) {

            console.error(error);

            notify("Could not save feed changes.");

            return false;

        }

    }

    function commitWallSettings(nextSettings) {

        try {

            localStorage.setItem(
                WALL_KEY,
                JSON.stringify(nextSettings)
            );

            wallSettings = nextSettings;

            window.dispatchEvent(
                new CustomEvent("festival:wall-changed", {
                    detail: getWallSettings()
                })
            );

            return true;

        } catch (error) {

            console.error(error);

            notify("Could not save wall settings.");

            return false;

        }

    }

    function getPosts() {

        return JSON.parse(
            JSON.stringify(posts)
        );

    }

    function getPublicPosts() {

        return getPosts()
            .filter(post => post.status === "published")
            .sort((a, b) => b.createdAt - a.createdAt);

    }

    function getWallSettings() {

        return { ...wallSettings };

    }

    function getWallPosts() {

        const published = getPublicPosts()
            .filter(post => validImage(post.image));

        if (wallSettings.mode === "automatic") {

            return published
                .sort((a, b) =>
                    b.likes - a.likes ||
                    b.createdAt - a.createdAt
                )
                .slice(0, wallSettings.limit);

        }

        return published
            .filter(post => post.onWall)
            .sort((a, b) =>
                (b.wallAddedAt || 0) -
                (a.wallAddedAt || 0)
            );

    }

    function getLiveWallPosts() {

        return wallSettings.enabled
            ? getWallPosts()
            : [];

    }

    function getPost(id) {

        return posts.find(post => post.id === id);

    }

    // =====================================
    // CREATE SECTION
    // =====================================

    function createSection() {

        section = document.createElement("section");

        section.id = "feed-content";
        section.hidden = true;

        section.innerHTML = `

            <div class="feed-stats">

                <article class="feed-stat">
                    <div class="feed-stat-icon">
                        <i data-lucide="images"></i>
                    </div>
                    <div class="feed-stat-info">
                        <span>Total posts</span>
                        <strong id="feed-total">0</strong>
                    </div>
                </article>

                <article class="feed-stat">
                    <div class="feed-stat-icon green">
                        <i data-lucide="check-circle"></i>
                    </div>
                    <div class="feed-stat-info">
                        <span>Published</span>
                        <strong id="feed-published">0</strong>
                    </div>
                </article>

                <article class="feed-stat">
                    <div class="feed-stat-icon yellow">
                        <i data-lucide="clock"></i>
                    </div>
                    <div class="feed-stat-info">
                        <span>Pending review</span>
                        <strong id="feed-pending">0</strong>
                    </div>
                </article>

                <article class="feed-stat">
                    <div class="feed-stat-icon">
                        <i data-lucide="monitor"></i>
                    </div>
                    <div class="feed-stat-info">
                        <span>On festival wall</span>
                        <strong id="feed-wall-count">0</strong>
                    </div>
                </article>

            </div>

            <article class="feed-wall-panel">

                <div class="feed-wall-header">

                    <div class="feed-wall-identity">

                        <div class="feed-wall-icon">
                            <i data-lucide="monitor"></i>
                        </div>

                        <div>
                            <h2>Festival Live Wall</h2>
                            <p>
                                Display community photos
                                on festival screens.
                            </p>
                        </div>

                    </div>

                    <span
                        class="feed-wall-status"
                        id="feed-wall-status"
                    >
                        <span class="feed-status-dot"></span>
                        Offline
                    </span>

                </div>

                <div class="feed-wall-controls">

                    <div class="feed-wall-field">

                        <label for="feed-wall-mode">
                            Selection
                        </label>

                        <select
                            class="feed-select"
                            id="feed-wall-mode"
                        >
                            <option value="manual">
                                Manual
                            </option>
                            <option value="automatic">
                                Most liked
                            </option>
                        </select>

                    </div>

                    <div
                        class="feed-wall-field"
                        id="feed-wall-limit-field"
                        hidden
                    >

                        <label for="feed-wall-limit">
                            Top
                        </label>

                        <select
                            class="feed-select"
                            id="feed-wall-limit"
                        >
                            <option value="5">5 posts</option>
                            <option value="10">10 posts</option>
                            <option value="20">20 posts</option>
                        </select>

                    </div>

                    <div class="feed-wall-field">

                        <label for="feed-wall-interval">
                            Duration
                        </label>

                        <select
                            class="feed-select"
                            id="feed-wall-interval"
                        >
                            <option value="3">3 seconds</option>
                            <option value="5">5 seconds</option>
                            <option value="10">10 seconds</option>
                            <option value="15">15 seconds</option>
                        </select>

                    </div>

                    <button
                        class="secondary-button"
                        id="feed-wall-preview"
                        type="button"
                    >
                        <i data-lucide="eye"></i>
                        Preview
                    </button>

                    <button
                        class="primary-button"
                        id="feed-wall-toggle"
                        type="button"
                    >
                        <i data-lucide="play"></i>
                        Activate wall
                    </button>

                </div>

            </article>

            <div class="feed-toolbar">

                <div class="feed-search">

                    <i data-lucide="search"></i>

                    <input
                        type="search"
                        id="feed-search"
                        placeholder="Search posts or users..."
                        aria-label="Search posts"
                    >

                </div>

                <div class="feed-toolbar-actions">

                    <select
                        class="feed-select"
                        id="feed-sort"
                        aria-label="Sort posts"
                    >
                        <option value="newest">
                            Newest first
                        </option>
                        <option value="oldest">
                            Oldest first
                        </option>
                        <option value="popular">
                            Most liked
                        </option>
                    </select>

                    <button
                        class="secondary-button"
                        id="feed-refresh"
                        type="button"
                    >
                        <i data-lucide="refresh-cw"></i>
                        Refresh
                    </button>

                </div>

            </div>

            <div class="feed-filters">

                <button
                    class="feed-filter active"
                    data-feed-filter="all"
                    aria-pressed="true"
                >
                    All posts
                </button>

                <button
                    class="feed-filter"
                    data-feed-filter="published"
                    aria-pressed="false"
                >
                    Published
                </button>

                <button
                    class="feed-filter"
                    data-feed-filter="pending"
                    aria-pressed="false"
                >
                    Pending
                </button>

                <button
                    class="feed-filter"
                    data-feed-filter="hidden"
                    aria-pressed="false"
                >
                    Hidden
                </button>

                <button
                    class="feed-filter"
                    data-feed-filter="wall"
                    aria-pressed="false"
                >
                    Festival Wall
                </button>

            </div>

            <p
                class="feed-result-count"
                id="feed-result-count"
            >
                0 posts
            </p>

            <div class="feed-grid" id="feed-grid"></div>

            <div class="feed-empty" id="feed-empty">

                <div class="feed-empty-icon">
                    <i data-lucide="images"></i>
                </div>

                <h3 id="feed-empty-title">
                    No posts yet
                </h3>

                <p id="feed-empty-description">
                    Photos shared by festival participants
                    will appear here.
                </p>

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

        postModal = document.createElement("dialog");

        postModal.id = "feed-post-modal";
        postModal.className = "feed-modal";

        postModal.setAttribute(
            "aria-labelledby",
            "feed-post-modal-title"
        );

        postModal.innerHTML = `

            <div class="feed-modal-header">

                <h2 id="feed-post-modal-title">
                    Post details
                </h2>

                <button
                    class="icon-button"
                    id="feed-close-post"
                    aria-label="Close preview"
                    type="button"
                >
                    <i data-lucide="x"></i>
                </button>

            </div>

            <div
                class="feed-modal-body"
                id="feed-post-preview-content"
            ></div>

        `;

        wallModal = document.createElement("dialog");

        wallModal.id = "feed-wall-modal";

        wallModal.className =
            "feed-modal feed-wall-modal";

        wallModal.setAttribute(
            "aria-labelledby",
            "feed-wall-modal-title"
        );

        wallModal.innerHTML = `

            <div class="feed-modal-header">

                <h2 id="feed-wall-modal-title">
                    Festival Wall Preview
                </h2>

                <button
                    class="icon-button"
                    id="feed-close-wall"
                    aria-label="Close wall preview"
                    type="button"
                >
                    <i data-lucide="x"></i>
                </button>

            </div>

            <div class="feed-modal-body">

                <div
                    class="feed-wall-screen"
                    id="feed-wall-screen"
                ></div>

                <div class="feed-wall-preview-controls">

                    <button
                        class="secondary-button"
                        id="feed-wall-previous"
                        type="button"
                    >
                        <i data-lucide="chevron-left"></i>
                        Previous
                    </button>

                    <span id="feed-wall-preview-count">
                        0 / 0
                    </span>

                    <button
                        class="secondary-button"
                        id="feed-wall-next"
                        type="button"
                    >
                        Next
                        <i data-lucide="chevron-right"></i>
                    </button>

                </div>

            </div>

        `;

        document.body.append(postModal, wallModal);

    }

    // =====================================
    // STATISTICS
    // =====================================

    function updateStats() {

        if (!section) return;

        el("feed-total").textContent = posts.length;

        el("feed-published").textContent =
            posts.filter(post =>
                post.status === "published"
            ).length;

        el("feed-pending").textContent =
            posts.filter(post =>
                post.status === "pending"
            ).length;

        el("feed-wall-count").textContent =
            getWallPosts().length;

    }

    // =====================================
    // FILTERS
    // =====================================

    function getFilteredPosts() {

        const query = searchQuery.trim().toLowerCase();

        const wallIds = new Set(
            getWallPosts().map(post => post.id)
        );

        const filtered = posts.filter(post => {

            const searchable = [
                post.username,
                post.caption
            ].join(" ").toLowerCase();

            const matchesSearch =
                searchable.includes(query);

            let matchesFilter = true;

            if (activeFilter === "wall") {

                matchesFilter = wallIds.has(post.id);

            } else if (activeFilter !== "all") {

                matchesFilter =
                    post.status === activeFilter;

            }

            return matchesSearch && matchesFilter;

        });

        if (sortMode === "popular") {

            return filtered.sort((a, b) =>
                b.likes - a.likes ||
                b.createdAt - a.createdAt
            );

        }

        if (sortMode === "oldest") {

            return filtered.sort(
                (a, b) => a.createdAt - b.createdAt
            );

        }

        return filtered.sort(
            (a, b) => b.createdAt - a.createdAt
        );

    }

    function statusHTML(post) {

        const labels = {
            published: "Published",
            pending: "Pending",
            hidden: "Hidden"
        };

        return `
            <span class="feed-post-status ${post.status}">
                ${labels[post.status]}
            </span>
        `;

    }

    // =====================================
    // POST CARDS
    // =====================================

    function createCard(post, wallIds) {

        const id = escapeHTML(post.id);

        const published =
            post.status === "published";

        const onWall =
            wallIds.has(post.id);

        const canSelect =
            published &&
            validImage(post.image) &&
            wallSettings.mode === "manual";

        const imageHTML = validImage(post.image)

            ? `<img
                src="${escapeHTML(post.image)}"
                alt="Festival photo"
                loading="lazy"
                decoding="async"
            >`

            : `<div class="feed-image-placeholder">
                <i data-lucide="image-off"></i>
            </div>`;

        return `

            <article class="feed-card">

                <button
                    type="button"
                    class="feed-card-image"
                    data-feed-action="view"
                    data-post-id="${id}"
                    aria-label="View post"
                >

                    ${imageHTML}

                    ${onWall ? `
                        <span class="feed-wall-tag">
                            <i data-lucide="monitor"></i>
                            On wall
                        </span>
                    ` : ""}

                </button>

                <div class="feed-card-body">

                    <div class="feed-author">

                        <div class="feed-avatar">
                            ${escapeHTML(
                                post.username
                                    .charAt(0)
                                    .toUpperCase() || "U"
                            )}
                        </div>

                        <div class="feed-author-info">

                            <strong>
                                @${escapeHTML(post.username)}
                            </strong>

                            <small>
                                ${formatDate(post.createdAt)}
                            </small>

                        </div>

                        ${statusHTML(post)}

                    </div>

                    <p class="feed-caption">
                        ${escapeHTML(
                            post.caption || "No caption"
                        )}
                    </p>

                    <div class="feed-post-metrics">

                        <span class="feed-likes">
                            <i data-lucide="heart"></i>
                            ${post.likes}
                        </span>

                        <span>
                            <i data-lucide="message-circle"></i>
                            ${post.comments}
                        </span>

                    </div>

                    <div class="feed-card-actions">

                        <button
                            type="button"
                            class="feed-action ${
                                published ? "" : "approve"
                            }"
                            data-feed-action="${
                                published ? "hide" : "publish"
                            }"
                            data-post-id="${id}"
                        >
                            <i data-lucide="${
                                published ? "eye-off" : "check"
                            }"></i>
                            ${published ? "Hide" : "Approve"}
                        </button>

                        <button
                            type="button"
                            class="feed-action ${
                                onWall ? "selected" : ""
                            }"
                            data-feed-action="wall"
                            data-post-id="${id}"
                            title="${
                                onWall
                                    ? "Remove from wall"
                                    : "Add to wall"
                            }"
                            aria-label="${
                                onWall
                                    ? "Remove from wall"
                                    : "Add to wall"
                            }"
                            ${canSelect ? "" : "disabled"}
                        >
                            <i data-lucide="monitor"></i>
                        </button>

                        <button
                            type="button"
                            class="feed-action"
                            data-feed-action="view"
                            data-post-id="${id}"
                            title="View post"
                            aria-label="View post"
                        >
                            <i data-lucide="eye"></i>
                        </button>

                        <button
                            type="button"
                            class="feed-action danger"
                            data-feed-action="delete"
                            data-post-id="${id}"
                            title="Delete post"
                            aria-label="Delete post"
                        >
                            <i data-lucide="trash-2"></i>
                        </button>

                    </div>

                </div>

            </article>

        `;

    }

    function renderPosts() {

        if (!section) return;

        const filtered = getFilteredPosts();

        const wallIds = new Set(
            getWallPosts().map(post => post.id)
        );

        el("feed-result-count").textContent =
            `${filtered.length} of ${posts.length} posts`;

        el("feed-grid").innerHTML =
            filtered.map(post =>
                createCard(post, wallIds)
            ).join("");

        el("feed-grid").hidden =
            filtered.length === 0;

        el("feed-empty").hidden =
            filtered.length !== 0;

        if (!filtered.length) {

            el("feed-empty-title").textContent =
                posts.length
                    ? "No matching posts"
                    : "No posts yet";

            el("feed-empty-description").textContent =
                posts.length
                    ? "Try changing your search or filters."
                    : "Photos shared by festival participants will appear here.";

        }

        icons();

    }

    function renderWallSettings() {

        if (!section) return;

        const status = el("feed-wall-status");

        status.classList.toggle(
            "live",
            wallSettings.enabled
        );

        status.innerHTML = `
            <span class="feed-status-dot"></span>
            ${wallSettings.enabled ? "Live" : "Offline"}
        `;

        el("feed-wall-mode").value =
            wallSettings.mode;

        el("feed-wall-limit").value =
            String(wallSettings.limit);

        el("feed-wall-interval").value =
            String(wallSettings.interval);

        el("feed-wall-limit-field").hidden =
            wallSettings.mode !== "automatic";

        el("feed-wall-toggle").innerHTML = `

            <i data-lucide="${
                wallSettings.enabled ? "square" : "play"
            }"></i>

            ${
                wallSettings.enabled
                    ? "Deactivate wall"
                    : "Activate wall"
            }

        `;

        icons();

    }

    function renderAll() {

        updateStats();

        renderWallSettings();

        renderPosts();

    }

    // =====================================
    // MODERATION
    // =====================================

    function updatePost(id, changes) {

        posts = loadPosts();

        const post = getPost(id);

        if (!post) {

            notify("Post no longer exists.");

            renderAll();

            return false;

        }

        const nextPosts = posts.map(item =>

            item.id === id

                ? {
                    ...item,
                    ...changes,
                    updatedAt: Date.now()
                }

                : item

        );

        if (!commitPosts(nextPosts)) {
            return false;
        }

        renderAll();

        return true;

    }

    function publishPost(id) {

        posts = loadPosts();

        const post = getPost(id);

        if (!post) return;

        if (!validImage(post.image)) {

            notify("This post has no valid photo.");

            return;

        }

        if (!updatePost(id, {
            status: "published"
        })) return;

        activity(`Approved post by @${post.username}`);

        notify("Post published.");

    }

    function hidePost(id) {

        posts = loadPosts();

        const post = getPost(id);

        if (!post) return;

        const confirmed = window.confirm(
            `Hide this post by @${post.username}?`
        );

        if (!confirmed) return;

        if (!updatePost(id, {
            status: "hidden",
            onWall: false
        })) return;

        activity(`Hidden post by @${post.username}`);

        notify("Post hidden.");

    }

    function deletePost(id) {

        posts = loadPosts();

        const post = getPost(id);

        if (!post) return;

        const confirmed = window.confirm(

            `Permanently delete this post by @${post.username}? ` +
            "This action cannot be undone."

        );

        if (!confirmed) return;

        const nextPosts = posts.filter(
            item => item.id !== id
        );

        if (!commitPosts(nextPosts)) return;

        renderAll();

        activity(`Deleted post by @${post.username}`);

        notify("Post deleted.");

    }

    function togglePostWall(id) {

        posts = loadPosts();

        wallSettings = loadWallSettings();

        const post = getPost(id);

        if (!post) return;

        if (wallSettings.mode !== "manual") {

            notify("Switch to manual wall selection first.");

            return;

        }

        if (
            post.status !== "published" ||
            !validImage(post.image)
        ) {

            notify("Only published photos can appear on the wall.");

            return;

        }

        const onWall = !post.onWall;

        if (!updatePost(id, {

            onWall,

            wallAddedAt: onWall
                ? Date.now()
                : null

        })) return;

        const message = onWall

            ? `Added @${post.username}'s photo to wall.`

            : `Removed @${post.username}'s photo from wall.`;

        activity(message);

        notify(message);

    }

    // =====================================
    // POST PREVIEW
    // =====================================

    function openPostPreview(id) {

        const post = getPost(id);

        if (!post) return;

        el("feed-post-preview-content").innerHTML = `

            ${validImage(post.image) ? `

                <img
                    class="feed-preview-image"
                    src="${escapeHTML(post.image)}"
                    alt="Festival photo"
                >

            ` : "<p>No valid photo available.</p>"}

            <div class="feed-preview-details">

                <strong>
                    @${escapeHTML(post.username)}
                </strong>

                <span>
                    ${formatDate(post.createdAt)}
                </span>

                ${statusHTML(post)}

            </div>

            <p class="feed-preview-caption">
                ${escapeHTML(post.caption || "No caption")}
            </p>

            <div class="feed-post-metrics">

                <span class="feed-likes">
                    <i data-lucide="heart"></i>
                    ${post.likes} likes
                </span>

                <span>
                    <i data-lucide="message-circle"></i>
                    ${post.comments} comments
                </span>

            </div>

        `;

        if (!postModal.open) {
            postModal.showModal();
        }

        icons();

    }

    // =====================================
    // WALL MANAGEMENT
    // =====================================

    function changeWallSettings(changes) {

        wallSettings = loadWallSettings();

        const nextSettings = {
            ...wallSettings,
            ...changes
        };

        if (!commitWallSettings(nextSettings)) {

            renderWallSettings();

            return false;

        }

        renderAll();

        if (wallModal?.open) {

            renderWallPreview();

            startPreviewTimer();

        }

        return true;

    }

    function toggleWall() {

        posts = loadPosts();

        wallSettings = loadWallSettings();

        const enabled = !wallSettings.enabled;

        if (enabled && !getWallPosts().length) {

            notify("Select at least one published photo first.");

            return;

        }

        if (!changeWallSettings({ enabled })) return;

        const message = enabled

            ? "Festival Wall activated."

            : "Festival Wall deactivated.";

        activity(message);

        notify(message);

    }

    // =====================================
    // WALL SLIDESHOW
    // =====================================

    function renderWallPreview() {

        if (!wallModal) return;

        const wallPosts = getWallPosts();

        const screen = el("feed-wall-screen");

        const count = el("feed-wall-preview-count");

        el("feed-wall-previous").disabled =
            wallPosts.length < 2;

        el("feed-wall-next").disabled =
            wallPosts.length < 2;

        if (!wallPosts.length) {

            previewIndex = 0;

            screen.innerHTML = `

                <div class="feed-wall-screen-empty">

                    <h3>REVOLUTION</h3>

                    <p>Waiting for festival photos...</p>

                </div>

            `;

            count.textContent = "0 / 0";

            return;

        }

        previewIndex = (

            (previewIndex % wallPosts.length) +
            wallPosts.length

        ) % wallPosts.length;

        const post = wallPosts[previewIndex];

        screen.innerHTML = `

            <img
                src="${escapeHTML(post.image)}"
                alt="Festival wall photo"
            >

            <div class="feed-wall-screen-brand">
                REVOLUTION
            </div>

            <div class="feed-wall-screen-caption">

                <h3>
                    @${escapeHTML(post.username)}
                </h3>

                <p>
                    ${escapeHTML(post.caption)}
                </p>

            </div>

        `;

        count.textContent =
            `${previewIndex + 1} / ${wallPosts.length}`;

    }

    function stopPreviewTimer() {

        clearInterval(previewTimer);

        previewTimer = null;

    }

    function startPreviewTimer() {

        stopPreviewTimer();

        if (!wallModal?.open) return;

        if (getWallPosts().length < 2) return;

        previewTimer = setInterval(() => {

            previewIndex++;

            renderWallPreview();

        }, wallSettings.interval * 1000);

    }

    function openWallPreview() {

        posts = loadPosts();

        wallSettings = loadWallSettings();

        previewIndex = 0;

        if (!wallModal.open) {

            wallModal.showModal();

        }

        renderWallPreview();

        startPreviewTimer();

        icons();

    }

    function closeWallPreview() {

        stopPreviewTimer();

        if (wallModal?.open) {

            wallModal.close();

        }

    }

    // =====================================
    // EVENTS
    // =====================================

    function bindEvents() {

        el("feed-search")
            .addEventListener("input", event => {

                searchQuery = event.target.value;

                renderPosts();

            });

        el("feed-sort")
            .addEventListener("change", event => {

                sortMode = event.target.value;

                renderPosts();

            });

        section.querySelectorAll("[data-feed-filter]")
            .forEach(button => {

                button.addEventListener("click", () => {

                    activeFilter =
                        button.dataset.feedFilter;

                    section.querySelectorAll(
                        "[data-feed-filter]"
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

                    renderPosts();

                });

            });

        el("feed-refresh")
            .addEventListener("click", () => {

                syncFeed();

                notify("Feed refreshed.");

            });

        el("feed-grid")
            .addEventListener("click", event => {

                const button = event.target.closest(
                    "[data-feed-action]"
                );

                if (!button || button.disabled) return;

                const id = button.dataset.postId;

                const action = button.dataset.feedAction;

                switch (action) {

                    case "view":
                        openPostPreview(id);
                        break;

                    case "publish":
                        publishPost(id);
                        break;

                    case "hide":
                        hidePost(id);
                        break;

                    case "wall":
                        togglePostWall(id);
                        break;

                    case "delete":
                        deletePost(id);
                        break;

                }

            });

        el("feed-wall-mode")
            .addEventListener("change", event => {

                changeWallSettings({

                    mode: event.target.value === "automatic"
                        ? "automatic"
                        : "manual"

                });

            });

        el("feed-wall-limit")
            .addEventListener("change", event => {

                const limit = Number(event.target.value);

                if ([5, 10, 20].includes(limit)) {

                    changeWallSettings({ limit });

                }

            });

        el("feed-wall-interval")
            .addEventListener("change", event => {

                const interval = Number(event.target.value);

                if ([3, 5, 10, 15].includes(interval)) {

                    changeWallSettings({ interval });

                }

            });

        el("feed-wall-toggle")
            .addEventListener("click", toggleWall);

        el("feed-wall-preview")
            .addEventListener("click", openWallPreview);

        el("feed-close-post")
            .addEventListener("click", () => {

                postModal.close();

            });

        el("feed-close-wall")
            .addEventListener("click", closeWallPreview);

        el("feed-wall-previous")
            .addEventListener("click", () => {

                previewIndex--;

                renderWallPreview();

                startPreviewTimer();

            });

        el("feed-wall-next")
            .addEventListener("click", () => {

                previewIndex++;

                renderWallPreview();

                startPreviewTimer();

            });

        wallModal.addEventListener(
            "close",
            stopPreviewTimer
        );

        [postModal, wallModal].forEach(dialog => {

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

    function syncFeed() {

        posts = loadPosts();

        wallSettings = loadWallSettings();

        renderAll();

        if (wallModal?.open) {

            renderWallPreview();

            startPreviewTimer();

        }

    }

    window.addEventListener("storage", event => {

        if (

            event.key === STORAGE_KEY ||
            event.key === WALL_KEY ||
            event.key === null

        ) {

            syncFeed();

        }

    });

    window.addEventListener(
        "festival:feed-changed",
        syncFeed
    );

    window.addEventListener(
        "festival:wall-changed",
        syncFeed
    );

    // =====================================
    // INITIALIZATION
    // =====================================

    function init() {

        if (!section) {

            createSection();

            createModals();

            bindEvents();

        }

        section.hidden = false;

        syncFeed();

    }

    function deactivate() {

        if (section) {

            section.hidden = true;

        }

        if (postModal?.open) {

            postModal.close();

        }

        closeWallPreview();

    }

    return {

        init,

        deactivate,

        getPosts,

        getPublicPosts,

        getWallPosts,

        getLiveWallPosts,

        getWallSettings,

        syncFeed

    };

})();

// =====================================
// FEED MODULE INTEGRATION
// =====================================

(() => {

    const currentScript = document.currentScript;

    if (currentScript?.src) {

        const stylesheet =
            document.createElement("link");

        stylesheet.rel = "stylesheet";

        stylesheet.href = new URL(

            "./feed.css",

            currentScript.src

        ).href;

        document.head.appendChild(stylesheet);

    }

    function connectFeedModule() {

        if (typeof navigateTo !== "function") {

            console.error(
                "Feed: dashboard navigation unavailable."
            );

            return;

        }

        const originalNavigateTo = navigateTo;

        navigateTo = function(pageName) {

            Feed.deactivate();

            originalNavigateTo(pageName);

            if (pageName === "feed") {

                const placeholder =
                    document.getElementById(
                        "module-content"
                    );

                try {

                    Feed.init();

                    if (placeholder) {

                        placeholder.hidden = true;

                    }

                } catch (error) {

                    Feed.deactivate();

                    console.error(
                        "Feed initialization failed.",
                        error
                    );

                    if (
                        typeof showModuleError === "function"
                    ) {

                        showModuleError(

                            "Feed & Wall",

                            "modules/feed/feed.js",

                            error

                        );

                    }

                }

            }

        };

        if (window.location.hash === "#feed") {

            navigateTo("feed");

        }

    }

    if (document.readyState === "loading") {

        document.addEventListener(

            "DOMContentLoaded",

            connectFeedModule,

            { once: true }

        );

    } else {

        connectFeedModule();

    }

})();
