"use strict";

(() => {

    const api = window.HackstageAPI;
    const users = new Map(), requestIds = new Map();
    let results = [], revision = 0, searchTimer, profileRequest = 0;
    function remember(person) {
        users.set(person.id, {
            id: person.id, fullName: person.display_name || person.username || "Participant",
            username: person.username || "—", photo: api.asset(person.avatar_url), bio: person.bio
        });
        return person.id;
    }
    let relationships = {

        friends: [],
        incoming: [],
        outgoing: []

    };

    let selectedTab = "friends";

    let searchQuery = "";

    let selectedProfileId = null;

    let pendingRemoveId = null;

    let toastTimer = null;



    const $ = id => document.getElementById(id);

    /* =====================================
       UTILITIES
       ===================================== */

    function refreshIcons() {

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

    function getUsers() { return Array.from(users.values()); }
    function getUser(id) {

        return getUsers().find(

            user => user.id === id

        ) || null;
    }

    function getInitials(name) {

        return String(name)

            .trim()

            .split(/\s+/)

            .slice(0, 2)

            .map(part => part[0] || "")

            .join("")

            .toUpperCase();
    }

    function safeColor(value) {

        return /^#[0-9a-f]{6}$/i.test(value)

            ? value

            : "#a855f7";
    }

    const safePhoto = api.asset;

    async function loadRelationships() {
        const version = ++revision;
        try {
            const [friends, incoming, outgoing] = await Promise.all([
                api.getAll("/api/v1/friends"), api.getAll("/api/v1/friends/requests/incoming"),
                api.getAll("/api/v1/friends/requests/outgoing")
            ]);
            if (version !== revision) return;
            requestIds.clear();
            const request = row => {
                requestIds.set(row.participant.id, row.id);
                return remember(row.participant);
            };
            relationships = { friends: friends.map(remember), incoming: incoming.map(request), outgoing: outgoing.map(request) };
            renderAll();
            if (selectedProfileId && getRelationship(selectedProfileId) === "friend") openProfile(selectedProfileId);
        } catch (error) {
            if (version === revision) {
                $("friends-list").textContent = error.message;
                showToast(error.message, true);
            }
        }
    }

    function search() {
        clearTimeout(searchTimer);
        results = [];
        renderList();
        const q = searchQuery.trim();
        if (selectedTab !== "discover" || q.length < 2) return;
        $("friends-list").textContent = "Searching…";
        searchTimer = setTimeout(async () => {
            try {
                const matches = await api.getAll("/api/v1/friends/search", {q});
                if (q !== searchQuery.trim() || selectedTab !== "discover") return;
                results = matches.map(remember);
                renderList();
            } catch (error) {
                if (q === searchQuery.trim() && selectedTab === "discover") $("friends-list").textContent = error.message;
            }
        }, 250);
    }

    function getRelationships() {

        return {

            friends: [...relationships.friends],

            incoming: [...relationships.incoming],

            outgoing: [...relationships.outgoing]

        };
    }

    function getRelationship(userId) {

        if (relationships.friends.includes(userId)) {

            return "friend";
        }

        if (relationships.incoming.includes(userId)) {

            return "incoming";
        }

        if (relationships.outgoing.includes(userId)) {

            return "outgoing";
        }

        return "none";
    }

    function change(userId, action) {
        return api.once("friend:" + userId, async () => {
            const base = "/api/v1/friends/requests/";
            const id = requestIds.get(userId);
            try {
                if (action === "send") await api.post(base + userId);
                else if (action === "remove") await api.delete("/api/v1/friends/" + userId);
                else if (!id) throw new Error("This request is no longer available.");
                else if (action === "cancel") await api.delete(base + id);
                else await api.post(base + id + "/" + action);
                await loadRelationships();
                showToast("Friends updated.");
                return true;
            } catch (error) {
                showToast(error.message, true);
                await loadRelationships();
                return false;
            }
        });
    }
    const sendRequest = id => change(id, "send");
    const acceptRequest = id => change(id, "accept");
    const declineRequest = id => change(id, "reject");
    const cancelRequest = id => change(id, "cancel");
    const removeFriend = id => change(id, "remove");
    const getStatus = () => "unknown";
    const formatLastSeen = () => "Presence unavailable";

    function getFriends() {

        return getUsers().filter(

            user => relationships.friends.includes(
                user.id
            )

        );
    }

    /* =====================================
       AVATAR
       ===================================== */

    function renderAvatar(user, showPresence = false) {

        const active =

            showPresence &&

            getStatus(user) === "active";

        const photo = safePhoto(user.photo);

        return `

            <div class="friend-avatar ${active
                ? "is-active"
                : ""}"

                style="--avatar-color:${safeColor(user.color)}">

                ${photo

                    ? `<img
                        src="${escapeHTML(photo)}"
                        alt="${escapeHTML(user.fullName)}"
                        loading="lazy">`

                    : escapeHTML(
                        getInitials(user.fullName)
                    )

                }

            </div>

        `;
    }

    /* =====================================
       STATS
       ===================================== */

    function renderStats() {

        const friends = getFriends();


        $("friends-total").textContent =
            friends.length;

        $("friends-active").textContent =
            "—";

        $("friends-pending").textContent =
            relationships.incoming.length;

        $("incoming-badge").textContent =
            relationships.incoming.length;

        $("incoming-badge").hidden =
            relationships.incoming.length === 0;
    }

    /* =====================================
       TABS
       ===================================== */

    function selectTab(tab) {

        const validTabs = [

            "friends",

            "incoming",

            "outgoing",

            "discover"

        ];

        if (!validTabs.includes(tab)) {

            return;
        }

        selectedTab = tab;

        searchQuery = "";
        results = [];

        $("friends-search").value = "";

        const placeholders = {

            friends: "Search friends...",

            incoming: "Search requests...",

            outgoing: "Search sent requests...",

            discover: "Search name or username..."

        };

        $("friends-search").placeholder =
            placeholders[tab];

        document.querySelectorAll(
            "[data-tab]"
        ).forEach(button => {

            const active =
                button.dataset.tab === tab;

            button.classList.toggle(
                "active",
                active
            );

            button.setAttribute(
                "aria-pressed",
                String(active)
            );

        });

        renderList();
    }

    function getTabUsers() {
        const ids = selectedTab === "discover" ? results : relationships[selectedTab];
        const query = searchQuery.trim().toLowerCase();
        return ids.map(getUser).filter(user => user && (selectedTab === "discover" ||
            (user.fullName + " " + user.username).toLowerCase().includes(query)));
    }

    function iconButton(
        action,
        userId,
        icon,
        label,
        extraClass = ""
    ) {

        return `

            <button
                type="button"
                class="friend-icon-button ${extraClass}"
                data-action="${action}"
                data-user-id="${escapeHTML(userId)}"
                aria-label="${escapeHTML(label)}"
                title="${escapeHTML(label)}">

                <i data-lucide="${icon}"></i>

            </button>

        `;
    }

    function renderActions(user) {

        const id = escapeHTML(user.id);

        const relationship =
            getRelationship(user.id);

        if (relationship === "friend") {

            return `

                ${iconButton(
                    "profile",
                    user.id,
                    "user-round",
                    "View profile"
                )}

                ${iconButton(
                    "remove",
                    user.id,
                    "user-minus",
                    "Remove friend",
                    "remove"
                )}

            `;
        }

        if (relationship === "incoming") {

            return `

                <button
                    type="button"
                    class="friends-primary"
                    data-action="accept"
                    data-user-id="${id}">

                    Accept

                </button>

                ${iconButton(
                    "decline",
                    user.id,
                    "x",
                    "Decline request",
                    "remove"
                )}

            `;
        }

        if (relationship === "outgoing") {

            return `

                <button
                    type="button"
                    class="friends-secondary"
                    data-action="cancel"
                    data-user-id="${id}">

                    Cancel

                </button>

            `;
        }

        return `

            <button
                type="button"
                class="friends-primary"
                data-action="add"
                data-user-id="${id}">

                <i data-lucide="user-plus"></i>

                Add

            </button>

        `;
    }

    /* =====================================
       FRIEND ROW
       ===================================== */

    function renderUser(user) {

        const relationship =
            getRelationship(user.id);

        const isFriend =
            relationship === "friend";

        let statusText = "";

        let statusClass = "";

        if (isFriend) {

            statusText = formatLastSeen(user);

            statusClass = getStatus(user);

        } else if (relationship === "incoming") {

            statusText = "Wants to connect with you";

        } else if (relationship === "outgoing") {

            statusText = "Request pending";

        } else {

            statusText = user.favoriteGenre || "";
        }

        return `

            <article class="friend-row">

                ${renderAvatar(user, isFriend)}

                <div class="friend-info">

                    <strong class="friend-name">

                        ${escapeHTML(user.fullName)}

                    </strong>

                    <span class="friend-username">

                        @${escapeHTML(user.username)}

                    </span>

                    <span class="friend-status ${statusClass}">

                        ${escapeHTML(statusText)}

                    </span>

                </div>

                <div class="friend-actions">

                    ${renderActions(user)}

                </div>

            </article>

        `;
    }

    /* =====================================
       EMPTY STATE
       ===================================== */

    function renderEmpty() {

        const messages = {

            friends: {

                icon: "users",

                title: "No friends yet",

                description:
                    "Discover new people and start connecting."

            },

            incoming: {

                icon: "inbox",

                title: "You're all caught up",

                description:
                    "New friend requests will appear here."

            },

            outgoing: {

                icon: "send",

                title: "No sent requests",

                description:
                    "Your pending friend requests will appear here."

            },

            discover: {

                icon: "search",

                title: "No new people found",

                description:
                    "Enter at least two characters to find a participant."

            }

        };

        const message = searchQuery.trim()

            ? {

                icon: "search",

                title: "No results found",

                description:
                    "Try another name or username."

            }

            : messages[selectedTab];

        return `

            <div class="friends-empty">

                <i data-lucide="${message.icon}"></i>

                <h3>${message.title}</h3>

                <p>${message.description}</p>

            </div>

        `;
    }

    function renderList() {

        const users = getTabUsers();

        $("friends-list").innerHTML = users.length

            ? users.map(renderUser).join("")

            : renderEmpty();

        refreshIcons();
    }

    /* =====================================
       FRIEND PROFILE
       ===================================== */

    function renderProfile(userId) {

        const user = getUser(userId);

        if (
            !user ||
            getRelationship(userId) !== "friend"
        ) {

            return false;
        }

        const locationAllowed =

        $("friend-profile-content").innerHTML = `

            <div class="friend-profile-hero">

                ${renderAvatar(user, true)}

                <h2>${escapeHTML(user.fullName)}</h2>

                <span class="friend-username">

                    @${escapeHTML(user.username)}

                </span>

                <span class="friend-status ${getStatus(user)}">

                    ${escapeHTML(formatLastSeen(user))}

                </span>

            </div>

            <div class="friend-profile-field">

                <span>About</span>

                <strong>

                    ${escapeHTML(
                        user.bio || "No bio yet."
                    )}

                </strong>

            </div>

                <div class="friend-profile-actions">

                <button
                    type="button"
                    class="friends-danger"
                    data-action="remove"
                    data-user-id="${escapeHTML(user.id)}">

                    <i data-lucide="user-minus"></i>

                    Remove friend

                </button>

            </div>

        `;

        refreshIcons();

        return true;
    }

    async function openProfile(userId) {
        const request = ++profileRequest;
        try {
            const person = await api.get("/api/v1/participants/" + userId + "/public-profile");
            if (request !== profileRequest || getRelationship(userId) !== "friend") return;
            remember(person);
            if (!renderProfile(userId)) return;
            selectedProfileId = userId;
            const dialog = $("friend-profile-dialog");
            if (!dialog.open) dialog.showModal();
        } catch (error) {
            if (request !== profileRequest) return;
            $("friend-profile-dialog").close();
            showToast(error.status === 404 ? "This profile is private or unavailable." : error.message, true);
        }
    }

    /* =====================================
       REMOVE CONFIRMATION
       ===================================== */

    function openRemoveDialog(userId) {

        const user = getUser(userId);

        if (
            !user ||
            getRelationship(userId) !== "friend"
        ) {

            return;
        }

        pendingRemoveId = userId;

        $("remove-friend-description").textContent =

            `Are you sure you want to remove ${user.fullName} from your friends?`;

        const profile = $("friend-profile-dialog");

        if (profile.open) {

            profile.close();
        }

        const dialog = $("remove-friend-dialog");

        if (!dialog.open) {

            dialog.showModal();
        }
    }

    /* =====================================
       TOAST
       ===================================== */

    function showToast(message, error = false) {

        const toast = $("friends-toast");

        clearTimeout(toastTimer);

        $("friends-toast-message").textContent =
            message;

        toast.classList.toggle(
            "is-error",
            error
        );

        toast.hidden = false;

        toastTimer = setTimeout(() => {

            toast.hidden = true;

        }, 3200);
    }

    /* =====================================
       RENDER
       ===================================== */

    function renderAll() {

        renderStats();

        renderList();

        const profile = $("friend-profile-dialog");

        if (
            profile.open &&
            selectedProfileId
        ) {

            if (!renderProfile(selectedProfileId)) {

                profile.close();
            }
        }
    }

    /* =====================================
       EVENT HANDLERS
       ===================================== */

    function bindEvents() {

        document.addEventListener("click", event => {

            const tab = event.target.closest(
                "[data-tab]"
            );

            if (tab) {

                selectTab(tab.dataset.tab);

                return;
            }

            const close = event.target.closest(
                "[data-close-dialog]"
            );

            if (close) {

                $(close.dataset.closeDialog)?.close();

                return;
            }

            const button = event.target.closest(
                "[data-action][data-user-id]"
            );

            if (!button) return;

            const userId = button.dataset.userId;

            switch (button.dataset.action) {

                case "add":

                    sendRequest(userId);

                    break;

                case "cancel":

                    cancelRequest(userId);

                    break;

                case "accept":

                    acceptRequest(userId);

                    break;

                case "decline":

                    declineRequest(userId);

                    break;

                case "profile":

                    openProfile(userId);

                    break;

                case "remove":

                    openRemoveDialog(userId);

                    break;
            }

        });

        $("friends-search").addEventListener(

            "input",

            event => {

                searchQuery = event.target.value;

                search();

            }

        );

        $("quick-add-friend").addEventListener(

            "click",

            () => {

                selectTab("discover");

                $("friends-search").focus();

            }

        );

        $("confirm-remove-friend").addEventListener(

            "click",

            async () => {

                if (!pendingRemoveId) return;

                if (await removeFriend(pendingRemoveId)) {

                    pendingRemoveId = null;

                    $("remove-friend-dialog").close();
                }

            }

        );

        $("remove-friend-dialog").addEventListener(

            "close",

            () => {

                pendingRemoveId = null;

            }

        );

        $("friend-profile-dialog").addEventListener(

            "close",

            () => {

                selectedProfileId = null;
                profileRequest++;
            }

        );

        window.addEventListener("festival:sync", loadRelationships);
        window.addEventListener("festival:live", ({detail}) => {
            if (detail.type.startsWith("friends.")) loadRelationships();
        });
    }
    window.festivalReady.then(user => {
        if (!user) return;
        $("friends-list").textContent = "Loading friends…";
        bindEvents();
        refreshIcons();
        loadRelationships();
    });
})();
