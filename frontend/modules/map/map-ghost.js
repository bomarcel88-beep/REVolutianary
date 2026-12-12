"use strict";

(() => {

    const STORAGE_KEY = "revolution_location_privacy_v1";

    const CONFIG = Object.freeze({
        development: true,
        version: "1.0.0"
    });

    let ghostMode = true;
    let initialized = false;

    const $ = id => document.getElementById(id);

    function loadPreference() {

        try {

            const saved = localStorage.getItem(STORAGE_KEY);

            ghostMode = saved !== "sharing";

        } catch {

            ghostMode = true;
        }
    }

    function savePreference() {

        try {

            localStorage.setItem(
                STORAGE_KEY,
                ghostMode ? "ghost" : "sharing"
            );

            return true;

        } catch {

            return false;
        }
    }

    function refreshIcons() {

        window.lucide?.createIcons();
    }

    /* =====================================
       PRIVACY API
       ===================================== */

    function isEnabled() {

        return ghostMode;
    }

    function canShareLocation() {

        return !ghostMode;
    }

    function getShareablePosition() {

        if (ghostMode) return null;

        const position =
            window.RevFestivalMap?.getUserPosition();

        if (!Array.isArray(position)) return null;

        const [lng, lat] = position;

        if (
            !Number.isFinite(lng) ||
            !Number.isFinite(lat)
        ) {
            return null;
        }

        if (
            !window.FestivalMapData?.isInsideFestival(
                lng,
                lat
            )
        ) {
            return null;
        }

        return {
            lng,
            lat
        };
    }

    function emitPrivacyChange() {

        window.dispatchEvent(

            new CustomEvent(
                "festival:privacy-changed",
                {
                    detail: {
                        ghostMode,
                        locationSharing: !ghostMode,
                        development: CONFIG.development
                    }
                }
            )

        );
    }

    function setGhostMode(value) {

        ghostMode = Boolean(value);

        const saved = savePreference();

        updateInterface();

        emitPrivacyChange();

        if (!saved) {

            const notice = $("rev-ghost-notice");

            if (notice) {

                notice.textContent =
                    "Preference could not be saved.";
            }
        }

        console.log(
            "[GHOST MODE]",
            ghostMode ? "Enabled" : "Disabled"
        );

        return ghostMode;
    }

    /* =====================================
       INTERFACE
       ===================================== */

    function createInterface() {

        if ($("rev-ghost-toggle")) return true;

        const anchor =
            document.querySelector(".rev-heatmap-controls") ||
            document.querySelector(".rev-friends-controls") ||
            document.querySelector(".map-toolbar");

        if (!anchor) return false;

        const section = document.createElement("section");

        section.className = "rev-ghost-controls";

        section.innerHTML = `

            <div class="rev-ghost-card"
                 id="rev-ghost-card">

                <div class="rev-ghost-main">

                    <div class="rev-ghost-icon"
                         id="rev-ghost-icon">

                        <i data-lucide="ghost"></i>

                    </div>

                    <div class="rev-ghost-heading">

                        <span class="rev-ghost-kicker">
                            LOCATION PRIVACY
                        </span>

                        <h3>Ghost Mode</h3>

                        <p id="rev-ghost-subtitle">
                            Control who sees your location
                        </p>

                    </div>

                    <button
                        type="button"
                        id="rev-ghost-toggle"
                        class="rev-ghost-toggle"
                        role="switch"
                        aria-checked="true"
                        aria-label="Ghost Mode">

                        <span></span>

                    </button>

                </div>

                <div class="rev-ghost-divider"></div>

                <div class="rev-ghost-status">

                    <span class="rev-ghost-status-dot"></span>

                    <strong id="rev-ghost-status">
                        Ghost Mode enabled
                    </strong>

                </div>

                <p class="rev-ghost-description"
                   id="rev-ghost-description">
                </p>

                <div class="rev-ghost-footer">

                    <span>

                        <i data-lucide="shield-check"></i>

                        Privacy controls

                    </span>

                    <button
                        type="button"
                        id="rev-ghost-info"
                        class="rev-ghost-info">

                        How it works

                        <i data-lucide="info"></i>

                    </button>

                </div>

                <p class="rev-ghost-notice"
                   id="rev-ghost-notice">

                    Development mode — local preference only.

                </p>

            </div>

        `;

        anchor.insertAdjacentElement(
            "afterend",
            section
        );

        const dialog = document.createElement("dialog");

        dialog.id = "rev-ghost-dialog";

        dialog.className = "rev-ghost-dialog";

        dialog.setAttribute(
            "aria-labelledby",
            "rev-ghost-dialog-title"
        );

        dialog.innerHTML = `

            <button
                type="button"
                id="rev-ghost-close"
                class="rev-ghost-close"
                aria-label="Close">

                <i data-lucide="x"></i>

            </button>

            <div class="rev-ghost-dialog-icon">

                <i data-lucide="ghost"></i>

            </div>

            <span class="rev-ghost-kicker">
                YOUR PRIVACY
            </span>

            <h2 id="rev-ghost-dialog-title">
                Your location. Your choice.
            </h2>

            <p class="rev-ghost-dialog-intro">

                Ghost Mode controls your location
                sharing preference.

            </p>

            <div class="rev-ghost-feature">

                <i data-lucide="eye-off"></i>

                <div>

                    <strong>Hide your location</strong>

                    <p>
                        When connected to the backend,
                        Ghost Mode will hide your current
                        and last shared location.
                    </p>

                </div>

            </div>

            <div class="rev-ghost-feature">

                <i data-lucide="navigation"></i>

                <div>

                    <strong>Keep using GPS</strong>

                    <p>
                        You can still see your own
                        position on the festival map.
                    </p>

                </div>

            </div>

            <div class="rev-ghost-feature">

                <i data-lucide="users"></i>

                <div>

                    <strong>Stay connected</strong>

                    <p>
                        You can still see friends who
                        have allowed location sharing.
                    </p>

                </div>

            </div>

            <div class="rev-ghost-feature">

                <i data-lucide="shield-check"></i>

                <div>

                    <strong>You are in control</strong>

                    <p>
                        Location sharing is optional
                        and can be disabled at any time.
                    </p>

                </div>

            </div>

            <p class="rev-ghost-notice">

                This is a frontend privacy preference.
                Real location privacy requires server-side
                enforcement.

            </p>

            <button
                type="button"
                id="rev-ghost-understood"
                class="rev-ghost-primary">

                Got it

                <i data-lucide="check"></i>

            </button>

        `;

        document.body.appendChild(dialog);

        refreshIcons();

        return true;
    }

    function updateInterface() {

        const card = $("rev-ghost-card");
        const toggle = $("rev-ghost-toggle");

        if (!card || !toggle) return;

        card.classList.toggle(
            "ghost-active",
            ghostMode
        );

        card.classList.toggle(
            "sharing-active",
            !ghostMode
        );

        toggle.setAttribute(
            "aria-checked",
            String(ghostMode)
        );

        $("rev-ghost-icon").innerHTML = `

            <i data-lucide="${ghostMode
                ? "ghost"
                : "map-pin"}"></i>

        `;

        $("rev-ghost-status").textContent =
            ghostMode
                ? "Ghost Mode enabled"
                : "Location sharing allowed";

        $("rev-ghost-description").textContent =
            ghostMode
                ? "Your location is excluded from the sharing API. You can still use GPS and see your friends."
                : "You have allowed location sharing with authorized friends. A valid GPS position and backend connection are required.";

        refreshIcons();
    }

    /* =====================================
       EVENTS
       ===================================== */

    function bindEvents() {

        $("rev-ghost-toggle").addEventListener(
            "click",
            () => setGhostMode(!ghostMode)
        );

        $("rev-ghost-info").addEventListener(
            "click",
            () => {

                const dialog = $("rev-ghost-dialog");

                if (!dialog.open) {
                    dialog.showModal();
                }
            }
        );

        $("rev-ghost-close").addEventListener(
            "click",
            () => $("rev-ghost-dialog").close()
        );

        $("rev-ghost-understood").addEventListener(
            "click",
            () => $("rev-ghost-dialog").close()
        );

        window.addEventListener(
            "storage",
            event => {

                if (
                    event.key === STORAGE_KEY ||
                    event.key === null
                ) {

                    loadPreference();

                    updateInterface();

                    emitPrivacyChange();
                }
            }
        );
    }

    /* =====================================
       INITIALIZATION
       ===================================== */

    function initialize() {

        if (initialized) return;

        loadPreference();

        if (!createInterface()) {

            console.error(
                "[GHOST MODE] Map toolbar not found."
            );

            return;
        }

        bindEvents();

        updateInterface();

        initialized = true;

        emitPrivacyChange();

        console.log(
            "[GHOST MODE] Successfully initialized."
        );
    }

    /* =====================================
       PUBLIC API — BACKEND INTEGRATION
       ===================================== */

    window.RevGhost = Object.freeze({

        CONFIG,

        isEnabled,

        canShareLocation,

        getShareablePosition,

        setGhostMode,

        getPrivacyState() {

            return {

                ghostMode,

                locationSharing: !ghostMode,

                development: CONFIG.development

            };
        },

        isReady() {

            return initialized;
        }

    });

    if (document.readyState === "loading") {

        document.addEventListener(
            "DOMContentLoaded",
            initialize,
            { once: true }
        );

    } else {

        initialize();
    }

})();