"use strict";

(() => {

    const VERSION = "1.0.0";

    let initialized = false;
    let readyTimer = null;
    let syncTimer = null;
    let resizeObserver = null;

    const $ = id => document.getElementById(id);

    function icons() {
        window.lucide?.createIcons();
    }

    /* =====================================
       CHECK EXISTING MODULES
       ===================================== */

    function modulesReady() {

        return Boolean(

            window.RevFestivalMap?.isReady() &&

            window.RevFriends?.isReady() &&

            window.RevHeatmap?.isReady() &&

            window.RevGhost?.isReady() &&

            $("rev-open-friends") &&

            $("rev-toggle-friends") &&

            $("rev-ghost-info") &&

            document.querySelector(".map-toolbar") &&

            document.querySelector(".map-frame")

        );
    }

    /* =====================================
       COMPACT TOOLBAR
       ===================================== */

    function createToolbar() {

        if ($("rev-compact-toolbar")) {
            return true;
        }

        const toolbar =
            document.querySelector(".map-toolbar");

        if (!toolbar) return false;

        const compact = document.createElement("section");

        compact.id = "rev-compact-toolbar";

        compact.className = "rev-compact-toolbar";

        compact.setAttribute(
            "aria-label",
            "Map controls"
        );

        compact.innerHTML = `

            <!-- FRIENDS -->

            <div class="rev-compact-group"
                 id="rev-compact-friends">

                <button type="button"
                        class="rev-compact-main"
                        id="rev-compact-open-friends"
                        aria-label="Open friends list">

                    <i data-lucide="users"></i>

                    <span class="rev-compact-text">

                        <strong>Friends · Demo</strong>

                        <small id="rev-compact-friends-status">
                            Loading
                        </small>

                    </span>

                    <span class="rev-compact-dot"></span>

                </button>

                <button type="button"
                        class="rev-compact-side"
                        id="rev-compact-toggle-friends"
                        aria-label="Toggle friend markers"
                        aria-pressed="true">

                    <i data-lucide="eye"></i>

                </button>

            </div>

            <!-- CROWD DENSITY -->

            <div class="rev-compact-group"
                 id="rev-compact-crowd">

                <button type="button"
                        class="rev-compact-main"
                        id="rev-compact-toggle-crowd"
                        aria-label="Toggle crowd density"
                        aria-pressed="false">

                    <i data-lucide="flame"></i>

                    <span class="rev-compact-text">

                        <strong>Crowd · Demo</strong>

                        <small id="rev-compact-crowd-status">
                            OFF
                        </small>

                    </span>

                    <span class="rev-compact-dot"></span>

                </button>

                <button type="button"
                        class="rev-compact-side"
                        id="rev-compact-crowd-settings"
                        aria-label="Crowd density settings">

                    <i data-lucide="sliders-horizontal"></i>

                </button>

            </div>

            <!-- GHOST MODE -->

            <div class="rev-compact-group"
                 id="rev-compact-ghost">

                <button type="button"
                        class="rev-compact-main"
                        id="rev-compact-toggle-ghost"
                        aria-label="Ghost Mode"
                        role="switch"
                        aria-checked="true">

                    <i data-lucide="ghost"></i>

                    <span class="rev-compact-text">

                        <strong>Ghost</strong>

                        <small id="rev-compact-ghost-status">
                            ON
                        </small>

                    </span>

                    <span class="rev-compact-dot"></span>

                </button>

                <button type="button"
                        class="rev-compact-side"
                        id="rev-compact-ghost-info"
                        aria-label="About Ghost Mode">

                    <i data-lucide="info"></i>

                </button>

            </div>

        `;

        toolbar.insertAdjacentElement(
            "afterend",
            compact
        );

        return true;
    }

    /* =====================================
       FLOATING LEGEND
       ===================================== */

    function createLegend() {

        if ($("rev-compact-legend")) {
            return true;
        }

        const frame =
            document.querySelector(".map-frame");

        if (!frame) return false;

        const legend = document.createElement("div");

        legend.id = "rev-compact-legend";

        legend.className = "rev-compact-legend";

        legend.hidden = true;

        legend.innerHTML = `

            <div class="rev-compact-legend-title">

                <span>Crowd density</span>

                <small id="rev-compact-legend-mode">
                    DEMO
                </small>

            </div>

            <div class="rev-compact-legend-gradient"></div>

            <div class="rev-compact-legend-labels">

                <span>Low</span>

                <span>High</span>

            </div>

        `;

        frame.appendChild(legend);

        return true;
    }

    /* =====================================
       CROWD SETTINGS
       ===================================== */

    function createSettingsDialog() {

        if ($("rev-compact-settings-dialog")) {
            return;
        }

        const dialog = document.createElement("dialog");

        dialog.id = "rev-compact-settings-dialog";

        dialog.className = "rev-compact-dialog";

        dialog.setAttribute(
            "aria-labelledby",
            "rev-compact-settings-title"
        );

        dialog.innerHTML = `

            <div class="rev-compact-dialog-header">

                <div>

                    <h2 id="rev-compact-settings-title">
                        Crowd Density
                    </h2>

                    <p>Customize your map layer</p>

                </div>

                <button type="button"
                        class="rev-compact-close"
                        id="rev-compact-settings-close"
                        aria-label="Close settings">

                    <i data-lucide="x"></i>

                </button>

            </div>

            <label class="rev-compact-setting-label"
                   for="rev-compact-opacity">

                <span>Layer opacity</span>

                <strong id="rev-compact-opacity-value">
                    78%
                </strong>

            </label>

            <input type="range"
                   class="rev-compact-range"
                   id="rev-compact-opacity"
                   min="20"
                   max="100"
                   step="1"
                   value="78">

            <div class="rev-compact-legend-gradient"></div>

            <div class="rev-compact-legend-labels">

                <span>Low density</span>

                <span>High density</span>

            </div>

            <p class="rev-compact-dialog-note"
               id="rev-compact-crowd-note">

                Crowd density uses simulated data
                during development.

            </p>

        `;

        document.body.appendChild(dialog);
    }

    /* =====================================
       STATE SYNCHRONIZATION
       ===================================== */

    function friendsVisible() {

        return $("rev-toggle-friends")
            ?.getAttribute("aria-pressed") === "true";
    }

    function setText(id, value) {

        const element = $(id);

        if (
            element &&
            element.textContent !== String(value)
        ) {
            element.textContent = String(value);
        }
    }

    function setIcon(button, name) {

        if (!button) return;

        if (button.dataset.currentIcon === name) {
            return;
        }

        button.dataset.currentIcon = name;

        button.innerHTML =
            `<i data-lucide="${name}"></i>`;

        icons();
    }

    function syncFriends() {

        const visible = friendsVisible();

        const activeCount = Number(
            $("rev-active-count")?.textContent || 0
        );

        $("rev-compact-friends").classList.toggle(
            "is-active",
            visible
        );

        setText(

            "rev-compact-friends-status",

            visible
                ? `${activeCount} active`
                : "Hidden"

        );

        const toggle =
            $("rev-compact-toggle-friends");

        toggle.setAttribute(
            "aria-pressed",
            String(visible)
        );

        toggle.setAttribute(
            "aria-label",
            visible
                ? "Hide friend markers"
                : "Show friend markers"
        );

        setIcon(
            toggle,
            visible ? "eye" : "eye-off"
        );
    }

    function syncCrowd() {

        const visible =
            window.RevHeatmap.isVisible();

        const demo =
            window.RevHeatmap.CONFIG.demoMode;

        $("rev-compact-crowd").classList.toggle(
            "is-active",
            visible
        );

        $("rev-compact-toggle-crowd").setAttribute(
            "aria-pressed",
            String(visible)
        );

        setText(
            "rev-compact-crowd-status",
            visible ? "ON" : "OFF"
        );

        $("rev-compact-legend").hidden = !visible;

        setText(
            "rev-compact-legend-mode",
            demo ? "DEMO" : "LIVE"
        );

        setText(

            "rev-compact-crowd-note",

            demo

                ? "Crowd density uses simulated data during development. It does not represent actual attendance."

                : "Crowd density is estimated from aggregated data."

        );

        const opacity = Math.round(
            window.RevHeatmap.getOpacity() * 100
        );

        const slider =
            $("rev-compact-opacity");

        if (
            slider &&
            document.activeElement !== slider
        ) {

            slider.value = opacity;
        }

        setText(
            "rev-compact-opacity-value",
            `${opacity}%`
        );
    }

    function syncGhost() {

        const enabled =
            window.RevGhost.isEnabled();

        $("rev-compact-ghost").classList.toggle(
            "is-active",
            enabled
        );

        $("rev-compact-toggle-ghost").setAttribute(
            "aria-checked",
            String(enabled)
        );

        setText(
            "rev-compact-ghost-status",
            enabled ? "ON" : "OFF"
        );

        $("rev-compact-toggle-ghost").title =
            enabled

                ? "Ghost Mode enabled"

                : "Location sharing allowed";
    }

    function sync() {

        if (!initialized) return;

        syncFriends();

        syncCrowd();

        syncGhost();
    }

    /* =====================================
       MAP RESIZE
       ===================================== */

    function resizeMap() {

        const map =
            window.RevFestivalMap?.getMap();

        if (!map) return;

        requestAnimationFrame(() => {

            map.resize();

        });
    }

    function observeMapSize() {

        if (
            typeof ResizeObserver !== "function" ||
            resizeObserver
        ) {
            return;
        }

        const frame =
            document.querySelector(".map-frame");

        if (!frame) return;

        resizeObserver = new ResizeObserver(() => {

            resizeMap();

        });

        resizeObserver.observe(frame);
    }

    /* =====================================
       EVENT HANDLERS
       ===================================== */

    function bindEvents() {

        // Open existing Friends dialog.

        $("rev-compact-open-friends").addEventListener(
            "click",
            () => {

                $("rev-open-friends").click();

                sync();
            }
        );

        // Toggle friend markers.

        $("rev-compact-toggle-friends").addEventListener(
            "click",
            () => {

                window.RevFriends.setVisibility(
                    !friendsVisible()
                );

                sync();
            }
        );

        // Toggle heatmap.

        $("rev-compact-toggle-crowd").addEventListener(
            "click",
            () => {

                window.RevHeatmap.setVisibility(
                    !window.RevHeatmap.isVisible()
                );

                sync();
            }
        );

        // Open heatmap settings.

        $("rev-compact-crowd-settings").addEventListener(
            "click",
            () => {

                sync();

                const dialog =
                    $("rev-compact-settings-dialog");

                if (!dialog.open) {

                    dialog.showModal();
                }
            }
        );

        $("rev-compact-settings-close").addEventListener(
            "click",
            () => {

                $("rev-compact-settings-dialog").close();
            }
        );

        // Heatmap opacity.

        $("rev-compact-opacity").addEventListener(
            "input",
            event => {

                const opacity =
                    Number(event.target.value);

                window.RevHeatmap.setOpacity(
                    opacity / 100
                );

                setText(
                    "rev-compact-opacity-value",
                    `${opacity}%`
                );
            }
        );

        // Ghost Mode.

        $("rev-compact-toggle-ghost").addEventListener(
            "click",
            () => {

                window.RevGhost.setGhostMode(
                    !window.RevGhost.isEnabled()
                );

                sync();
            }
        );

        // Open existing Ghost Mode information.

        $("rev-compact-ghost-info").addEventListener(
            "click",
            () => {

                $("rev-ghost-info").click();
            }
        );

        window.addEventListener(
            "festival:privacy-changed",
            sync
        );

        window.addEventListener(
            "storage",
            sync
        );

        window.addEventListener(
            "resize",
            resizeMap
        );
    }

    /* =====================================
       INITIALIZATION
       ===================================== */

    function initialize() {

        if (initialized) return true;

        if (!modulesReady()) return false;

        if (!createToolbar()) return false;

        if (!createLegend()) return false;

        createSettingsDialog();

        bindEvents();

        initialized = true;

        // Hide old controls only after the new
        // controls have been created successfully.

        document.body.classList.add(
            "rev-compact-ready"
        );

        clearInterval(readyTimer);

        icons();

        sync();

        resizeMap();

        observeMapSize();

        startSync();

        console.log(
            "[COMPACT MAP] Successfully initialized."
        );

        return true;
    }

    function startSync() {

        clearInterval(syncTimer);

        syncTimer = setInterval(() => {

            if (
                document.visibilityState === "visible"
            ) {

                sync();
            }

        }, 1000);
    }

    function start() {

        if (initialized) {

            startSync();

            sync();

            resizeMap();

            return;
        }

        clearInterval(readyTimer);

        let attempts = 0;

        readyTimer = setInterval(() => {

            attempts++;

            if (attempts > 100) {

                clearInterval(readyTimer);

                console.warn(
                    "[COMPACT MAP] Required modules not ready. Original controls remain available."
                );

                return;
            }

            initialize();

        }, 300);

        initialize();
    }

    function stop() {

        clearInterval(readyTimer);

        clearInterval(syncTimer);
    }

    /* =====================================
       PUBLIC API
       ===================================== */

    window.RevCompactMap = Object.freeze({

        version: VERSION,

        sync,

        resizeMap,

        isReady() {

            return initialized;
        }

    });

    window.addEventListener("pagehide", stop);

    window.addEventListener("pageshow", start);

    if (document.readyState === "loading") {

        document.addEventListener(
            "DOMContentLoaded",
            start,
            { once: true }
        );

    } else {

        start();
    }

})();
