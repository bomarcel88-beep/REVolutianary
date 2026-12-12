
"use strict";

(() => {

    const Data = window.FestivalMapData;

    let map = null;

    let mapReady = false;

    let locations = [];

    let markers = new Map();

    let selectedCategory = "all";

    let searchQuery = "";

    let selectedLocationId = null;

    let userMarker = null;

    let userCoordinates = null;

    let watchId = null;

    let perspectiveEnabled = false;

    let correctingCenter = false;

    let loadTimeout = null;

    const $ = id => document.getElementById(id);

    /* ======================================
       UTILITIES
       ====================================== */

    function refreshIcons() {

        if (window.lucide) {

            window.lucide.createIcons();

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

    function setStatus(message) {

        $("map-status-text").textContent = message;

    }

    function showLoadingError(message) {

        const loading = $("map-loading");

        loading.hidden = false;

        loading.replaceChildren();

        const text = document.createElement("p");

        text.textContent = message;

        loading.appendChild(text);

        setStatus(message);

    }

    function getFilteredLocations() {

        return locations.filter(location => {

            const categoryMatches =

                selectedCategory === "all" ||

                location.category === selectedCategory;

            const searchableText = [

                location.name,

                location.description,

                Data.getCategory(location.category).label

            ].join(" ").toLowerCase();

            const searchMatches =

                searchableText.includes(searchQuery);

            return categoryMatches && searchMatches;

        });

    }

    /* ======================================
       MAP INITIALIZATION
       ====================================== */

    function initializeMap() {

        if (!Data) {

            showLoadingError(
                "Festival map data could not be loaded."
            );

            return;

        }

        if (!window.maplibregl) {

            showLoadingError(
                "Map library unavailable. Check your internet connection."
            );

            return;

        }

        const config = Data.CONFIG;

        try {

            map = new maplibregl.Map({

                container: "festival-map",

                style: config.style,

                center: config.center,

                zoom: config.zoom,

                minZoom: config.minZoom,

                maxZoom: config.maxZoom,

                maxBounds: config.bounds,

                pitch: 0,

                maxPitch: 55,

                bearing: 0,

                dragRotate: true,

                touchZoomRotate: true,

                renderWorldCopies: false,

                attributionControl: true

            });

        } catch (error) {

            console.error("[MAP]", error);

            showLoadingError(
                "Unable to initialize the map."
            );

            return;

        }

        loadTimeout = setTimeout(() => {

            if (!mapReady) {

                showLoadingError(
                    "Map loading timed out. Check your connection and reload."
                );

            }

        }, 25000);

        map.on("load", () => {

            clearTimeout(loadTimeout);

            mapReady = true;

            addFestivalBoundary();

            refreshLocations();

            bindMapEvents();

            $("map-loading").hidden = true;

            setStatus("Festival map ready");

            refreshIcons();

            console.log("[MAP] Loaded successfully.");

            console.log(
                "[MAP] Locations:",
                locations.length
            );

        });

        map.on("error", event => {

            console.warn(
                "[MAP] Map resource error:",
                event.error
            );

        });

    }

    /* ======================================
       FESTIVAL BOUNDARY
       ====================================== */

    function addFestivalBoundary() {

        map.addSource("festival-boundary", {

            type: "geojson",

            data: Data.getBoundaryGeoJSON()

        });

        map.addLayer({

            id: "festival-area-fill",

            type: "fill",

            source: "festival-boundary",

            paint: {

                "fill-color": "#a855f7",

                "fill-opacity": .09

            }

        });

        map.addLayer({

            id: "festival-area-glow",

            type: "line",

            source: "festival-boundary",

            paint: {

                "line-color": "#a855f7",

                "line-width": 9,

                "line-opacity": .2,

                "line-blur": 6

            }

        });

        map.addLayer({

            id: "festival-area-outline",

            type: "line",

            source: "festival-boundary",

            paint: {

                "line-color": "#c084fc",

                "line-width": 2,

                "line-opacity": .9,

                "line-dasharray": [3, 2]

            }

        });

        /*
         * Darken the area outside the festival.
         */

        const outerRing = [

            [23.55, 46.75],

            [23.59, 46.75],

            [23.59, 46.79],

            [23.55, 46.79],

            [23.55, 46.75]

        ];

        const innerRing = [

            ...Data.CONFIG.boundary

        ].reverse();

        map.addSource("festival-outside", {

            type: "geojson",

            data: {

                type: "Feature",

                properties: {},

                geometry: {

                    type: "Polygon",

                    coordinates: [

                        outerRing,

                        innerRing

                    ]

                }

            }

        });

        map.addLayer({

            id: "festival-outside-mask",

            type: "fill",

            source: "festival-outside",

            paint: {

                "fill-color": "#15101f",

                "fill-opacity": .62

            }

        });

        map.moveLayer("festival-area-glow");

        map.moveLayer("festival-area-outline");

    }

    function bindMapEvents() {

        map.on("moveend", () => {

            if (correctingCenter) {

                correctingCenter = false;

                return;

            }

            const center = map.getCenter();

            if (

                !Data.isInsideFestival(

                    center.lng,

                    center.lat

                )

            ) {

                correctingCenter = true;

                map.easeTo({

                    center: Data.CONFIG.center,

                    duration: 300

                });

            }

        });

        map.on("click", () => {

            closeLocationDetails();

        });

    }

    /* ======================================
       LOCATION MARKERS
       ====================================== */

    function createMarker(location) {

        const category = Data.getCategory(
            location.category
        );

        const element = document.createElement("button");

        element.type = "button";

        element.className = "festival-marker";

        element.dataset.locationId = location.id;

        element.setAttribute(
            "aria-label",
            location.name
        );

        element.style.setProperty(

            "--marker-color",

            category.color

        );

        element.style.setProperty(

            "--marker-glow",

            category.color + "55"

        );

        element.innerHTML = `

            <i data-lucide="${category.icon}"></i>

            <span class="marker-label">

                ${escapeHTML(location.name)}

            </span>

        `;

        element.addEventListener("click", event => {

            event.stopPropagation();

            selectLocation(location.id);

        });

        return new maplibregl.Marker({

            element,

            anchor: "center"

        })

            .setLngLat([

                location.lng,

                location.lat

            ])

            .addTo(map);

    }

    function renderMarkers() {

        if (!mapReady) {
            return;
        }

        markers.forEach(marker => {

            marker.remove();

        });

        markers.clear();

        const filtered = getFilteredLocations();

        filtered.forEach(location => {

            const marker = createMarker(location);

            markers.set(location.id, marker);

        });

        updateSelectedMarker();

        refreshIcons();

    }

    function updateSelectedMarker() {

        markers.forEach((marker, id) => {

            marker.getElement().classList.toggle(

                "selected",

                id === selectedLocationId

            );

        });

    }

    /* ======================================
       LOCATION LIST
       ====================================== */

    function renderLocationList() {

        const list = $("location-list");

        const filtered = getFilteredLocations();

        $("location-count").textContent =

            `${filtered.length} locations`;

        if (!filtered.length) {

            list.innerHTML = `

                <div class="map-empty">

                    No locations found.

                </div>

            `;

            return;

        }

        list.innerHTML = filtered.map(location => {

            const category = Data.getCategory(
                location.category
            );

            return `

                <button

                    class="location-item ${
                        selectedLocationId === location.id
                            ? "active"
                            : ""
                    }"

                    data-location-id="${escapeHTML(location.id)}"

                    style="

                        --location-color:${category.color};

                        --location-background:${category.color}20;

                    "

                >

                    <span class="location-icon">

                        <i data-lucide="${category.icon}"></i>

                    </span>

                    <span class="location-item-text">

                        <strong>

                            ${escapeHTML(location.name)}

                        </strong>

                        <small>

                            ${escapeHTML(category.label)}

                        </small>

                    </span>

                    <i

                        data-lucide="chevron-right"

                        class="location-arrow"

                    ></i>

                </button>

            `;

        }).join("");

        refreshIcons();

    }

    function refreshLocations() {

        if (!Data) {
            return;
        }

        locations = Data.getLocations();

        if (

            selectedLocationId &&

            !locations.some(
                item => item.id === selectedLocationId
            )

        ) {

            closeLocationDetails();

        }

        renderMarkers();

        renderLocationList();

    }

    /* ======================================
       LOCATION DETAILS
       ====================================== */

    function selectLocation(locationId) {

        const location = locations.find(

            item => item.id === locationId

        );

        if (!location) {
            return;
        }

        selectedLocationId = locationId;

        updateSelectedMarker();

        renderLocationList();

        openLocationDetails(location);

        if (mapReady) {

            map.easeTo({

                center: [

                    location.lng,

                    location.lat

                ],

                zoom: Math.max(

                    map.getZoom(),

                    17.5

                ),

                duration: 600

            });

        }

        setStatus(location.name);

    }

    function openLocationDetails(location) {

        const category = Data.getCategory(
            location.category
        );

        const content = $("location-details-content");
        content.dataset.locationId = location.id;

        let extraContent = "";

        if (location.category === "stage") {

            extraContent = `

                <a

                    href="../lineup/lineup.html"

                    class="details-button"

                >

                    <i data-lucide="headphones"></i>

                    View lineup

                </a>

            `;

        }

        content.innerHTML = `

            <div

                class="details-category-icon"

                style="

                    --location-color:${category.color};

                    --location-background:${category.color}20;

                "

            >

                <i data-lucide="${category.icon}"></i>

            </div>

            <span class="map-kicker">

                ${escapeHTML(category.label.toUpperCase())}

            </span>

            <h2>

                ${escapeHTML(location.name)}

            </h2>

            <span class="details-tag">

                Festival location

            </span>

            <p>

                ${escapeHTML(

                    location.description ||

                    "Explore this location inside the festival."

                )}

            </p>

            ${extraContent}

            <button

                class="details-button"

                id="center-location"

            >

                <i data-lucide="locate-fixed"></i>

                Show on map

            </button>

        `;

        $("location-details").hidden = false;

        $("center-location").addEventListener(

            "click",

            () => {

                if (!mapReady) {
                    return;
                }

                map.easeTo({

                    center: [

                        location.lng,

                        location.lat

                    ],

                    zoom: Math.max(

                        map.getZoom(),

                        18

                    ),

                    duration: 500

                });

                if (window.innerWidth <= 1000) {

                    document.querySelector(".map-frame")

                        .scrollIntoView({

                            behavior: "smooth",

                            block: "center"

                        });

                }

            }

        );

        refreshIcons();

    }

    function closeLocationDetails() {

        selectedLocationId = null;

        $("location-details").hidden = true;

        updateSelectedMarker();

        renderLocationList();

    }

    /* ======================================
       GPS LOCATION
       ====================================== */

    function updateUserPosition(position) {

        const lng = position.coords.longitude;

        const lat = position.coords.latitude;

        if (!Data.isInsideFestival(lng, lat)) {

            userCoordinates = null;

            if (userMarker) {

                userMarker.remove();

                userMarker = null;

            }

            setStatus(

                "You are outside the festival area."

            );

            return;

        }

        const firstPosition = !userCoordinates;

        userCoordinates = [lng, lat];

        if (!userMarker) {

            const element = document.createElement("div");

            element.className = "user-position";

            element.setAttribute(

                "aria-label",

                "Your current location"

            );

            element.innerHTML = "<span>You</span>";

            userMarker = new maplibregl.Marker({

                element,

                anchor: "center"

            })

                .setLngLat(userCoordinates)

                .addTo(map);

        } else {

            userMarker.setLngLat(userCoordinates);

        }

        setStatus(

            `Your location · ±${Math.round(
                position.coords.accuracy
            )} m`

        );

        if (firstPosition) {

            map.easeTo({

                center: userCoordinates,

                zoom: 18,

                duration: 700

            });

        }

    }

    function handleLocationError(error) {

        const messages = {

            1: "Location permission denied.",

            2: "Your location is unavailable.",

            3: "GPS request timed out."

        };

        setStatus(

            messages[error.code] ||

            "Unable to access your location."

        );

        stopLocationTracking();

    }

    function stopLocationTracking() {

        if (watchId !== null) {

            navigator.geolocation.clearWatch(watchId);

            watchId = null;

        }

        if (userMarker) {

            userMarker.remove();

            userMarker = null;

        }

        userCoordinates = null;

        $("locate-me").classList.remove("active");

        $("locate-me").setAttribute(

            "aria-pressed",

            "false"

        );

    }

    function locateUser() {

        if (!mapReady) {
            return;
        }

        if (watchId !== null) {

            stopLocationTracking();

            setStatus("GPS tracking stopped.");

            return;

        }

        if (!navigator.geolocation) {

            setStatus(

                "Geolocation is not supported."

            );

            return;

        }

        if (!window.isSecureContext) {

            setStatus(

                "GPS requires HTTPS or localhost."

            );

            return;

        }

        setStatus("Requesting your location...");

        $("locate-me").classList.add("active");

        $("locate-me").setAttribute(

            "aria-pressed",

            "true"

        );

        watchId = navigator.geolocation.watchPosition(

            updateUserPosition,

            handleLocationError,

            {

                enableHighAccuracy: true,

                timeout: 15000,

                maximumAge: 5000

            }

        );

    }

    /* ======================================
       MAP CONTROLS
       ====================================== */

    function resetMap() {

        if (!mapReady) {
            return;
        }

        perspectiveEnabled = false;

        $("toggle-3d").classList.remove("active");

        $("toggle-3d").setAttribute(

            "aria-pressed",

            "false"

        );

        map.easeTo({

            center: Data.CONFIG.center,

            zoom: Data.CONFIG.zoom,

            bearing: 0,

            pitch: 0,

            duration: 600

        });

        setStatus("Festival overview");

    }

    function togglePerspective() {

        if (!mapReady) {
            return;
        }

        perspectiveEnabled = !perspectiveEnabled;

        $("toggle-3d").classList.toggle(

            "active",

            perspectiveEnabled

        );

        $("toggle-3d").setAttribute(

            "aria-pressed",

            String(perspectiveEnabled)

        );

        map.easeTo({

            pitch: perspectiveEnabled ? 50 : 0,

            bearing: perspectiveEnabled ? -15 : 0,

            duration: 600

        });

    }

    /* ======================================
       UI EVENTS
       ====================================== */

    function bindInterface() {

        $("map-filters").addEventListener(

            "click",

            event => {

                const button = event.target.closest(

                    "[data-category]"

                );

                if (!button) {
                    return;
                }

                selectedCategory = button.dataset.category;

                document.querySelectorAll(".map-filter")

                    .forEach(item => {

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

                closeLocationDetails();

                renderMarkers();

                renderLocationList();

            }

        );

        $("location-search").addEventListener(

            "input",

            event => {

                searchQuery = event.target.value

                    .trim()

                    .toLowerCase();

                closeLocationDetails();

                renderMarkers();

                renderLocationList();

            }

        );

        $("location-list").addEventListener(

            "click",

            event => {

                const button = event.target.closest(

                    "[data-location-id]"

                );

                if (button) {

                    selectLocation(

                        button.dataset.locationId

                    );

                }

            }

        );

        $("close-details").addEventListener(

            "click",

            closeLocationDetails

        );

        $("zoom-in").addEventListener("click", () => {

            if (mapReady) {
                map.zoomIn();
            }

        });

        $("zoom-out").addEventListener("click", () => {

            if (mapReady) {
                map.zoomOut();
            }

        });

        $("reset-map").addEventListener(

            "click",

            resetMap

        );

        $("toggle-3d").addEventListener(

            "click",

            togglePerspective

        );

        $("locate-me").addEventListener(

            "click",

            locateUser

        );

        window.addEventListener("festival:sync", reload);
        window.addEventListener("festival:live", ({detail}) => {
            if (detail.type.startsWith("lineup.")) reload();
        });
        document.addEventListener("visibilitychange", () => {
            if (!document.hidden) reload();
        });
        window.addEventListener("pagehide", () => {

            stopLocationTracking();

        });

        window.addEventListener("resize", () => {

            if (mapReady) {
                map.resize();
            }

        });

    }

    /* ======================================
       PUBLIC API
       ====================================== */

    window.RevFestivalMap = Object.freeze({

        getMap() {

            return map;

        },

        getLocations() {

            return locations.map(

                location => ({ ...location })

            );

        },

        getUserPosition() {

            return userCoordinates

                ? [...userCoordinates]

                : null;

        },

        selectLocation,

        refreshLocations,

        setStatus,

        isReady() {

            return mapReady;

        }

    });

    /* ======================================
       INITIALIZE
       ====================================== */

    function initialize() {

        refreshIcons();

        if (!Data) {

            showLoadingError(

                "map-data.js could not be loaded."

            );

            return;

        }

        bindInterface();

        initializeMap();
        $("location-list").textContent = "Loading locations…";
        reload();
        if (location.hash === "#restaurant") document.querySelector('[data-category="restaurant"]')?.click();
    }

    let reloadTimer;
    async function reload() {
        clearTimeout(reloadTimer);
        try {
            if (!await Data.refresh()) return;
            refreshLocations();
            const selected = locations.find(row => row.id === selectedLocationId);
            if (selected) openLocationDetails(selected);
            window.dispatchEvent(new Event("festival:locations-changed"));
        } catch (error) {
            $("location-list").textContent = error.message;
            festivalError(error);
        }
        reloadTimer = setTimeout(() => { if (!document.hidden) reload(); }, 60000);
    }

    window.festivalReady.then(user => { if (user) initialize(); });
})();
