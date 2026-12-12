
"use strict";

document.body.hidden = true;

// =====================================
// ICONS
// =====================================

function refreshIcons() {
    if (window.lucide) {
        lucide.createIcons();
    }
}

// =====================================
// PAGE CONFIGURATION
// =====================================

const pages = {

    overview: {
        title: "Overview",
        description: "Manage and monitor your festival operations.",
        icon: "layout-dashboard"
    },

    map: {
        title: "Festival Map",
        description: "Manage festival locations and points of interest.",
        icon: "map"
    },

    restaurants: {
        title: "Restaurants",
        description: "Manage restaurants, menus, products and prices.",
        icon: "utensils"
    },

    artists: {
        title: "Artists",
        description: "Manage the festival lineup and artist profiles.",
        icon: "mic-vocal"
    },

    schedule: {
        title: "Schedule",
        description: "Manage stages, artists and performance times.",
        icon: "calendar-days"
    },

    announcements: {
        title: "Announcements",
        description: "Send announcements and notifications to participants.",
        icon: "megaphone"
    },

    participants: {
        title: "Participants",
        description: "Manage registered festival participants.",
        icon: "users"
    },

    feed: {
        title: "Feed & Wall",
        description: "Moderate posts and manage the live festival wall.",
        icon: "images"
    },

    badges: {
        title: "Badges",
        description: "Manage achievements, badges and festival rewards.",
        icon: "award"
    },

    games: {
        title: "Games",
        description: "Manage festival games and leaderboards.",
        icon: "gamepad-2"
    },

    settings: {
        title: "Settings",
        description: "Configure your festival workspace.",
        icon: "settings"
    }

};

// =====================================
// DOM ELEMENTS
// =====================================

const navItems = document.querySelectorAll(".nav-item");

const pageTitle = document.getElementById("page-title");
const pageDescription = document.getElementById("page-description");
const breadcrumbPage = document.getElementById("breadcrumb-page");

const overviewContent = document.getElementById("overview-content");
const moduleContent = document.getElementById("module-content");
const festivalMapContent = document.getElementById("festival-map-content");

const moduleTitle = document.getElementById("module-title");
const headingAction = document.getElementById("heading-action");

const sidebar = document.getElementById("sidebar");
const sidebarOverlay = document.getElementById("sidebar-overlay");

const menuButton = document.getElementById("menu-button");

// =====================================
// TOAST
// =====================================

let toastTimeout;

function showToast(message) {

    const toast = document.getElementById("toast");

    document.getElementById("toast-message").textContent = message;

    toast.hidden = false;

    clearTimeout(toastTimeout);

    toastTimeout = setTimeout(() => {
        toast.hidden = true;
    }, 3500);

}

// =====================================
// MOBILE SIDEBAR
// =====================================

function openSidebar() {

    sidebar.classList.add("open");
    sidebarOverlay.classList.add("visible");

    menuButton.setAttribute("aria-expanded", "true");

}

function closeSidebar() {

    sidebar.classList.remove("open");
    sidebarOverlay.classList.remove("visible");

    menuButton.setAttribute("aria-expanded", "false");

}

menuButton.addEventListener("click", () => {

    if (sidebar.classList.contains("open")) {
        closeSidebar();
    } else {
        openSidebar();
    }

});

sidebarOverlay.addEventListener("click", closeSidebar);

// =====================================
// RECENT ACTIVITY
// =====================================

let recentActivity = [];
async function logActivity(message) {
    try {
        const saved = await window.HackstageAPI.post("/api/v1/admin/activity", { message: String(message) });
        recentActivity.unshift(saved);
        recentActivity = recentActivity.slice(0, 20);
        renderActivity();
    } catch (error) {
        console.warn("Could not record dashboard activity.", error);
    }
}

