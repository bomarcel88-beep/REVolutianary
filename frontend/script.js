"use strict";

const CONFIG = { loginPage: "auth/login.html" };

const FEATURES = {
    friends: { name: "Friends", description: "Connect with friends." },
    feed: { name: "Feed", description: "The feed is not available yet." },

    explore: {
        name: "Explore",
        description: "Discover everything the festival has to offer."
    },

    map: {
        name: "Festival Map",
        description: "Find stages, restaurants, friends and festival locations.",
        setting: "map"
    },

    artists: {
        name: "Artists & Lineup",
        description: "Discover artists and create your personal festival schedule."
    },

    restaurants: {
        name: "Food & Drinks",
        description: "Explore festival restaurants, menus and prices."
    },

    arcade: {
        name: "REV Arcade",
        description: "Play endless games and compete for the highest score.",
        setting: "games"
    },

    social: {
        name: "Community",
        description: "Connect with friends and share your festival moments."
    },

    profile: {
        name: "Your Profile",
        description: "Manage your profile, achievements and favorite artists."
    },

    notifications: {
        name: "Notifications",
        description: "Stay updated with festival announcements.",
        setting: "notifications"
    },

    ai: {
        name: "REV AI",
        description: "Discover your personal AI festival assistant.",
        setting: "ai"
    }

};

// Registered modules will be added here
// as we develop the participant application.

const moduleHandlers = new Map();

let currentUser = null;
let festivalSettings = null;
let countdownInterval = null;
let sessionRequest = null;
let sessionChecked = false;
let lastFocusedElement = null;
let pendingFeature = null;


// =========================================
// HELPERS
// =========================================

function el(id) {
    return document.getElementById(id);
}

function refreshIcons() {

    if (window.lucide) {
        lucide.createIcons();
    }

}

function getFeature(key) {

    return Object.hasOwn(FEATURES, key)
        ? FEATURES[key]
        : null;

}

function setText(id, value) {

    const element = el(id);

    if (element) {
        element.textContent = value;
    }

}


// =========================================
// FESTIVAL SETTINGS
// =========================================

function loadFestivalSettings() {
    return festivalSettings || {};
}

function parseFestivalDate(value) {

    if (typeof value !== "string" || !value) {
        return null;
    }

    // Settings stores a local date and time
    // in the festival timezone.

    const match = value.match(
        /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/
    );

    if (!match) {
        return null;
    }

    const [, year, month, day, hour, minute] = match;

    const target = Date.UTC(
        Number(year),
        Number(month) - 1,
        Number(day),
        Number(hour),
        Number(minute)
    );

    let timestamp = target;

    try {

        const formatter = new Intl.DateTimeFormat(
            "en-GB",
            {
                timeZone: "Europe/Bucharest",
                year: "numeric",
                month: "2-digit",
                day: "2-digit",
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
                hourCycle: "h23"
            }
        );

        for (let i = 0; i < 4; i++) {

            const parts = Object.fromEntries(

                formatter.formatToParts(
                    new Date(timestamp)
                ).map(part => [
                    part.type,
                    part.value
                ])

            );

            const represented = Date.UTC(
                Number(parts.year),
                Number(parts.month) - 1,
                Number(parts.day),
                Number(parts.hour),
                Number(parts.minute),
                Number(parts.second)
            );

            const difference = target - represented;

            timestamp += difference;

            if (difference === 0) {
                return timestamp;
            }

        }

        return null;

    } catch (error) {

        return null;

    }

}

function formatFestivalDate(timestamp) {

    return new Intl.DateTimeFormat(
        "en-GB",
        {
            day: "numeric",
            month: "long",
            year: "numeric",
            timeZone: "Europe/Bucharest"
        }
    ).format(new Date(timestamp));

}

function applyFestivalSettings() {

    festivalSettings = loadFestivalSettings();

    const festival = festivalSettings?.festival;

    setText(
        "festival-location",
        festival?.location || "Festival location"
    );

    setText(
        "hero-description",
        festival?.description ||
        "More than music. More than a festival. Discover new sounds, find your people and make every second unforgettable."
    );

    const start = parseFestivalDate(
        festival?.startAt
    );

    const end = parseFestivalDate(
        festival?.endAt
    );

    if (start !== null && end !== null) {

        setText(
            "festival-date",
            `${formatFestivalDate(start)} — ${formatFestivalDate(end)}`
        );

    } else {

        setText(
            "festival-date",
            "Dates to be announced"
        );

    }

    initializeCountdown(start);

}


// =========================================
// COUNTDOWN
// =========================================

