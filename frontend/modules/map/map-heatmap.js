
"use strict";

(() => {

    const Data = window.FestivalMapData;
    const Demo = window.RevHeatmapDemo;

    const CONFIG = Object.freeze({

        demoMode: true,

        sourceId: "rev-crowd-source",

        layerId: "rev-crowd-heatmap",

        refreshInterval: 4000,

        defaultOpacity: 0.78,

        storageKey: "revolution_heatmap_visible_v1"

    });

    let map = null;

    let initialized = false;

    let visible = false;

    let opacity = CONFIG.defaultOpacity;

    let refreshTimer = null;

    let readyTimer = null;

    let animationFrame = null;

    let currentData = {
        type: "FeatureCollection",
        features: []
    };

    const $ = id => document.getElementById(id);

    function icons() {
        window.lucide?.createIcons();
    }

    /* =====================================
       PREFERENCES
       ===================================== */

    function loadPreference() {

        try {

            visible =
                localStorage.getItem(
                    CONFIG.storageKey
                ) === "true";

        } catch {

            visible = false;
        }
    }

    function savePreference() {

        try {

            localStorage.setItem(
                CONFIG.storageKey,
                String(visible)
            );

        } catch {}
    }

    /* =====================================
       MAPLIBRE HEATMAP
       ===================================== */

    function createLayer() {

        if (!map) return false;

        if (!map.getSource(CONFIG.sourceId)) {

            map.addSource(CONFIG.sourceId, {

                type: "geojson",

                data: currentData

            });
        }

        if (map.getLayer(CONFIG.layerId)) {
            return true;
        }

        const layer = {

            id: CONFIG.layerId,

            type: "heatmap",

            source: CONFIG.sourceId,

            layout: {
                visibility: visible
                    ? "visible"
                    : "none"
            },

            paint: {

                "heatmap-weight": [
                    "interpolate",
                    ["linear"],
                    ["get", "weight"],
                    0, 0,
                    1, 1
                ],

                "heatmap-intensity": [
                    "interpolate",
                    ["linear"],
                    ["zoom"],
                    17, 0.65,
                    18.5, 0.9,
                    20, 1.2,
                    22, 1.5
                ],

                "heatmap-radius": [
                    "interpolate",
                    ["linear"],
                    ["zoom"],
                    17, 18,
                    18, 30,
                    19, 48,
                    20, 70,
                    22, 125
                ],

                "heatmap-color": [

                    "interpolate",

                    ["linear"],

                    ["heatmap-density"],

                    0, "rgba(34,197,94,0)",

                    0.10, "rgba(34,197,94,0.30)",

                    0.25, "rgba(34,197,94,0.85)",

                    0.45, "#a3e635",

                    0.60, "#facc15",

                    0.75, "#f97316",

                    0.90, "#ef4444",

                    1, "#ff1744"

                ],

                "heatmap-opacity": visible
                    ? opacity
                    : 0

            }
        };

        // Keep the festival outline above the heatmap.
        if (map.getLayer("festival-area-outline")) {

            map.addLayer(
                layer,
                "festival-area-outline"
            );

        } else {

            map.addLayer(layer);
        }

        return true;
    }

    function updateSource(data) {

        currentData = data;

        const source = map?.getSource(
            CONFIG.sourceId
        );

        if (source) {
            source.setData(currentData);
        }
    }

    /* =====================================
       SMOOTH VISIBILITY
       ===================================== */

    function animateOpacity(target, onComplete) {

        if (!map?.getLayer(CONFIG.layerId)) {
            return;
        }

        if (animationFrame !== null) {

            cancelAnimationFrame(animationFrame);

            animationFrame = null;
        }

        const reducedMotion = window.matchMedia(
            "(prefers-reduced-motion: reduce)"
        ).matches;

        const startValue = Number(
            map.getPaintProperty(
                CONFIG.layerId,
                "heatmap-opacity"
            )
        ) || 0;

        if (reducedMotion) {

            map.setPaintProperty(
                CONFIG.layerId,
                "heatmap-opacity",
                target
            );

            onComplete?.();

            return;
        }

        const startTime = performance.now();

        const duration = 450;

        function animate(now) {

            if (!map?.getLayer(CONFIG.layerId)) {

                animationFrame = null;

                return;
            }

            const progress = Math.min(
                1,
                (now - startTime) / duration
            );

            const eased =
                progress * progress *
                (3 - 2 * progress);

            const value =
                startValue +
                (target - startValue) * eased;

            map.setPaintProperty(

                CONFIG.layerId,

                "heatmap-opacity",

                value

            );

            if (progress < 1) {

                animationFrame =
                    requestAnimationFrame(animate);

            } else {

                animationFrame = null;

                onComplete?.();
            }
        }

        animationFrame =
            requestAnimationFrame(animate);
    }

    function setVisibility(value) {

        visible = Boolean(value);

        savePreference();

        updateInterface();

        if (!map?.getLayer(CONFIG.layerId)) {
            return;
        }

        if (visible) {

            map.setLayoutProperty(

                CONFIG.layerId,

                "visibility",

                "visible"

            );

            animateOpacity(opacity);

            refresh();

        } else {

            animateOpacity(0, () => {

                if (!visible &&
                    map?.getLayer(CONFIG.layerId)) {

                    map.setLayoutProperty(

                        CONFIG.layerId,

                        "visibility",

                        "none"

                    );
                }
            });
        }
    }

    function setOpacity(value) {

        const number = Number(value);

        if (!Number.isFinite(number)) return;

        opacity = Math.max(
            0.20,
            Math.min(1, number)
        );

        if (visible) {

            animateOpacity(opacity);
        }

        updateInterface();
    }

    /* =====================================
       USER INTERFACE
       ===================================== */

    function createInterface() {

        if ($("rev-heatmap-toggle")) {
            return true;
        }

        const toolbar =
            document.querySelector(".map-toolbar");

        if (!toolbar) {

            console.error(
                "[HEATMAP] Map toolbar not found."
            );

            return false;
        }

        const controls = document.createElement("section");

        controls.className = "rev-heatmap-controls";

        controls.innerHTML = `

            <div class="rev-heatmap-top">

                <button
                    type="button"
                    id="rev-heatmap-toggle"
                    class="rev-heatmap-toggle"
                    aria-pressed="false">

                    <span class="rev-heatmap-icon">
                        <i data-lucide="flame"></i>
                    </span>

                    <span class="rev-heatmap-button-text">

                        <strong>Crowd Density</strong>

                        <small id="rev-heatmap-state">
                            Heatmap disabled
                        </small>

                    </span>

                    <span class="rev-heatmap-switch">
                        <span></span>
                    </span>

                </button>

                <div class="rev-heatmap-demo">

                    <span></span>

                    ${CONFIG.demoMode
                        ? "SIMULATED DATA"
                        : "CROWD DATA"}

                </div>

            </div>

            <div
                class="rev-heatmap-panel"
                id="rev-heatmap-panel"
                hidden>

                <div class="rev-heatmap-panel-header">

                    <div>

                        <span class="rev-heatmap-kicker">
                            FESTIVAL INTELLIGENCE
                        </span>

                        <h3>Crowd activity</h3>

                    </div>

                    <span class="rev-heatmap-live">

                        <span></span>

                        ${CONFIG.demoMode
                            ? "SIMULATION"
                            : "LIVE"}

                    </span>

                </div>

                <div class="rev-heatmap-legend">

                    <div class="rev-heatmap-gradient"></div>

                    <div class="rev-heatmap-labels">

                        <span>Low</span>

                        <span>Moderate</span>

                        <span>High</span>

                        <span>Very high</span>

                    </div>

                </div>

                <div class="rev-heatmap-bottom">

                    <div class="rev-heatmap-opacity">

                        <label for="rev-heatmap-opacity">

                            <i data-lucide="layers"></i>

                            Layer opacity

                        </label>

                        <div class="rev-heatmap-slider">

                            <input
                                type="range"
                                id="rev-heatmap-opacity"
                                min="20"
                                max="100"
                                value="78"
                                step="1">

                            <span id="rev-heatmap-opacity-value">
                                78%
                            </span>

                        </div>

                    </div>

                    <div class="rev-heatmap-updated">

                        <i data-lucide="refresh-cw"></i>

                        <span id="rev-heatmap-update">
                            Waiting for data
                        </span>

                    </div>

                </div>

                <p class="rev-heatmap-disclaimer">

                    ${CONFIG.demoMode
                        ? "Crowd density is simulated for development. It does not represent actual attendance."
                        : "Crowd density is estimated from aggregated data."}

                </p>

            </div>

        `;

        const friendsControls =
            document.querySelector(
                ".rev-friends-controls"
            );

        if (friendsControls) {

            friendsControls.insertAdjacentElement(
                "afterend",
                controls
            );

        } else {

            toolbar.insertAdjacentElement(
                "afterend",
                controls
            );
        }

        icons();

        return true;
    }

    function updateInterface() {

        const button = $("rev-heatmap-toggle");

        const panel = $("rev-heatmap-panel");

        if (!button || !panel) return;

        button.classList.toggle(
            "active",
            visible
        );

        button.setAttribute(
            "aria-pressed",
            String(visible)
        );

        panel.hidden = !visible;

        $("rev-heatmap-state").textContent =
            visible
                ? "Heatmap enabled"
                : "Heatmap disabled";

        $("rev-heatmap-opacity").value =
            Math.round(opacity * 100);

        $("rev-heatmap-opacity-value").textContent =
            `${Math.round(opacity * 100)}%`;
    }

    function updateTimestamp() {

        const element = $("rev-heatmap-update");

        if (!element) return;

        const time = new Intl.DateTimeFormat(
            "en-GB",
            {
                timeZone: "Europe/Bucharest",
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit"
            }
        ).format(new Date());

        element.textContent =
            `Updated ${time}`;
    }

    /* =====================================
       DATA UPDATES
       ===================================== */

    function refresh() {

        if (!initialized || !visible) return;

        if (CONFIG.demoMode && Demo) {

            updateSource(
                Demo.tick()
            );

            updateTimestamp();
        }
    }

    function setCrowdData(data) {

        if (CONFIG.demoMode) {

            console.warn(
                "[HEATMAP] Disable demoMode before using live data."
            );

            return false;
        }

        if (!Data) return false;

        if (
            !data ||
            data.type !== "FeatureCollection" ||
            !Array.isArray(data.features)
        ) {
            return false;
        }

        const features = [];

        data.features.forEach(feature => {

            if (
                feature?.geometry?.type !== "Point" ||
                !Array.isArray(
                    feature.geometry.coordinates
                )
            ) {
                return;
            }

            const [lng, lat] =
                feature.geometry.coordinates;

            const weight = Number(
                feature.properties?.weight
            );

            if (
                !Number.isFinite(lng) ||
                !Number.isFinite(lat) ||
                !Number.isFinite(weight) ||
                !Data.isInsideFestival(lng, lat)
            ) {
                return;
            }

            features.push({

                type: "Feature",

                geometry: {
                    type: "Point",
                    coordinates: [lng, lat]
                },

                properties: {
                    weight: Math.max(
                        0,
                        Math.min(1, weight)
                    )
                }

            });
        });

        updateSource({

            type: "FeatureCollection",

            features

        });

        updateTimestamp();

        return true;
    }

    function rebuildDemo() {

        if (!CONFIG.demoMode || !Demo) return;

        Demo.initialize();

        updateSource(
            Demo.getData()
        );

        updateTimestamp();
    }

    /* =====================================
       EVENTS
       ===================================== */

    function bindEvents() {

        $("rev-heatmap-toggle").addEventListener(
            "click",
            () => setVisibility(!visible)
        );

        $("rev-heatmap-opacity").addEventListener(
            "input",
            event => {

                setOpacity(
                    Number(event.target.value) / 100
                );
            }
        );

        window.addEventListener(
            "festival:locations-changed",
            rebuildDemo
        );


        document.addEventListener(
            "visibilitychange",
            () => {

                if (
                    document.visibilityState === "visible"
                ) {
                    refresh();
                }
            }
        );

        map.on("style.load", () => {

            createLayer();

            updateInterface();
        });
    }

    /* =====================================
       INITIALIZATION
       ===================================== */

    function startTimer() {

        clearInterval(refreshTimer);

        refreshTimer = setInterval(() => {

            if (
                document.visibilityState === "visible"
            ) {
                refresh();
            }

        }, CONFIG.refreshInterval);
    }

    function initialize() {

        if (initialized) return true;

        if (!Data || (CONFIG.demoMode && !Demo)) {

            console.error(
                "[HEATMAP] Required data module missing."
            );

            clearInterval(readyTimer);

            return false;
        }

        if (!window.RevFestivalMap?.isReady()) {
            return false;
        }

        map = window.RevFestivalMap.getMap();

        if (!map) return false;

        loadPreference();

        if (CONFIG.demoMode) {

            Demo.initialize();

            currentData = Demo.getData();
        }

        if (!createInterface()) {

            clearInterval(readyTimer);

            return false;
        }

        createLayer();

        bindEvents();

        initialized = true;

        clearInterval(readyTimer);

        updateInterface();

        updateTimestamp();

        startTimer();

        console.log(
            "[HEATMAP V1] Successfully initialized."
        );

        console.log(
            "[HEATMAP V1] Density samples:",
            currentData.features.length
        );

        return true;
    }

    function start() {

        if (initialized) {

            startTimer();

            refresh();

            return;
        }

        clearInterval(readyTimer);

        let attempts = 0;

        readyTimer = setInterval(() => {

            attempts++;

            if (attempts > 100) {

                clearInterval(readyTimer);

                console.error(
                    "[HEATMAP] Map initialization timeout."
                );

                return;
            }

            initialize();

        }, 300);

        initialize();
    }

    function stop() {

        clearInterval(readyTimer);

        clearInterval(refreshTimer);

        if (animationFrame !== null) {

            cancelAnimationFrame(animationFrame);

            animationFrame = null;
        }
    }

    /* =====================================
       PUBLIC API
       ===================================== */

    window.RevHeatmap = Object.freeze({

        version: "1.0.0",

        CONFIG,

        setVisibility,

        setOpacity,

        setCrowdData,

        refresh,

        isReady() {
            return initialized;
        },

        isVisible() {
            return visible;
        },

        getPointCount() {
            return currentData.features.length;
        },

        getOpacity() {
            return opacity;
        }

    });

    console.log("[HEATMAP V1] Script loaded.");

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