function renderActivity() {

    const container = document.getElementById("recent-activity");

    if (!recentActivity.length) {

        container.className = "empty-state";

        container.innerHTML = `
            <div class="empty-icon">
                <i data-lucide="activity"></i>
            </div>

            <strong>No recent activity</strong>

            <p>Workspace updates will appear here.</p>
        `;

        refreshIcons();

        return;

    }

    container.className = "activity-list";
    container.replaceChildren();

    recentActivity.slice(0, 5).forEach(item => {

        const row = document.createElement("div");

        row.className = "activity-row";

        const icon = document.createElement("i");

        icon.setAttribute("data-lucide", "activity");

        const details = document.createElement("div");

        const message = document.createElement("strong");

        message.textContent = item.message;

        const date = document.createElement("small");

        date.textContent = new Date(item.date).toLocaleString("en-GB");

        details.append(message, date);

        row.append(icon, details);

        container.appendChild(row);

    });

    refreshIcons();

}

// =====================================
// MODULE ERROR
// =====================================

function showModuleError(name, path, error = null) {

    moduleContent.hidden = false;

    moduleTitle.textContent = `${name} module unavailable`;

    const description = moduleContent.querySelector(
        ".module-placeholder p"
    );

    if (description) {

        description.textContent =
            error?.message || `Could not initialize ${name}. Check ${path}.`;

    }

    showToast(`Could not load ${name} module.`);

    console.error(
        `${name}: check ${path}`,
        error || "Module is missing."
    );

}

// =====================================
// PAGE NAVIGATION
// =====================================

async function submitOnce(form, action) {
    if (form.ariaBusy === "true") return;
    const button = form.querySelector('[type="submit"]');
    form.ariaBusy = "true";
    if (button) button.disabled = true;
    try { await action(); }
    catch (error) { showToast(error.message); }
    finally {
        if (button) button.disabled = false;
        form.ariaBusy = "false";
    }
}

const modules = {map:FestivalMap, restaurants:Restaurants, artists:Artists, schedule:Schedule,
    participants:Participants, announcements:Announcements, badges:Badges, feed:Feed, settings:Settings};
let authenticated = false, navigating = false, destination = null;
async function navigateTo(pageName) {
    if (!authenticated) return;
    destination = pageName;
    if (navigating) return;
    navigating = true;
    try {
        while (destination !== null) {
            const target = destination;
            destination = null;
            pageTitle.setAttribute("aria-busy","true");
            try { await openPage(target); }
            catch (error) { showModuleError(target, "festival API", error); }
        }
    } finally { navigating = false; pageTitle.removeAttribute("aria-busy"); }
}

async function openPage(pageName) {

    if (!Object.hasOwn(pages, pageName)) {
        pageName = "overview";
    }

    const page = pages[pageName];

    // UPDATE SIDEBAR

    navItems.forEach(item => {

        const active = item.dataset.page === pageName;

        item.classList.toggle("active", active);

        if (active) {

            item.setAttribute("aria-current", "page");

        } else {

            item.removeAttribute("aria-current");

        }

    });

    // UPDATE PAGE HEADER

    pageTitle.textContent = page.title;

    pageDescription.textContent = page.description;

    breadcrumbPage.textContent = page.title;

    document.title = `REVOLUTION — ${page.title}`;

    // HIDE STATIC SECTIONS

    overviewContent.hidden = true;

    festivalMapContent.hidden = true;

    moduleContent.hidden = true;

    headingAction.hidden = true;

    const placeholderDescription = moduleContent.querySelector(
        ".module-placeholder p"
    );

    if (placeholderDescription) {

        placeholderDescription.textContent =
            "This module is currently under development.";

    }
    for (const [name, module] of Object.entries(modules)) {
        if (name !== pageName) module.deactivate();
    }
    closeSidebar();
    if (pageName === "overview") {
        overviewContent.hidden = false;
        headingAction.hidden = false;
        await loadOverview();
    } else if (modules[pageName]) {
        pageDescription.textContent = "Loading…";
        festivalMapContent.hidden = pageName !== "map";
        try { await modules[pageName].init(); }
        finally { pageDescription.textContent = page.description; }
    } else {
        moduleContent.hidden = false;
        moduleTitle.textContent = page.title;
    }

    // FINALIZE NAVIGATION

    refreshIcons();

    closeSidebar();

    window.scrollTo({
        top: 0,
        behavior: "auto"
    });

}

// =====================================
// REQUEST NAVIGATION
// =====================================