function initializeCountdown(startAt) {

    clearInterval(countdownInterval);

    countdownInterval = null;

    const section = el("countdown-section");

    if (
        startAt === null ||
        startAt <= Date.now() ||
        festivalSettings?.festival?.status === "ended" ||
        festivalSettings?.festival?.status === "live"
    ) {

        section.hidden = true;

        return;

    }

    section.hidden = false;

    function updateCountdown() {

        const remaining = Math.max(
            0,
            startAt - Date.now()
        );

        const totalSeconds = Math.floor(
            remaining / 1000
        );

        const days = Math.floor(
            totalSeconds / 86400
        );

        const hours = Math.floor(
            (totalSeconds % 86400) / 3600
        );

        const minutes = Math.floor(
            (totalSeconds % 3600) / 60
        );

        const seconds = totalSeconds % 60;

        setText(
            "countdown-days",
            String(days).padStart(2, "0")
        );

        setText(
            "countdown-hours",
            String(hours).padStart(2, "0")
        );

        setText(
            "countdown-minutes",
            String(minutes).padStart(2, "0")
        );

        setText(
            "countdown-seconds",
            String(seconds).padStart(2, "0")
        );

        if (remaining === 0) {

            clearInterval(countdownInterval);

            countdownInterval = null;

            section.hidden = true;

        }

    }

    updateCountdown();

    countdownInterval = setInterval(
        updateCountdown,
        1000
    );

}


// =========================================
// AUTHENTICATION
// =========================================

async function checkSession() {
    const user = await window.festivalReady;
    currentUser = user && { role: user.role, username: user.username || user.full_name || "Participant" };
    sessionChecked = true;
    updateAuthInterface();
    return currentUser;
}

function updateAuthInterface() {

    const loggedIn = currentUser !== null;

    el("guest-actions").hidden = loggedIn;

    el("user-actions").hidden = !loggedIn;

    el("join-section").hidden = loggedIn;

    if (loggedIn) {

        const name = currentUser.username.trim();

        setText(
            "avatar-initial",
            name.charAt(0).toUpperCase() || "U"
        );

    }

}


// =========================================
// AUTHENTICATION MODAL
// =========================================

function openAuthModal(featureKey) {

    const feature = getFeature(featureKey);

    if (!feature) {
        return;
    }

    pendingFeature = featureKey;

    const modal = el("auth-modal");

    setText(

        "auth-modal-description",

        `Log in to access ${feature.name} and unlock your full festival experience.`

    );

    const next = `/#${featureKey}`;

    const params = new URLSearchParams({
        next
    });

    el("modal-login").href =
        `${CONFIG.loginPage}?${params.toString()}`;


    if (!modal.open) {

        lastFocusedElement = document.activeElement;

        modal.showModal();

        document.body.classList.add("modal-open");

    }

    refreshIcons();

}

function closeAuthModal() {

    const modal = el("auth-modal");

    if (modal.open) {

        modal.close();

    }

}

function handleDialogClosed() {

    if (
        !el("auth-modal").open &&
        !el("feature-modal").open
    ) {

        document.body.classList.remove("modal-open");

    }

    if (
        lastFocusedElement instanceof HTMLElement &&
        lastFocusedElement.isConnected
    ) {

        lastFocusedElement.focus();

    }

    lastFocusedElement = null;

}


// =========================================
// FEATURE MANAGEMENT
// =========================================

function isFeatureEnabled(key) {

    const feature = getFeature(key);

    if (!feature) {
        return false;
    }

    if (!feature.setting) {
        return true;
    }

    return festivalSettings?.features?.[
        feature.setting
    ] !== false;

}

function showFeatureModal(title, description) {

    const modal = el("feature-modal");

    setText("feature-modal-title", title);

    setText(
        "feature-modal-description",
        description
    );

    if (!modal.open) {

        lastFocusedElement = document.activeElement;

        modal.showModal();

        document.body.classList.add("modal-open");

    }

    refreshIcons();

}

function closeFeatureModal() {

    const modal = el("feature-modal");

    if (modal.open) {

        modal.close();

    }

}

async function openFeature(key) {

    const feature = getFeature(key);

    if (!feature) {
        return;
    }

    if (!sessionChecked) {

        await checkSession();

    }

    // All protected features require a verified session.

    if (!currentUser) {

        openAuthModal(key);

        return;

    }

    // Refresh the session before entering a feature.

    const user = await checkSession();

    if (!user) {

        openAuthModal(key);

        return;

    }

    festivalSettings = loadFestivalSettings();

    if (
        festivalSettings?.application?.maintenance === true
    ) {

        showFeatureModal(

            "Maintenance mode",

            festivalSettings.application.maintenanceMessage ||
            "The festival application is temporarily unavailable."

        );

        return;

    }

    if (!isFeatureEnabled(key)) {

        showFeatureModal(

            "Temporarily unavailable",

            `${feature.name} is currently disabled by the festival organizers.`

        );

        return;

    }

    const handler = moduleHandlers.get(key);

    if (handler) {

        try {

            await handler({

                user: currentUser,

                settings: festivalSettings

            });

        } catch (error) {

            console.error(
                `Could not open ${key}.`,
                error
            );

            showFeatureModal(

                "Something went wrong",

                "Please try again in a moment."

            );

        }

        return;

    }

    // Honest placeholder until the module is implemented.

    showFeatureModal(

        feature.name,

        "This festival experience is currently under development. More is coming soon."

    );

}

