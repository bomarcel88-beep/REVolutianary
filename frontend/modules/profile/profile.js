"use strict";

(() => {

    const api = window.HackstageAPI;
    const visibilityKeys = ["profile", "bio", "avatar"];
    let catalog = [], awards = [], friendCount = 0, version = 0;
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

    let profile = null;

    let toastTimer = null;

    let initialized = false;

    const $ = id => document.getElementById(id);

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

    const safePhoto = api.asset;
    function safeIcon(value) {

        return (

            typeof value === "string" &&

            /^[a-z0-9-]{1,60}$/.test(value)

        )

            ? value

            : "award";
    }

    function showToast(message) {

        clearTimeout(toastTimer);

        $("profile-toast-message").textContent =
            message;

        $("profile-toast").hidden = false;

        toastTimer = setTimeout(() => {

            $("profile-toast").hidden = true;

        }, 3200);
    }

    /* =====================================
       PROFILE STORAGE
       ===================================== */

    async function loadProfile() {
        const revision = ++version;
        try {
            const [me, favorites, artists, badges, friends] = await Promise.all([
                api.get("/api/v1/participants/me"),
                api.get("/api/v1/participants/me/favorite-artists"),
                api.getAll("/api/v1/artists"),
                api.get("/api/v1/participants/me/achievements"),
                api.get("/api/v1/friends", {limit:1})
            ]);
            if (revision !== version) return;
            catalog = artists.map(a => ({...a, photo: api.asset(a.photo || a.image_url)}));
            friendCount = friends.total;
            awards = badges.map(({badge}) => {
                const key = badge.rarity.toLowerCase();
                const rarity = Object.hasOwn(RARITIES, key) ? key : "common";
                return {...badge, rarity, icon: safeIcon(badge.icon),
                    color: /^#[a-f0-9]{6}$/i.test(badge.color) ? badge.color : RARITIES[rarity].color};
            });
            const preferences = me.preferences || {};
            const visibility = me.visibility;
            profile = {
                fullName: me.display_name || me.full_name || "", username: me.username || "",
                bio: me.bio || "", visibility, favoriteGenre: preferences.favoriteGenre || "",
                photo: visibility.profile && visibility.avatar ? api.asset(me.avatar_url) : "",
                status: ["active","away","busy"].includes(preferences.status) ? preferences.status : "active",
                favoriteArtists: favorites.map(a => a.id)
            };
            if (!initialized) { bindEvents(); initialized = true; }
            renderAll();
        } catch (error) {
            if (!profile) $("profile-name").textContent = "Profile unavailable";
            festivalError(error);
        }
    }

    function renderProfile() {

        $("profile-name").textContent =
            profile.fullName || "Participant";

        $("profile-username").textContent =
            profile.username ? `@${profile.username}` : "Set your username";

        $("profile-bio").textContent =
            profile.bio || "No bio yet.";

        $("profile-genre").textContent =
            profile.favoriteGenre || "Not selected";

        const statuses = {

            active: "Available",

            busy: "Busy",

            away: "Away"

        };

        $("profile-status").textContent =
            statuses[profile.status];

        $("profile-status").dataset.status =
            profile.status;

        const avatar = $("profile-avatar");

        avatar.replaceChildren();

        if (profile.photo) {

            const image =
                document.createElement("img");

            image.src = profile.photo;

            image.alt = "Your profile photo";

            avatar.appendChild(image);

        } else {

            avatar.innerHTML =

                '<i data-lucide="user-round"></i>';
        }

        icons();
    }

    /* =====================================
       EDIT PROFILE
       ===================================== */

    function prepareEditForm() {

        $("edit-full-name").value =
            profile.fullName;

        $("edit-username").value =
            profile.username;

        $("edit-bio").value =
            profile.bio;

        $("edit-genre").value =
            profile.favoriteGenre;

        $("edit-status").value =
            profile.status;

        for (const key of visibilityKeys) $("visible-" + key).checked = profile.visibility[key] !== false;
        $("profile-form-error").hidden = true;
    }

    function showFormError(message) {

        $("profile-form-error").textContent =
            message;

        $("profile-form-error").hidden = false;
    }

    async function handleProfileSubmit(event) {

        event.preventDefault();

        const fullName =

            $("edit-full-name").value.trim();

        const username =

            $("edit-username").value.trim();

        const bio =

            $("edit-bio").value.trim();

        const favoriteGenre =

            $("edit-genre").value.trim();

        const status =

            $("edit-status").value;

        if (!fullName) {

            showFormError(
                "Please enter your full name."
            );

            return;
        }

        if (

            !/^[A-Za-z0-9_]{3,32}$/.test(username)

        ) {

            showFormError(

                "Username must contain 3–32 letters, numbers or underscores."

            );

            return;
        }

        const submit = event.currentTarget.querySelector('[type="submit"]');
        if (submit.disabled) return;
        submit.disabled = true;
        const visibility = Object.fromEntries(visibilityKeys.map(key => [key, $("visible-" + key).checked]));
        try {
            const me = await api.get("/api/v1/participants/me");
                const hide = visibilityKeys.filter(key => !visibility[key] && me.visibility[key] !== false);
                const reveal = visibilityKeys.filter(key => visibility[key] && me.visibility[key] === false);
                // Honor privacy reductions first. Broaden visibility only after successful validation.
                if (hide.length) await api.patch("/api/v1/participants/me/visibility",
                    Object.fromEntries(hide.map(key => [key,false])));
            await api.patch("/api/v1/participants/me", {
                display_name: fullName, username, bio,
                preferences: {...me.preferences, favoriteGenre, status}
            });
                if (reveal.length) await api.patch("/api/v1/participants/me/visibility",
                    Object.fromEntries(reveal.map(key => [key,true])));
            $("edit-profile-dialog").close();
            showToast("Profile saved.");
        } catch (error) { showFormError(error.message); }
        finally { submit.disabled = false; await loadProfile(); }
    }

    async function handlePhotoChange(event) {
        const input = event.target;
        const file = input.files[0];
        input.value = "";
        if (!file) return;
        if (file.size > 5 * 1024 * 1024) return showToast("Choose an image up to 5 MB.");
        const data = new FormData();
        data.append("file", file);
        $("change-photo").disabled = true;
        try {
            await api.request("/api/v1/participants/me/avatar", {method:"POST", body:data});
            await loadProfile();
            showToast(profile.photo ? "Avatar updated." : "Avatar saved. Its visibility is private.");
        } catch (error) { showToast(error.message); }
        finally { $("change-photo").disabled = false; }
    }

    const getFriendCount = () => friendCount;
    const getBadges = () => awards;

    function renderBadgePreview() {

        const badges = getBadges();

        $("profile-badges-count").textContent =

            badges.length;

        const container =

            $("profile-badge-preview");

        if (!badges.length) {

            container.innerHTML = `

                <p class="profile-empty">

                    No badges unlocked yet.

                    Your achievements will appear here.

                </p>

            `;

            return;
        }

        const preview = badges.slice(

            0,

            3

        );

        const remaining =

            badges.length - preview.length;

        container.innerHTML = preview.map(badge => `

            <button
                type="button"
                class="profile-badge-mini"
                data-show-badge="${escapeHTML(badge.id)}"
                style="--badge-color:${badge.color}"
                aria-label="${escapeHTML(badge.name)}"
                title="${escapeHTML(badge.name)}">

                <i data-lucide="${badge.icon}"></i>

            </button>

        `).join("") +

        (

            remaining > 0

                ? `

                    <button
                        type="button"
                        class="profile-badge-more"
                        data-open-dialog="badge-collection-dialog"
                        aria-label="View all badges">

                        +${remaining}

                    </button>

                `

                : ""

        );

        icons();
    }

    function renderBadgeCollection() {

        const badges = getBadges();

        const query = $("badge-search")

            .value.toLowerCase().trim();

        $("badge-collection-count").textContent =

            `${badges.length} unlocked`;

        const filtered = badges.filter(badge =>

            `${badge.name} ${badge.rarity}`

                .toLowerCase()

                .includes(query)

        );

        $("badge-collection-grid").innerHTML =

            filtered.length

                ? filtered.map(badge => `

                    <button
                        type="button"
                        class="profile-badge-card"
                        data-show-badge="${escapeHTML(badge.id)}"
                        style="--badge-color:${badge.color}">

                        <i data-lucide="${badge.icon}"></i>

                        <strong>

                            ${escapeHTML(badge.name)}

                        </strong>

                        <small>

                            ${badge.rarity}

                        </small>

                    </button>

                `).join("")

                : `

                    <p class="profile-empty">

                        ${badges.length

                            ? "No matching badges."

                            : "No badges unlocked yet."

                        }

                    </p>

                `;

        icons();
    }

    function showBadge(badgeId) {

        const badge = getBadges().find(

            item => item.id === badgeId

        );

        if (!badge) return;

        const dialog =

            $("badge-collection-dialog");

        if (!dialog.open) {

            openDialog("badge-collection-dialog");
        }

        const detail =

            $("profile-badge-detail");

        detail.innerHTML = `

            <h3 style="color:${badge.color}">

                ${escapeHTML(badge.name)}

            </h3>

            <p>

                ${escapeHTML(badge.description)}

            </p>

            <p>

                Rarity: ${badge.rarity}

            </p>

        `;

        detail.hidden = false;

        detail.scrollIntoView({

            block: "nearest",

            behavior: "auto"

        });
    }

    /* =====================================
       FAVOURITE ARTISTS
       ===================================== */

    const getArtists = () => catalog;
    function getFavouriteArtists() {

        return getArtists().filter(artist =>

            profile.favoriteArtists.includes(

                artist.id

            )

        );
    }

    function renderArtistPhoto(artist) {

        const photo = safePhoto(artist.photo);

        return `

            <div class="profile-artist-photo">

                ${photo

                    ? `

                        <img
                            src="${escapeHTML(photo)}"
                            alt="${escapeHTML(artist.name)}"
                            loading="lazy">

                    `

                    : `

                        <i data-lucide="headphones"></i>

                    `

                }

            </div>

        `;
    }

    function renderFavouriteArtists() {

        const artists = getFavouriteArtists();

        const container =

            $("profile-favourite-artists");

        container.innerHTML = artists.length

            ? artists.map(artist => `

                <article class="profile-artist-card">

                    ${renderArtistPhoto(artist)}

                    <button
                        type="button"
                        class="profile-remove-artist"
                        data-toggle-artist="${escapeHTML(artist.id)}"
                        aria-label="Remove ${escapeHTML(artist.name)} from favourites">

                        <i data-lucide="heart"></i>

                    </button>

                    <div class="profile-artist-info">

                        <strong>

                            ${escapeHTML(artist.name)}

                        </strong>

                        <span>

                            ${escapeHTML(artist.genre || "")}

                        </span>

                    </div>

                </article>

            `).join("")

            : `

                <p class="profile-empty">

                    Add your favourite artists from
                    the festival lineup.

                </p>

            `;

        icons();
    }

    function renderArtistPicker() {

        const query = $("artist-search")

            .value.toLowerCase().trim();

        const artists = getArtists().filter(artist =>

            `${artist.name} ${artist.genre || ""}`

                .toLowerCase()

                .includes(query)

        );

        $("profile-artist-picker").innerHTML =

            artists.length

                ? artists.map(artist => {

                    const selected =

                        profile.favoriteArtists

                            .includes(artist.id);

                    return `

                        <button
                            type="button"
                            class="profile-artist-option ${

                                selected ? "selected" : ""

                            }"
                            data-toggle-artist="${escapeHTML(artist.id)}"
                            aria-pressed="${selected}">

                            ${renderArtistPhoto(artist)}

                            <div class="profile-artist-option-info">

                                <strong>

                                    ${escapeHTML(artist.name)}

                                </strong>

                                <small>

                                    ${escapeHTML(artist.genre || "")}

                                </small>

                            </div>

                            <i data-lucide="heart"></i>

                        </button>

                    `;

                }).join("")

                : `

                    <p class="profile-empty">

                        No artists found.

                        Artists are managed in the
                        Admin Dashboard.

                    </p>

                `;

        icons();
    }

    function toggleFavouriteArtist(id) {
        return api.once("favorite:" + id, async () => {
            const path = "/api/v1/artists/" + id + "/favorite";
            try {
                if (profile.favoriteArtists.includes(id)) await api.delete(path);
                else await api.post(path);
                await loadProfile();
            } catch (error) { festivalError(error); }
        });
    }

    function openDialog(id) {

        const dialog = $(id);

        if (!dialog || dialog.open) return;

        if (id === "edit-profile-dialog") {

            prepareEditForm();
        }

        if (id === "badge-collection-dialog") {

            $("badge-search").value = "";

            $("profile-badge-detail").hidden = true;

            renderBadgeCollection();
        }

        if (id === "artists-dialog") {

            $("artist-search").value = "";

            renderArtistPicker();
        }

        dialog.showModal();

        icons();
    }

    function showComingSoon(feature) {

        $("coming-soon-title").textContent =

            feature;

        $("coming-soon-description").textContent =
            "This feature is unavailable.";

        openDialog("profile-coming-soon");
    }

    /* =====================================
       RENDER ALL
       ===================================== */

    function renderAll() {

        renderProfile();

        $("profile-friends-count").textContent =

            getFriendCount();

        renderBadgePreview();

        renderFavouriteArtists();


        if ($("artists-dialog").open) {

            renderArtistPicker();
        }

        if ($("badge-collection-dialog").open) {

            renderBadgeCollection();

            $("profile-badge-detail").hidden = true;
        }

        icons();
    }

    /* =====================================
       EVENTS
       ===================================== */

    function bindEvents() {

        document.addEventListener(

            "click",

            event => {

                const openButton = event.target.closest(

                    "[data-open-dialog]"

                );

                if (openButton) {

                    openDialog(

                        openButton.dataset.openDialog

                    );

                    return;
                }

                const closeButton = event.target.closest(

                    "[data-close-dialog]"

                );

                if (closeButton) {

                    $(

                        closeButton.dataset.closeDialog

                    )?.close();

                    return;
                }

                const artistButton = event.target.closest(

                    "[data-toggle-artist]"

                );

                if (artistButton) {

                    toggleFavouriteArtist(

                        artistButton.dataset.toggleArtist

                    );

                    return;
                }

                const badgeButton = event.target.closest(

                    "[data-show-badge]"

                );

                if (badgeButton) {

                    showBadge(

                        badgeButton.dataset.showBadge

                    );

                    return;
                }

                const comingSoon = event.target.closest(

                    "[data-coming-soon]"

                );

                if (comingSoon) {

                    showComingSoon(

                        comingSoon.dataset.comingSoon

                    );
                }

            }

        );

        $("edit-profile-form").addEventListener(

            "submit",

            handleProfileSubmit

        );

        $("change-photo").addEventListener(

            "click",

            () => $("profile-photo-input").click()

        );

        $("profile-photo-input").addEventListener(

            "change",

            handlePhotoChange

        );

        $("artist-search").addEventListener(

            "input",

            renderArtistPicker

        );

        $("badge-search").addEventListener(

            "input",

            () => {

                $("profile-badge-detail").hidden = true;

                renderBadgeCollection();

            }

        );

    }

    window.festivalReady.then(user => {
        if (!user) return;
        loadProfile();
        window.addEventListener("festival:sync", loadProfile);
        window.addEventListener("festival:live", ({detail}) => {
            if (detail.type.startsWith("friends.") || detail.type.startsWith("lineup.")) loadProfile();
        });
    });
})();