function requestNavigation(pageName) {

    if (window.location.hash === `#${pageName}`) {

        navigateTo(pageName);

    } else {

        window.location.hash = pageName;

    }

}

// =====================================
// SIDEBAR NAVIGATION
// =====================================

navItems.forEach(item => {

    item.addEventListener("click", () => {

        requestNavigation(item.dataset.page);

    });

});

// =====================================
// QUICK ACTIONS
// =====================================

document.addEventListener("click", event => {

    const button = event.target.closest("[data-target]");

    if (!button) return;

    requestNavigation(button.dataset.target);

});

// =====================================
// BROWSER NAVIGATION
// =====================================

window.addEventListener("hashchange", () => {

    navigateTo(
        window.location.hash.slice(1) || "overview"
    );

});

// =====================================
// CURRENT DATE
// =====================================

function updateDate() {

    document.getElementById("current-date").textContent =
        new Date().toLocaleDateString("en-GB", {

            weekday: "short",

            day: "numeric",

            month: "short",

            year: "numeric"

        });

}

updateDate();

// =====================================
// NOTIFICATIONS
// =====================================

const notificationButton =
    document.getElementById("notification-button");

const notificationPanel =
    document.getElementById("notification-panel");

function setNotifications(open) {

    notificationPanel.hidden = !open;

    notificationButton.setAttribute(
        "aria-expanded",
        String(open)
    );

}

notificationButton.addEventListener("click", () => {

    setNotifications(notificationPanel.hidden);

});

document.getElementById("close-notifications")
    .addEventListener("click", () => {

        setNotifications(false);

    });

document.addEventListener("click", event => {

    if (
        !notificationPanel.contains(event.target) &&
        !notificationButton.contains(event.target)
    ) {

        setNotifications(false);

    }

});

// =====================================
// KEYBOARD EVENTS
// =====================================

document.addEventListener("keydown", event => {

    if (event.key === "Escape") {

        setNotifications(false);

        closeSidebar();

    }

});

// =====================================
// LOGOUT
// =====================================

document.getElementById("logout-button")
    .addEventListener("click", async () => {
        try {
            await window.AuthManager.logout();
        } catch { alert("Signed out locally. The server could not confirm logout."); }
        finally {
            window.location.assign("../auth/login.html");
        }
    });

// =====================================
// INITIALIZE DASHBOARD
// =====================================

async function loadOverview() {
    try {
            const stats = await window.HackstageAPI.get("/api/v1/admin/dashboard");
            const values = {
                "participants-count": stats.total_participants,
                "artists-count": stats.total_artists,
                "locations-count": stats.total_locations,
                "restaurants-count": stats.total_restaurants,
                "stages-count": stats.total_stages,
                "announcements-count": stats.total_announcements,
                "badges-count": stats.total_badges_awarded
            };
            for (const [id, value] of Object.entries(values)) {
                const element = document.getElementById(id);
                if (element && Number.isFinite(Number(value))) element.textContent = String(value);
            }
            recentActivity = (await HackstageAPI.get("/api/v1/admin/activity", {limit:20})).items;
        renderActivity();
        const upcoming = await HackstageAPI.get("/api/v1/performances/upcoming", {limit:5});
        const table = document.getElementById("performances-table");
        table.replaceChildren();
        if (!upcoming.items.length) {
            const cell = table.insertRow().insertCell();
            cell.colSpan = 4;
            cell.textContent = "No upcoming performances.";
        }
        for (const item of upcoming.items) {
            const row = table.insertRow();
            const time = new Date(item.start_time).toLocaleString(undefined,{timeZone:item.festival_timezone});
            for (const value of [item.artist_name, item.stage_name, time, item.status]) row.insertCell().textContent = value;
        }
    } catch (error) { showToast(error.message); }
}

async function initializeDashboard() {
    try {
        await AuthManager.ensureSession("ADMIN");
        authenticated = true;
        document.body.hidden = false;
        refreshIcons();
        navigateTo(location.hash.slice(1) || "overview");
    } catch (error) {
        if (error.user) AuthManager.redirectForRole(error.user.role);
        else if (error.status !== 401) location.replace("../auth/login.html");
    }
}
initializeDashboard();