function registerFeature(key, handler) {

    if (
        !getFeature(key) ||
        typeof handler !== "function"
    ) {

        throw new Error(
            "Invalid festival module."
        );

    }

    moduleHandlers.set(key, handler);

}


// =========================================
// NAVIGATION
// =========================================

function bindNavigation() {

    document.addEventListener("click", event => {

        if (!(event.target instanceof Element)) {
            return;
        }

        const protectedButton = event.target.closest(
            "[data-protected]"
        );

        if (!protectedButton) {
            return;
        }

        event.preventDefault();

        openFeature(
            protectedButton.dataset.protected
        );

    });

    window.addEventListener(
        "hashchange",
        handleHashNavigation
    );

}

function handleHashNavigation() {

    const key = window.location.hash.slice(1);

    if (!key || key === "home") {

        window.scrollTo({
            top: 0,
            behavior: "smooth"
        });

        return;

    }

    if (getFeature(key)) {

        openFeature(key);

    }

}


// =========================================
// MODAL EVENTS
// =========================================

function bindModalEvents() {

    el("close-auth-modal").addEventListener(
        "click",
        closeAuthModal
    );

    el("maybe-later").addEventListener(
        "click",
        closeAuthModal
    );

    el("close-feature-modal").addEventListener(
        "click",
        closeFeatureModal
    );

    el("feature-modal-back").addEventListener(
        "click",
        closeFeatureModal
    );

    const dialogs = [

        el("auth-modal"),

        el("feature-modal")

    ];

    dialogs.forEach(dialog => {

        dialog.addEventListener(
            "close",
            handleDialogClosed
        );

        dialog.addEventListener("click", event => {

            if (event.target !== dialog) {
                return;
            }

            const rect = dialog.getBoundingClientRect();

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


// =========================================
// HEADER
// =========================================

function initializeHeader() {

    const header = document.querySelector(".header");

    function updateHeader() {

        header.classList.toggle(
            "scrolled",
            window.scrollY > 30
        );

    }

    window.addEventListener(
        "scroll",
        updateHeader,
        { passive: true }
    );

    updateHeader();

}


// =========================================
// SCROLL ANIMATIONS
// =========================================

function initializeAnimations() {

    if (

        !("IntersectionObserver" in window) ||

        window.matchMedia(
            "(prefers-reduced-motion: reduce)"
        ).matches

    ) {

        return;

    }

    const elements = document.querySelectorAll(

        ".quick-card, " +

        ".experience-card, " +

        ".community-content, " +

        ".community-visual, " +

        ".arcade-banner, " +

        ".ai-card, " +

        ".join-content"

    );

    const observer = new IntersectionObserver(

        entries => {

            entries.forEach(entry => {

                if (entry.isIntersecting) {

                    entry.target.classList.add(
                        "visible"
                    );

                    observer.unobserve(entry.target);

                }

            });

        },

        {
            threshold: 0.08
        }

    );

    elements.forEach(element => {

        element.classList.add(
            "reveal-pending"
        );

        observer.observe(element);

    });

}


// =========================================
// SETTINGS SYNCHRONIZATION
// =========================================



// =========================================
// PUBLIC APPLICATION INTERFACE
// =========================================

window.Revolution = Object.freeze({

    openFeature,

    registerFeature,

    checkSession,

    getCurrentUser() {

        return currentUser
            ? { ...currentUser }
            : null;

    },

    getSettings() {

        return loadFestivalSettings();

    },

    isFeatureEnabled

});


// =========================================
// INITIALIZATION
// =========================================

async function initialize() {

    refreshIcons();

    setText(
        "current-year",
        new Date().getFullYear()
    );

    initializeHeader();

    initializeAnimations();

    bindNavigation();

    bindModalEvents();


    applyFestivalSettings();
    HackstageAPI.request("/api/v1/festivals/active", {noAuth:true})
        .then(festival => setText("festival-name", festival.name))
        .catch(() => setText("festival-name", "REVOLUTION"));

    updateAuthInterface();

    await checkSession();

    const initialFeature =
        window.location.hash.slice(1);

    if (getFeature(initialFeature)) {

        await openFeature(initialFeature);

    }

}

for (const [feature, path] of Object.entries({
    friends: "friends/friends.html", social: "friends/friends.html",
    map: "map/map.html", explore: "map/map.html", restaurants: "map/map.html#restaurant",
    artists: "lineup/lineup.html", profile: "profile/profile.html"
})) registerFeature(feature, () => location.assign(HackstageAPI.url("modules/" + path)));
registerFeature("notifications", window.showNotifications);

initialize();
