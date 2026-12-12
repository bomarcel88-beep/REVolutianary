"use strict";

(() => {
    const $ = selector => document.querySelector(selector);
    const api = window.HackstageAPI;
    const savedEvents = new Set();
    let profile = null;

    function showMessage(id, message, isError = false) {
        const element = document.getElementById(id);
        if (!element) return;
        element.textContent = message || "";
        element.style.color = isError ? "#fb7185" : "";
    }

    function empty(container, message) {
        const item = document.createElement("p");
        item.className = "portal-card";
        item.textContent = message;
        container.replaceChildren(item);
    }

    function card(container, title, description, details = "", className = "") {
        const element = document.createElement("article");
        element.className = `portal-card ${className}`.trim();
        const heading = document.createElement("h3");
        heading.textContent = title || "Festival update";
        element.append(heading);
        if (description) {
            const body = document.createElement("p");
            body.textContent = description;
            element.append(body);
        }
        if (details) {
            const metadata = document.createElement("small");
            metadata.textContent = details;
            element.append(metadata);
        }
        container.append(element);
        return element;
    }

    async function list(path) {
        return api.getAll(path, {}, 100);
    }

    async function loadSchedule() {
        const container = $("#schedule-list");
        showMessage("schedule-message", "Loading schedule…");
        try {
            const [events, saved] = await Promise.all([
                list("/api/v1/schedule"),
                api.get("/api/v1/participants/me/schedule")
            ]);
            savedEvents.clear();
            (Array.isArray(saved) ? saved : []).forEach(event => savedEvents.add(String(event.id)));
            container.replaceChildren();
            events.sort((left, right) => Date.parse(left.start_time) - Date.parse(right.start_time));
            if (!events.length) return empty(container, "The schedule has not been published yet.");
            events.forEach(event => {
                const when = new Date(event.start_time).toLocaleString("en-GB", { timeZone: "Europe/Bucharest", dateStyle: "medium", timeStyle: "short" });
                const item = card(container, event.artist_name || "Artist", `${event.description || "Live performance"}\n${when} · ${event.stage_name || "Stage"}`, event.status);
                const button = document.createElement("button");
                button.type = "button";
                button.className = "secondary-button";
                const updateLabel = () => { button.textContent = savedEvents.has(String(event.id)) ? "Remove from my schedule" : "Add to my schedule"; };
                updateLabel();
                button.addEventListener("click", async () => {
                    button.disabled = true;
                    try {
                        if (savedEvents.has(String(event.id))) {
                            await api.delete(`/api/v1/participants/me/schedule/${event.id}`);
                            savedEvents.delete(String(event.id));
                        } else {
                            await api.post(`/api/v1/participants/me/schedule/${event.id}`, {});
                            savedEvents.add(String(event.id));
                        }
                        updateLabel();
                    } catch (error) { showMessage("schedule-message", error.message, true); }
                    finally { button.disabled = false; }
                });
                item.append(button);
            });
            showMessage("schedule-message", "");
        } catch (error) { empty(container, `Could not load schedule: ${error.message}`); showMessage("schedule-message", "", true); }
    }

    async function loadArtists() {
        const container = $("#artists-list");
        showMessage("artists-message", "Loading artists…");
        try {
            const artists = await list("/api/v1/artists");
            container.replaceChildren();
            if (!artists.length) return empty(container, "Artist information will appear here when it is published.");
            artists.forEach(artist => {
                const item = card(container, artist.name, artist.description || "", artist.genre || "");
                if (artist.image_url) {
                    const image = document.createElement("img");
                    image.src = artist.image_url;
                    image.alt = `${artist.name}`;
                    image.loading = "lazy";
                    image.style.cssText = "max-width:180px;max-height:180px;border-radius:10px;object-fit:cover";
                    item.prepend(image);
                }
            });
            showMessage("artists-message", "");
        } catch (error) { empty(container, `Could not load artists: ${error.message}`); showMessage("artists-message", "", true); }
    }

    async function loadAnnouncements() {
        const container = $("#announcements-list");
        showMessage("announcements-message", "Loading announcements…");
        try {
            const announcements = await list("/api/v1/notifications/me");
            container.replaceChildren();
            if (!announcements.length) return empty(container, "There are no current announcements.");
            announcements.sort((left, right) => {
                const urgent = value => value.priority === "URGENT" || value.type === "EMERGENCY" ? 1 : 0;
                return urgent(right) - urgent(left) || Date.parse(right.publish_at || right.created_at) - Date.parse(left.publish_at || left.created_at);
            });
            announcements.forEach(announcement => {
                const urgent = announcement.priority === "URGENT" || announcement.type === "EMERGENCY";
                const when = new Date(announcement.publish_at || announcement.created_at).toLocaleString("en-GB", { timeZone: "Europe/Bucharest", dateStyle: "medium", timeStyle: "short" });
                const item = card(container, `${urgent ? "⚠ " : ""}${announcement.title}`, announcement.message, `${announcement.type} · ${when}${announcement.is_read ? " · Read" : " · Unread"}`, urgent ? "portal-emergency" : "");
                if (!announcement.is_read) {
                    const button = document.createElement("button");
                    button.type = "button";
                    button.className = "secondary-button";
                    button.textContent = "Mark as read";
                    button.addEventListener("click", async () => {
                        button.disabled = true;
                        try { await api.patch(`/api/v1/notifications/${announcement.id}/read`, {}); await loadAnnouncements(); }
                        catch (error) { showMessage("announcements-message", error.message, true); button.disabled = false; }
                    });
                    item.append(button);
                }
            });
            showMessage("announcements-message", "");
        } catch (error) { empty(container, `Could not load announcements: ${error.message}`); showMessage("announcements-message", "", true); }
    }

    async function loadBadges() {
        const container = $("#badges-list");
        showMessage("badges-message", "Loading badges…");
        try {
            const [available, achievements] = await Promise.all([
                list("/api/v1/badges"),
                api.get("/api/v1/participants/me/achievements")
            ]);
            const earned = new Map((Array.isArray(achievements) ? achievements : []).map(row => [String(row.badge.id), row.awarded_at]));
            container.replaceChildren();
            if (!available.length) return empty(container, "There are no active badges yet.");
            available.forEach(badge => {
                const awarded = earned.get(String(badge.id));
                const item = card(container, badge.name, badge.description || "", awarded ? `Earned ${new Date(awarded).toLocaleDateString("en-GB")}` : `${badge.rarity} · ${badge.points} points`);
                if (badge.icon) {
                    const icon = document.createElement("span");
                    icon.setAttribute("aria-hidden", "true");
                    icon.textContent = badge.icon;
                    item.prepend(icon);
                }
            });
            showMessage("badges-message", "");
        } catch (error) { empty(container, `Could not load badges: ${error.message}`); showMessage("badges-message", "", true); }
    }

    async function loadProfile() {
        showMessage("profile-message", "Loading profile…");
        try {
            profile = await api.get("/api/v1/participants/me");
            $("#profile-email").value = profile.email || "";
            $("#profile-username").value = profile.username || "";
            $("#profile-full-name").value = profile.full_name || "";
            $("#profile-ticket").textContent = profile.ticket || "standard";
            showMessage("profile-message", "");
        } catch (error) { showMessage("profile-message", `Could not load profile: ${error.message}`, true); }
    }

    async function saveProfile(event) {
        event.preventDefault();
        const button = $("#profile-save");
        button.disabled = true;
        try {
            profile = await api.patch("/api/v1/participants/me", {
                username: $("#profile-username").value.trim(),
                full_name: $("#profile-full-name").value.trim() || null
            });
            $("#profile-ticket").textContent = profile.ticket || "standard";
            showMessage("profile-message", "Profile saved.");
        } catch (error) { showMessage("profile-message", error.message, true); }
        finally { button.disabled = false; }
    }

    function bindTabs() {
        document.querySelectorAll("[data-portal-tab]").forEach(button => button.addEventListener("click", async () => {
            document.querySelectorAll("[data-portal-tab]").forEach(tab => tab.classList.toggle("active", tab === button));
            document.querySelectorAll("[data-portal-panel]").forEach(panel => { panel.hidden = panel.dataset.portalPanel !== button.dataset.portalTab; });
            const loaders = { schedule: loadSchedule, artists: loadArtists, announcements: loadAnnouncements, badges: loadBadges, profile: loadProfile };
            await loaders[button.dataset.portalTab]?.();
        }));
        $("#profile-form").addEventListener("submit", saveProfile);
        $("#logout-button").addEventListener("click", async () => {
            try { await window.AuthManager.logout(); }
            finally { location.assign("../auth/login.html"); }
        });
    }

    document.addEventListener("DOMContentLoaded", async () => {
        document.body.hidden = true;
        bindTabs();
        try {
            await window.AuthManager.ensureSession("USER");
            await window.FestivalMap.init({ readOnly: true });
            document.body.hidden = false;
        } catch (error) {
            if (error.user) window.AuthManager.redirectForRole(error.user.role);
            else location.replace("../auth/login.html");
        }
    });
})();
