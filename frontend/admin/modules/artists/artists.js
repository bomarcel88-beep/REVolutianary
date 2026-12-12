
"use strict";

const Artists = (() => {

    const STORAGE_KEY = "revolution_artists_v1";

    const MAX_IMAGE_SIZE = 15 * 1024 * 1024;

    const MAX_IMAGE_DIMENSION = 800;

    const GENRES = [
        "Techno",
        "House",
        "Deep House",
        "Tech House",
        "Progressive House",
        "EDM",
        "Drum & Bass",
        "Dubstep",
        "Trance",
        "Hardstyle",
        "Hip-Hop",
        "Rap",
        "Trap",
        "Pop",
        "Rock",
        "Indie",
        "Alternative",
        "Jazz",
        "R&B",
        "Reggae",
        "Afro House",
        "Electronic"
    ];

    let artists = [];

    let section = null;
    let modal = null;

    let editingId = null;
    let selectedPhoto = "";

    let searchQuery = "";
    let selectedGenre = "all";

    let processingPhoto = false;
    let photoRequestId = 0;

    // HELPERS

    function getElement(id) {
        return document.getElementById(id);
    }

    function updateIcons() {
        if (window.lucide) {
            lucide.createIcons();
        }
    }

    function notify(message) {
        if (typeof showToast === "function") {
            showToast(message);
        }
    }

    function recordActivity(message) {
        if (typeof logActivity === "function") {
            logActivity(message);
        }
    }

    function generateId() {

        if (window.crypto?.randomUUID) {
            return crypto.randomUUID();
        }

        return `artist-${Date.now()}-${Math.random()
            .toString(36)
            .slice(2, 10)}`;

    }

    function escapeHTML(value) {

        return String(value ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");

    }

    function isValidPhoto(value) {

        return typeof value === "string" &&
            /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/
                .test(value);

    }

    // STORAGE

    function loadArtists() {
        return artists.map(artist => ({ ...artist }));
    }

    function fromApiArtist(row) {
        return {
            ...row,
            id: String(row.id),
            name: row.name || "",
            genre: row.genre || "Other",
            photo: row.photo || row.image_url || "",
            createdAt: Date.parse(row.created_at || "") || Date.now(),
            updatedAt: Date.parse(row.updated_at || "") || Date.now()
        };
    }

    async function saveArtists(nextArtists) {
        try {
            if (nextArtists.some(artist => typeof artist.photo === "string" && artist.photo.length > 1_500_000)) {
                throw new Error("Optimized artist photos must be 1.5 MB or smaller.");
            }
            artists = await window.HackstageAPI.syncCollection({
                current: artists,
                next: nextArtists,
                createPath: "/api/v1/admin/artists",
                updatePath: item => `/api/v1/admin/artists/${item.id}`,
                deletePath: item => `/api/v1/admin/artists/${item.id}`,
                toPayload: artist => ({
                    name: artist.name,
                    genre: artist.genre,
                    description: artist.description || null,
                    image_url: typeof artist.photo === "string" && /^https?:\/\//i.test(artist.photo) ? artist.photo : null,
                    photo: artist.photo || null,
                    is_active: artist.is_active !== false
                }),
                fromResponse: response => fromApiArtist(response)
            });
            updateStats();
            window.dispatchEvent(new CustomEvent("festival:artists-changed", { detail: getArtists() }));
            return true;
        } catch (error) {
            notify(`Could not save artist: ${error.message}`);
            if (modal?.open) showFormError(error.message);
            return false;
        }
    }

    function getArtists() {

        return artists.map(artist => ({
            ...artist
        }));

    }

    // CREATE MODULE HTML

    function createSection() {

        section = document.createElement("section");

        section.id = "artists-content";
        section.hidden = true;

        section.innerHTML = `

            <div class="artists-stats">

                <article class="artist-stat">

                    <div class="artist-stat-icon">
                        <i data-lucide="mic-vocal"></i>
                    </div>

                    <div class="artist-stat-info">
                        <span>Total artists</span>
                        <strong id="artists-total">0</strong>
                    </div>

                </article>

                <article class="artist-stat">

                    <div class="artist-stat-icon">
                        <i data-lucide="music-2"></i>
                    </div>

                    <div class="artist-stat-info">
                        <span>Music genres</span>
                        <strong id="artists-genres">0</strong>
                    </div>

                </article>

                <article class="artist-stat">

                    <div class="artist-stat-icon">
                        <i data-lucide="image"></i>
                    </div>

                    <div class="artist-stat-info">
                        <span>Artist photos</span>
                        <strong id="artists-photos">0</strong>
                    </div>

                </article>

            </div>

            <div class="artists-toolbar">

                <div class="artists-filters">

                    <div class="artists-search">

                        <i data-lucide="search"></i>

                        <input
                            type="search"
                            id="artists-search-input"
                            placeholder="Search artists..."
                            aria-label="Search artists"
                        >

                    </div>

                    <select
                        class="artists-genre-filter"
                        id="artists-genre-filter"
                        aria-label="Filter by music genre"
                    >
                        <option value="all">All genres</option>
                    </select>

                </div>

                <button
                    class="primary-button artists-add-button"
                    id="add-artist-button"
                >
                    <i data-lucide="plus"></i>
                    Add artist
                </button>

            </div>

            <div class="artists-grid" id="artists-grid"></div>

            <div class="artists-empty" id="artists-empty" hidden>

                <div class="artists-empty-icon">
                    <i data-lucide="mic-vocal"></i>
                </div>

                <h3 id="artists-empty-title">
                    No artists yet
                </h3>

                <p id="artists-empty-description">
                    Add your first artist to the festival lineup.
                </p>

                <button
                    class="primary-button"
                    id="artists-empty-action"
                >
                    <i data-lucide="plus"></i>
                    Add first artist
                </button>

            </div>

        `;

        const placeholder = getElement("module-content");

        placeholder.before(section);

    }

    // CREATE MODAL

    function createModal() {

        modal = document.createElement("dialog");

        modal.id = "artist-modal";
        modal.className = "artist-modal";

        modal.setAttribute(
            "aria-labelledby",
            "artist-modal-title"
        );

        modal.innerHTML = `

            <div class="artist-modal-header">

                <div>

                    <h2 id="artist-modal-title">
                        Add artist
                    </h2>

                    <p>Configure an artist profile.</p>

                </div>

                <button
                    type="button"
                    class="icon-button"
                    id="close-artist-modal"
                    aria-label="Close dialog"
                >
                    <i data-lucide="x"></i>
                </button>

            </div>

            <form id="artist-form">

                <div class="artist-form-group">

                    <label for="artist-photo">
                        Artist photo
                    </label>

                    <div class="artist-upload">

                        <input
                            type="file"
                            id="artist-photo"
                            accept="image/jpeg,image/png,image/webp"
                            aria-label="Upload artist photo"
                        >

                        <div
                            class="artist-upload-placeholder"
                            id="artist-upload-placeholder"
                        >

                            <i data-lucide="image-plus"></i>

                            <strong>Click to upload photo</strong>

                            <span>JPG, PNG or WEBP · Max 15 MB</span>

                        </div>

                        <img
                            class="artist-upload-preview"
                            id="artist-upload-preview"
                            alt="Artist photo preview"
                            hidden
                        >

                    </div>

                    <span
                        class="artist-photo-hint"
                        id="artist-photo-hint"
                    >
                        Images are automatically optimized.
                    </span>

                    <button
                        type="button"
                        class="artist-remove-photo"
                        id="artist-remove-photo"
                        hidden
                    >
                        Remove photo
                    </button>

                </div>

                <div class="artist-form-group">

                    <label for="artist-name">
                        Artist name
                    </label>

                    <input
                        type="text"
                        id="artist-name"
                        placeholder="e.g. Martin Garrix"
                        maxlength="80"
                        required
                    >

                </div>

                <div class="artist-form-group">

                    <label for="artist-genre">
                        Music genre
                    </label>

                    <input
                        type="text"
                        id="artist-genre"
                        list="artist-genre-options"
                        placeholder="Select or enter a genre"
                        maxlength="50"
                        required
                    >

                    <datalist id="artist-genre-options">

                        ${GENRES.map(genre => `
                            <option value="${escapeHTML(genre)}">
                            </option>
                        `).join("")}

                    </datalist>

                </div>

                <div
                    class="artist-form-error"
                    id="artist-form-error"
                    role="alert"
                    hidden
                ></div>

                <div class="artist-modal-footer">

                    <button
                        type="button"
                        class="secondary-button"
                        id="cancel-artist-modal"
                    >
                        Cancel
                    </button>

                    <button
                        type="submit"
                        class="primary-button"
                        id="artist-save-button"
                    >
                        <i data-lucide="check"></i>
                        Save artist
                    </button>

                </div>

            </form>

        `;

        document.body.appendChild(modal);

    }

    // STATISTICS

    function updateStats() {

        const genres = new Set(
            artists.map(artist =>
                artist.genre.trim().toLowerCase()
            )
        );

        const values = {

            "artists-count": artists.length,

            "artists-total": artists.length,

            "artists-genres": genres.size,

            "artists-photos": artists.filter(
                artist => Boolean(artist.photo)
            ).length

        };

        Object.entries(values).forEach(([id, value]) => {

            const element = getElement(id);

            if (element) {
                element.textContent = value;
            }

        });

    }

    // GENRE FILTER

    function renderGenreFilter() {

        const select = getElement("artists-genre-filter");

        const genres = new Map();

        artists.forEach(artist => {

            const key = artist.genre.trim().toLowerCase();

            if (!genres.has(key)) {
                genres.set(key, artist.genre);
            }

        });

        const sorted = [...genres.entries()].sort(
            (a, b) => a[1].localeCompare(b[1])
        );

        select.innerHTML = `
            <option value="all">All genres</option>
        `;

        sorted.forEach(([key, label]) => {

            const option = document.createElement("option");

            option.value = `genre:${key}`;
            option.textContent = label;

            select.appendChild(option);

        });

        if (
            selectedGenre !== "all" &&
            !genres.has(selectedGenre.slice(6))
        ) {
            selectedGenre = "all";
        }

        select.value = selectedGenre;

    }

    // FILTER ARTISTS

    function getFilteredArtists() {

        return artists.filter(artist => {

            const matchesSearch =

                artist.name.toLowerCase().includes(searchQuery) ||

                artist.genre.toLowerCase().includes(searchQuery);

            const matchesGenre =

                selectedGenre === "all" ||

                `genre:${artist.genre.toLowerCase()}` === selectedGenre;

            return matchesSearch && matchesGenre;

        }).sort((a, b) =>
            a.name.localeCompare(b.name)
        );

    }

    // RENDER ARTISTS

    function renderArtists() {

        const grid = getElement("artists-grid");

        const empty = getElement("artists-empty");

        const filtered = getFilteredArtists();

        grid.replaceChildren();

        grid.hidden = filtered.length === 0;

        empty.hidden = filtered.length > 0;

        if (!filtered.length) {

            const hasArtists = artists.length > 0;

            getElement("artists-empty-title").textContent =
                hasArtists
                    ? "No matching artists"
                    : "No artists yet";

            getElement("artists-empty-description").textContent =
                hasArtists
                    ? "Try another search or music genre."
                    : "Add your first artist to the festival lineup.";

            getElement("artists-empty-action").hidden =
                hasArtists;

            updateIcons();

            return;

        }

        filtered.forEach((artist, index) => {

            const card = document.createElement("article");

            card.className = "artist-card";

            card.style.animationDelay =
                `${Math.min(index, 8) * 35}ms`;

            const photoHTML = artist.photo

                ? `
                    <img
                        src="${escapeHTML(artist.photo)}"
                        alt="${escapeHTML(artist.name)}"
                        loading="lazy"
                        decoding="async"
                    >
                `

                : `
                    <div class="artist-cover-placeholder">
                        <i data-lucide="user-round"></i>
                    </div>
                `;

            card.innerHTML = `

                <div class="artist-cover">
                    ${photoHTML}
                </div>

                <div class="artist-card-body">

                    <h3 class="artist-card-name">
                        ${escapeHTML(artist.name)}
                    </h3>

                    <span class="artist-genre">

                        <i data-lucide="music-2"></i>

                        ${escapeHTML(artist.genre)}

                    </span>

                    <div class="artist-card-footer">

                        <button
                            class="artist-edit-button"
                            data-artist-action="edit"
                            data-artist-id="${escapeHTML(artist.id)}"
                        >

                            <i data-lucide="pencil"></i>
                            Edit artist

                        </button>

                        <button
                            class="artist-delete-button"
                            data-artist-action="delete"
                            data-artist-id="${escapeHTML(artist.id)}"
                            aria-label="Delete ${escapeHTML(artist.name)}"
                            title="Delete artist"
                        >

                            <i data-lucide="trash-2"></i>

                        </button>

                    </div>

                </div>

            `;

            grid.appendChild(card);

        });

        updateIcons();

    }

    function renderAll() {

        updateStats();

        renderGenreFilter();

        renderArtists();

    }

    // FORM ERRORS

    function showFormError(message) {

        const error = getElement("artist-form-error");

        error.textContent = message;
        error.hidden = false;

    }

    function clearFormError() {

        const error = getElement("artist-form-error");

        error.textContent = "";
        error.hidden = true;

    }

    // PHOTO PREVIEW

    function updatePhotoPreview() {

        const preview = getElement("artist-upload-preview");

        const placeholder =
            getElement("artist-upload-placeholder");

        const removeButton =
            getElement("artist-remove-photo");

        if (selectedPhoto) {

            preview.src = selectedPhoto;

            preview.hidden = false;

            placeholder.hidden = true;

            removeButton.hidden = false;

        } else {

            preview.removeAttribute("src");

            preview.hidden = true;

            placeholder.hidden = false;

            removeButton.hidden = true;

        }

    }

    // IMAGE COMPRESSION

    function compressImage(file) {

        return new Promise((resolve, reject) => {

            const allowedTypes = [
                "image/jpeg",
                "image/png",
                "image/webp"
            ];

            if (!allowedTypes.includes(file.type)) {

                reject(
                    new Error("Please upload a JPG, PNG or WEBP image.")
                );

                return;

            }

            if (file.size > MAX_IMAGE_SIZE) {

                reject(
                    new Error("The image must be smaller than 15 MB.")
                );

                return;

            }

            const image = new Image();

            const objectURL = URL.createObjectURL(file);

            image.onload = () => {

                try {

                    const ratio = Math.min(
                        1,
                        MAX_IMAGE_DIMENSION /
                            Math.max(
                                image.naturalWidth,
                                image.naturalHeight
                            )
                    );

                    const width = Math.max(
                        1,
                        Math.round(image.naturalWidth * ratio)
                    );

                    const height = Math.max(
                        1,
                        Math.round(image.naturalHeight * ratio)
                    );

                    const canvas = document.createElement("canvas");

                    canvas.width = width;
                    canvas.height = height;

                    const context = canvas.getContext("2d");

                    if (!context) {
                        throw new Error("Image processing unavailable.");
                    }

                    context.fillStyle = "#160b25";

                    context.fillRect(0, 0, width, height);

                    context.drawImage(
                        image,
                        0,
                        0,
                        width,
                        height
                    );

                    const compressed = canvas.toDataURL(
                        "image/jpeg",
                        0.76
                    );

                    if (!isValidPhoto(compressed)) {
                        throw new Error("Could not optimize image.");
                    }

                    resolve(compressed);

                } catch (error) {

                    reject(error);

                } finally {

                    URL.revokeObjectURL(objectURL);

                }

            };

            image.onerror = () => {

                URL.revokeObjectURL(objectURL);

                reject(
                    new Error("The selected image could not be opened.")
                );

            };

            image.src = objectURL;

        });

    }

    // HANDLE PHOTO UPLOAD

    async function handlePhotoUpload(event) {

        const file = event.target.files[0];

        if (!file) return;

        const requestId = ++photoRequestId;

        clearFormError();

        processingPhoto = true;

        const saveButton = getElement("artist-save-button");

        const hint = getElement("artist-photo-hint");

        saveButton.disabled = true;

        hint.textContent = "Optimizing image...";

        try {

            const photo = await compressImage(file);

            if (requestId !== photoRequestId) return;

            selectedPhoto = photo;

            updatePhotoPreview();

            hint.textContent = "Image optimized successfully.";

        } catch (error) {

            if (requestId !== photoRequestId) return;

            showFormError(error.message);

            hint.textContent = "Please select a valid image.";

        } finally {

            if (requestId === photoRequestId) {

                processingPhoto = false;

                saveButton.disabled = false;

                event.target.value = "";

            }

        }

    }

    // OPEN MODAL

    function openModal(artist = null) {

        if (modal.open) return;

        photoRequestId++;

        processingPhoto = false;

        editingId = artist ? artist.id : null;

        selectedPhoto = artist?.photo || "";

        getElement("artist-form").reset();

        getElement("artist-modal-title").textContent =
            artist ? "Edit artist" : "Add artist";

        getElement("artist-name").value =
            artist?.name || "";

        getElement("artist-genre").value =
            artist?.genre || "";

        getElement("artist-photo-hint").textContent =
            "Images are automatically optimized.";

        getElement("artist-save-button").disabled = false;

        clearFormError();

        updatePhotoPreview();

        modal.showModal();

        updateIcons();

        getElement("artist-name").focus();

    }

    // CLOSE MODAL

    function closeModal() {

        photoRequestId++;

        processingPhoto = false;

        if (modal?.open) {
            modal.close();
        }

    }

    // SAVE ARTIST

    async function handleFormSubmit(event) {

        event.preventDefault();

        if (processingPhoto) return;

        clearFormError();

        const name = getElement("artist-name")
            .value.trim();

        const genre = getElement("artist-genre")
            .value.trim();

        if (!name || !genre) {

            showFormError(
                "Please enter the artist name and music genre."
            );

            return;

        }

        if (name.length > 80 || genre.length > 50) {

            showFormError("The name or genre is too long.");

            return;

        }

        if (!selectedPhoto) {

            showFormError("Please upload an artist photo.");

            return;

        }

        const duplicate = artists.some(artist =>

            artist.id !== editingId &&

            artist.name.trim().toLowerCase() ===
                name.toLowerCase()

        );

        if (duplicate) {

            showFormError(
                "An artist with this name already exists."
            );

            return;

        }

        const isEditing = Boolean(editingId);

        const existing = artists.find(
            artist => artist.id === editingId
        );

        if (isEditing && !existing) {

            showFormError("This artist no longer exists.");

            return;

        }

        const artist = {

            id: editingId || generateId(),

            name,

            genre,

            photo: selectedPhoto,

            createdAt: existing?.createdAt || Date.now(),

            updatedAt: Date.now()

        };

        const nextArtists = isEditing

            ? artists.map(item =>
                item.id === editingId ? artist : item
            )

            : [...artists, artist];

        if (!await saveArtists(nextArtists)) return;

        searchQuery = "";
        selectedGenre = "all";

        getElement("artists-search-input").value = "";

        closeModal();

        renderAll();

        recordActivity(
            isEditing
                ? `Updated artist: ${name}`
                : `Added artist: ${name}`
        );

        notify(
            isEditing
                ? "Artist updated successfully."
                : "Artist added successfully."
        );

    }

    // DELETE ARTIST

    async function deleteArtist(id) {

        const artist = artists.find(item => item.id === id);

        if (!artist) return;

        const confirmed = window.confirm(
            `Delete "${artist.name}" from the festival lineup?`
        );

        if (!confirmed) return;

        const nextArtists = artists.filter(
            item => item.id !== id
        );

        if (!await saveArtists(nextArtists)) return;

        renderAll();

        recordActivity(`Deleted artist: ${artist.name}`);

        notify("Artist deleted successfully.");

    }

    // EVENTS

    function bindEvents() {

        getElement("add-artist-button")
            .addEventListener("click", () => openModal());

        getElement("artists-empty-action")
            .addEventListener("click", () => openModal());

        getElement("close-artist-modal")
            .addEventListener("click", closeModal);

        getElement("cancel-artist-modal")
            .addEventListener("click", closeModal);

        getElement("artist-form")
            .addEventListener("submit", handleFormSubmit);

        getElement("artist-photo")
            .addEventListener("change", handlePhotoUpload);

        getElement("artist-remove-photo")
            .addEventListener("click", () => {

                photoRequestId++;

                processingPhoto = false;

                selectedPhoto = "";

                getElement("artist-photo").value = "";

                getElement("artist-save-button").disabled = false;

                getElement("artist-photo-hint").textContent =
                    "Images are automatically optimized.";

                updatePhotoPreview();

            });

        getElement("artists-search-input")
            .addEventListener("input", event => {

                searchQuery =
                    event.target.value.trim().toLowerCase();

                renderArtists();

            });

        getElement("artists-genre-filter")
            .addEventListener("change", event => {

                selectedGenre = event.target.value;

                renderArtists();

            });

        getElement("artists-grid")
            .addEventListener("click", event => {

                const button = event.target.closest(
                    "[data-artist-action]"
                );

                if (!button) return;

                const artist = artists.find(item =>
                    item.id === button.dataset.artistId
                );

                if (!artist) return;

                if (button.dataset.artistAction === "edit") {

                    openModal(artist);

                } else if (
                    button.dataset.artistAction === "delete"
                ) {

                    deleteArtist(artist.id);

                }

            });

        modal.addEventListener("cancel", event => {

            event.preventDefault();

            closeModal();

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
                closeModal();
            }

        });

        window.addEventListener("storage", event => {

            if (
                event.key !== STORAGE_KEY &&
                event.key !== null
            ) return;

            artists = loadArtists();

            renderAll();

        });

    }

    // INITIALIZE

    async function init() {

        if (!section) {

            createSection();

            createModal();

            bindEvents();

        }

        try {
            artists = (await window.HackstageAPI.getAll("/api/v1/admin/artists")).map(fromApiArtist);
            section.hidden = false;
            renderAll();
        } catch (error) {
            showModuleError("Artists", "the artists API", error);
        }

    }

    function deactivate() {

        if (section) {
            section.hidden = true;
        }

        closeModal();

    }

    return {

        init,

        deactivate,

        updateStats,

        getArtists

    };

})();

// DASHBOARD INTEGRATION

(() => {

    const currentScript = document.currentScript;

    // LOAD MODULE STYLES

    const stylesheet = document.createElement("link");

    stylesheet.rel = "stylesheet";

    stylesheet.href = new URL(
        "./artists.css",
        currentScript.src
    ).href;

    document.head.appendChild(stylesheet);

    function connectArtistsModule() {

        if (typeof navigateTo !== "function") {

            console.error(
                "Artists: dashboard navigation is unavailable."
            );

            return;

        }

        const originalNavigateTo = navigateTo;

        navigateTo = function (pageName) {

            Artists.deactivate();

            originalNavigateTo(pageName);

            if (pageName === "artists") {

                const placeholder =
                    document.getElementById("module-content");

                placeholder.hidden = true;

                Artists.init();

            }

            Artists.updateStats();

        };

        Artists.updateStats();

        if (window.location.hash === "#artists") {

            navigateTo("artists");

        }

    }

    if (document.readyState === "loading") {

        document.addEventListener(
            "DOMContentLoaded",
            connectArtistsModule,
            { once: true }
        );

    } else {

        connectArtistsModule();

    }

})();
