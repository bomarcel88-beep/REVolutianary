
const FestivalMap = (() => {

    "use strict";

    // CONFIGURATION

    const STORAGE_KEY = "revolution_festival_locations_v1";

    const CENTER = [23.5720, 46.7685];

    const DEFAULT_ZOOM = 16.8;

    const MAP_STYLE =
        "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";

    // CATEGORY CONFIGURATION

    const CATEGORIES = {

        stage: {
            label: "Stage",
            color: "#a78bfa",
            icon: "mic-vocal"
        },

        restaurant: {
            label: "Restaurant",
            color: "#fb923c",
            icon: "utensils"
        },

        toilet: {
            label: "Restroom",
            color: "#60a5fa",
            icon: "bath"
        },

        entertainment: {
            label: "Entertainment",
            color: "#f472b6",
            icon: "gamepad-2"
        },

        bar: {
            label: "Bar",
            color: "#facc15",
            icon: "wine"
        },

        medical: {
            label: "Medical point",
            color: "#f87171",
            icon: "cross"
        },

        entrance: {
            label: "Entrance",
            color: "#34d399",
            icon: "door-open"
        }

    };

    // DEFAULT LOCATIONS

    const DEFAULT_LOCATIONS = [

        {
            id: "stage-1",
            name: "Main Stage",
            category: "stage",
            description: "The main festival stage.",
            lng: 23.5720,
            lat: 46.7692,
            status: "active"
        },

        {
            id: "stage-2",
            name: "Techno Stage",
            category: "stage",
            description: "Electronic music and DJ performances.",
            lng: 23.5708,
            lat: 46.7684,
            status: "active"
        },

        {
            id: "stage-3",
            name: "Urban Stage",
            category: "stage",
            description: "Hip-hop, rap and urban performances.",
            lng: 23.5733,
            lat: 46.7683,
            status: "active"
        },

        {
            id: "food-1",
            name: "Burger Lab",
            category: "restaurant",
            description: "Burgers, fries and refreshments.",
            lng: 23.5714,
            lat: 46.7688,
            status: "active"
        },

        {
            id: "food-2",
            name: "Pizza Corner",
            category: "restaurant",
            description: "Fresh pizza and Italian street food.",
            lng: 23.5726,
            lat: 46.7688,
            status: "active"
        },

        {
            id: "food-3",
            name: "Street Food",
            category: "restaurant",
            description: "International street food.",
            lng: 23.5714,
            lat: 46.7679,
            status: "active"
        },

        {
            id: "food-4",
            name: "Sweet Spot",
            category: "restaurant",
            description: "Desserts, waffles and ice cream.",
            lng: 23.5726,
            lat: 46.7679,
            status: "active"
        },

        {
            id: "wc-1",
            name: "WC North",
            category: "toilet",
            description: "Restrooms near the northern festival area.",
            lng: 23.5709,
            lat: 46.7692,
            status: "active"
        },

        {
            id: "wc-2",
            name: "WC East",
            category: "toilet",
            description: "Restrooms near the eastern festival area.",
            lng: 23.5734,
            lat: 46.7690,
            status: "active"
        },

        {
            id: "wc-3",
            name: "WC South",
            category: "toilet",
            description: "Restrooms near the southern festival area.",
            lng: 23.5720,
            lat: 46.7676,
            status: "active"
        },

        {
            id: "fun-1",
            name: "Gaming Arena",
            category: "entertainment",
            description: "Games, competitions and challenges.",
            lng: 23.5720,
            lat: 46.7683,
            status: "active"
        },

        {
            id: "fun-2",
            name: "Fun Zone",
            category: "entertainment",
            description: "Festival activities and entertainment.",
            lng: 23.5730,
            lat: 46.7693,
            status: "active"
        }

    ];

    // APPLICATION STATE

    let map = null;
    let markers = [];

    let locations = loadLocations();

    let activeCategory = "all";
    let searchQuery = "";
    let placementMode = false;
    let activePopup = null;
    let eventsBound = false;

    // HELPERS

    function getElement(id) {
        return document.getElementById(id);
    }

    function refreshMapIcons() {

        if (window.lucide) {
            lucide.createIcons();
        }

    }

    function notify(message) {

        if (typeof showToast === "function") {
            showToast(message);
        } else {
            console.log(message);
        }

    }

    function recordActivity(message) {

        if (typeof logActivity === "function") {
            logActivity(message);
        }

    }

    function escapeHTML(value) {

        return String(value ?? "").replace(
            /[&<>"']/g,
            character => ({
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#39;"
            })[character]
        );

    }

    function generateId() {

        return globalThis.crypto?.randomUUID?.()
            ?? `location-${Date.now()}-${Math.random()
                .toString(36).slice(2)}`;

    }

    // LOCAL STORAGE

    function loadLocations() {

        try {

            const saved = localStorage.getItem(STORAGE_KEY);

            if (saved !== null) {

                const parsed = JSON.parse(saved);

                if (Array.isArray(parsed)) {

                    return parsed.filter(location =>
                        location &&
                        typeof location.id === "string" &&
                        typeof location.name === "string" &&
                        Object.hasOwn(CATEGORIES, location.category) &&
                        Number.isFinite(location.lng) &&
                        Number.isFinite(location.lat) &&
                        Math.abs(location.lng) <= 180 &&
                        Math.abs(location.lat) <= 85 &&
                        ["active", "inactive"].includes(location.status)
                    );

                }

            }

        } catch (error) {

            console.error("Could not load locations:", error);

        }

        return DEFAULT_LOCATIONS.map(location => ({
            ...location
        }));

    }

    function commitLocations(nextLocations) {

        try {

            localStorage.setItem(
                STORAGE_KEY,
                JSON.stringify(nextLocations)
            );

            locations = nextLocations;

            window.dispatchEvent(
                new CustomEvent("festival:locations-changed", {
                    detail: getLocations()
                })
            );

            return true;

        } catch (error) {

            console.error("Storage error:", error);

            notify("Could not save changes to browser storage.");

            return false;

        }

    }

    function getLocations() {

        return locations.map(location => ({
            ...location
        }));

    }

    // INITIALIZE MAP

    function init() {

        if (!eventsBound) {

            bindEvents();

            eventsBound = true;

        }

        updateStats();
        renderTable();

        if (map) {

            requestAnimationFrame(() => {

                map.resize();
                renderMarkers();

            });

            return;

        }

        if (!window.maplibregl) {

            notify("MapLibre could not be loaded. Check your internet connection.");

            return;

        }

        try {

            map = new maplibregl.Map({

                container: "festival-map",

                style: MAP_STYLE,

                center: CENTER,

                zoom: DEFAULT_ZOOM,

                pitch: 0,

                bearing: 0,

                minZoom: 3,

                maxZoom: 20,

                attributionControl: true

            });

        } catch (error) {

            console.error(error);

            notify("Map initialization failed.");

            return;

        }

        map.addControl(
            new maplibregl.NavigationControl(),
            "top-right"
        );

        map.on("load", () => {

            addFestivalArea();

            renderAll();

            map.resize();

        });

        map.on("click", event => {

            if (!placementMode) return;

            stopPlacement();

            const coordinates = event.lngLat.wrap();

            openModal(null, {
                lng: coordinates.lng,
                lat: coordinates.lat
            });

        });

        map.on("error", event => {

            console.warn("Map resource error:", event.error);

        });

        renderAll();

    }

    // FESTIVAL AREA

    function addFestivalArea() {

        if (!map || map.getSource("festival-area")) return;

        map.addSource("festival-area", {

            type: "geojson",

            data: {

                type: "Feature",

                properties: {},

                geometry: {

                    type: "Polygon",

                    coordinates: [[

                        [23.5704, 46.7696],
                        [23.5737, 46.7696],
                        [23.5739, 46.7680],
                        [23.5729, 46.7673],
                        [23.5706, 46.7674],
                        [23.5702, 46.7686],
                        [23.5704, 46.7696]

                    ]]

                }

            }

        });

        map.addLayer({

            id: "festival-area-fill",

            type: "fill",

            source: "festival-area",

            paint: {
                "fill-color": "#c6f65b",
                "fill-opacity": 0.06
            }

        });

        map.addLayer({

            id: "festival-area-border",

            type: "line",

            source: "festival-area",

            paint: {
                "line-color": "#c6f65b",
                "line-width": 2,
                "line-opacity": 0.8,
                "line-dasharray": [3, 3]
            }

        });

    }

    // FILTERS

    function getFilteredLocations() {

        return locations.filter(location => {

            const categoryMatch =
                activeCategory === "all" ||
                location.category === activeCategory;

            const searchableText = [
                location.name,
                location.description,
                CATEGORIES[location.category].label
            ].join(" ").toLowerCase();

            const searchMatch =
                searchableText.includes(searchQuery);

            return categoryMatch && searchMatch;

        });

    }

    // POPUPS

    function closePopup() {

        if (activePopup) {

            activePopup.remove();

            activePopup = null;

        }

    }

    function openPopup(location) {

        if (!map) return;

        closePopup();

        const category = CATEGORIES[location.category];

        const content = document.createElement("div");

        content.className = "festival-popup";

        content.innerHTML = `

            <span class="popup-category"
                  style="color:${category.color}">

                ${category.label}

            </span>

            <h3>${escapeHTML(location.name)}</h3>

            <p>
                ${escapeHTML(
                    location.description ||
                    "No description available."
                )}
            </p>

            <button class="popup-edit-button">
                Edit location
            </button>

        `;

        content.querySelector("button")
            .addEventListener("click", () => {

                closePopup();

                openModal(location);

            });

        activePopup = new maplibregl.Popup({

            offset: 25,

            maxWidth: "280px"

        })
            .setLngLat([
                location.lng,
                location.lat
            ])
            .setDOMContent(content)
            .addTo(map);

    }

    // MARKERS

    function renderMarkers() {

        if (!map) return;

        closePopup();

        markers.forEach(marker => marker.remove());

        markers = [];

        getFilteredLocations().forEach(location => {

            const category = CATEGORIES[location.category];

            const element = document.createElement("button");

            element.type = "button";

            element.className = "festival-marker";

            element.setAttribute("aria-label", location.name);

            if (location.status === "inactive") {
                element.classList.add("inactive");
            }

            element.style.setProperty(
                "--marker-color",
                category.color
            );

            element.innerHTML = `

                <i data-lucide="${category.icon}"></i>

                <span class="marker-label">
                    ${escapeHTML(location.name)}
                </span>

            `;

            const marker = new maplibregl.Marker({

                element,

                anchor: "center",

                draggable: !placementMode

            })
                .setLngLat([
                    location.lng,
                    location.lat
                ])
                .addTo(map);

            element.addEventListener("click", event => {

                event.stopPropagation();

                if (placementMode) return;

                openPopup(location);

            });

            marker.on("dragend", () => {

                const coordinates = marker.getLngLat().wrap();

                if (Math.abs(coordinates.lat) > 85) {

                    marker.setLngLat([
                        location.lng,
                        location.lat
                    ]);

                    notify("Invalid marker position.");

                    return;

                }

                const updated = locations.map(item =>

                    item.id === location.id

                        ? {
                            ...item,
                            lng: coordinates.lng,
                            lat: coordinates.lat
                        }

                        : item

                );

                if (commitLocations(updated)) {

                    recordActivity(
                        `${location.name} position updated.`
                    );

                    notify(`${location.name} position updated.`);

                }

                renderAll();

            });

            markers.push(marker);

        });

        refreshMapIcons();

    }

    // STATISTICS

    function updateStats() {

        const count = category =>
            locations.filter(location =>
                location.category === category
            ).length;

        getElement("map-stage-count").textContent =
            count("stage");

        getElement("map-food-count").textContent =
            count("restaurant");

        getElement("map-wc-count").textContent =
            count("toilet");

        getElement("map-fun-count").textContent =
            count("entertainment");

        getElement("locations-count").textContent =
            locations.filter(location =>
                location.status === "active"
            ).length;

        getElement("restaurants-count").textContent =
            locations.filter(location =>
                location.category === "restaurant" &&
                location.status === "active"
            ).length;

    }

    // LOCATIONS TABLE

    function renderTable() {

        const table = getElement("map-locations-table");

        const filtered = getFilteredLocations();

        getElement("map-location-count").textContent =
            `${filtered.length} of ${locations.length} locations`;

        if (!filtered.length) {

            table.innerHTML = `

                <tr>
                    <td colspan="5" class="map-empty-row">
                        No locations found.
                    </td>
                </tr>

            `;

            return;

        }

        table.innerHTML = filtered.map(location => {

            const category = CATEGORIES[location.category];

            const active = location.status === "active";

            return `

                <tr>

                    <td>

                        <div class="location-name-cell">

                            <div class="location-table-icon"
                                 style="--category-color:${category.color}">

                                <i data-lucide="${category.icon}"></i>

                            </div>

                            <strong>
                                ${escapeHTML(location.name)}
                            </strong>

                        </div>

                    </td>

                    <td>

                        <span class="location-category"
                              style="--category-color:${category.color}">

                            ${category.label}

                        </span>

                    </td>

                    <td class="location-coordinates">

                        ${location.lat.toFixed(5)},
                        ${location.lng.toFixed(5)}

                    </td>

                    <td>

                        <span class="location-status
                            ${active ? "" : "inactive"}">

                            ${active ? "Published" : "Hidden"}

                        </span>

                    </td>

                    <td>

                        <div class="location-actions">

                            <button
                                data-map-action="focus"
                                data-id="${escapeHTML(location.id)}"
                                title="Show on map"
                                aria-label="Show on map">

                                <i data-lucide="locate-fixed"></i>

                            </button>

                            <button
                                data-map-action="edit"
                                data-id="${escapeHTML(location.id)}"
                                title="Edit location"
                                aria-label="Edit location">

                                <i data-lucide="pencil"></i>

                            </button>

                            <button
                                class="delete-location"
                                data-map-action="delete"
                                data-id="${escapeHTML(location.id)}"
                                title="Delete location"
                                aria-label="Delete location">

                                <i data-lucide="trash-2"></i>

                            </button>

                        </div>

                    </td>

                </tr>

            `;

        }).join("");

        refreshMapIcons();

    }

    // PLACEMENT MODE

    function startPlacement() {

        if (!map) {

            openModal(null, {
                lng: CENTER[0],
                lat: CENTER[1]
            });

            return;

        }

        closePopup();

        placementMode = true;

        getElement("map-instruction").hidden = false;

        map.getCanvas().style.cursor = "crosshair";

        markers.forEach(marker => {
            marker.setDraggable(false);
        });

        getElement("festival-map").scrollIntoView({
            behavior: "smooth",
            block: "center"
        });

    }

    function stopPlacement() {

        placementMode = false;

        getElement("map-instruction").hidden = true;

        if (map) {
            map.getCanvas().style.cursor = "";
        }

        markers.forEach(marker => {
            marker.setDraggable(true);
        });

    }

    // MODAL

    function openModal(location = null, coordinates = null) {

        stopPlacement();

        const position = coordinates ||
            location ||
            map?.getCenter() || {
                lng: CENTER[0],
                lat: CENTER[1]
            };

        getElement("map-modal-title").textContent =
            location ? "Edit location" : "Add location";

        getElement("location-id").value =
            location?.id || "";

        getElement("location-name").value =
            location?.name || "";

        getElement("location-category").value =
            location?.category || "stage";

        getElement("location-description").value =
            location?.description || "";

        getElement("location-lat").value =
            Number(position.lat).toFixed(7);

        getElement("location-lng").value =
            Number(position.lng).toFixed(7);

        getElement("location-status").value =
            location?.status || "active";

        const modal = getElement("map-modal");

        if (!modal.open) {
            modal.showModal();
        }

        getElement("location-name").focus();

    }

    function closeModal() {

        const modal = getElement("map-modal");

        if (modal.open) {
            modal.close();
        }

    }

    // RESET FILTERS

    function resetFilters() {

        activeCategory = "all";

        searchQuery = "";

        getElement("map-search-input").value = "";

        document.querySelectorAll(".map-filter")
            .forEach(button => {

                const active = button.dataset.category === "all";

                button.classList.toggle("active", active);

                button.setAttribute(
                    "aria-pressed",
                    String(active)
                );

            });

    }

    // SAVE LOCATION

    function handleFormSubmit(event) {

        event.preventDefault();

        const id = getElement("location-id").value;

        const name = getElement("location-name").value.trim();

        const category = getElement("location-category").value;

        const description =
            getElement("location-description").value.trim();

        const lat =
            getElement("location-lat").valueAsNumber;

        const lng =
            getElement("location-lng").valueAsNumber;

        const status =
            getElement("location-status").value;

        if (

            !name ||

            !Object.hasOwn(CATEGORIES, category) ||

            !Number.isFinite(lat) ||

            !Number.isFinite(lng) ||

            Math.abs(lat) > 85 ||

            Math.abs(lng) > 180 ||

            !["active", "inactive"].includes(status)

        ) {

            notify("Please enter valid location information.");

            return;

        }

        const location = {

            id: id || generateId(),

            name,

            category,

            description,

            lat,

            lng,

            status

        };

        const nextLocations = id

            ? locations.map(item =>
                item.id === id ? location : item
            )

            : [...locations, location];

        if (!commitLocations(nextLocations)) return;

        resetFilters();

        closeModal();

        renderAll();

        focusLocation(location);

        recordActivity(
            id
                ? `${name} was updated.`
                : `${name} was added to the festival map.`
        );

        notify(
            id
                ? "Location updated successfully."
                : "Location added successfully."
        );

    }

    // DELETE LOCATION

    function deleteLocation(id) {

        const location = locations.find(item =>
            item.id === id
        );

        if (!location) return;

        const confirmed = window.confirm(
            `Delete "${location.name}"? This action cannot be undone.`
        );

        if (!confirmed) return;

        const nextLocations = locations.filter(item =>
            item.id !== id
        );

        if (!commitLocations(nextLocations)) return;

        renderAll();

        recordActivity(
            `${location.name} was removed from the festival map.`
        );

        notify("Location deleted successfully.");

    }

    // FOCUS LOCATION

    function focusLocation(location) {

        if (!map) return;

        map.flyTo({

            center: [
                location.lng,
                location.lat
            ],

            zoom: 18,

            duration: 900

        });

        getElement("festival-map").scrollIntoView({
            behavior: "smooth",
            block: "center"
        });

        openPopup(location);

    }

    // EVENTS

    function bindEvents() {

        getElement("add-map-location")
            .addEventListener("click", startPlacement);

        getElement("cancel-map-placement")
            .addEventListener("click", stopPlacement);

        getElement("close-map-modal")
            .addEventListener("click", closeModal);

        getElement("cancel-map-modal")
            .addEventListener("click", closeModal);

        getElement("map-location-form")
            .addEventListener("submit", handleFormSubmit);

        getElement("map-modal")
            .addEventListener("click", event => {

                if (event.target === getElement("map-modal")) {

                    const rect =
                        getElement("map-modal").getBoundingClientRect();

                    const outside =
                        event.clientX < rect.left ||
                        event.clientX > rect.right ||
                        event.clientY < rect.top ||
                        event.clientY > rect.bottom;

                    if (outside) {
                        closeModal();
                    }

                }

            });

        getElement("map-filters")
            .addEventListener("click", event => {

                const button =
                    event.target.closest(".map-filter");

                if (!button) return;

                activeCategory = button.dataset.category;

                document.querySelectorAll(".map-filter")
                    .forEach(item => {

                        const active = item === button;

                        item.classList.toggle("active", active);

                        item.setAttribute(
                            "aria-pressed",
                            String(active)
                        );

                    });

                renderAll();

            });

        getElement("map-search-input")
            .addEventListener("input", event => {

                searchQuery =
                    event.target.value.trim().toLowerCase();

                renderAll();

            });

        getElement("map-locations-table")
            .addEventListener("click", event => {

                const button =
                    event.target.closest("[data-map-action]");

                if (!button) return;

                const location = locations.find(item =>
                    item.id === button.dataset.id
                );

                if (!location) return;

                switch (button.dataset.mapAction) {

                    case "focus":

                        focusLocation(location);

                        break;

                    case "edit":

                        openModal(location);

                        break;

                    case "delete":

                        deleteLocation(location.id);

                        break;

                }

            });

        getElement("reset-map-view")
            .addEventListener("click", () => {

                if (!map) return;

                closePopup();

                map.flyTo({

                    center: CENTER,

                    zoom: DEFAULT_ZOOM,

                    pitch: 0,

                    bearing: 0,

                    duration: 900

                });

            });

        getElement("toggle-map-pitch")
            .addEventListener("click", () => {

                if (!map) return;

                map.easeTo({

                    pitch: map.getPitch() > 0 ? 0 : 55,

                    duration: 600

                });

            });

        document.addEventListener("keydown", event => {

            if (event.key === "Escape") {

                closeModal();

                stopPlacement();

                closePopup();

            }

        });

        window.addEventListener("storage", event => {

            if (event.key === STORAGE_KEY) {

                locations = loadLocations();

                renderAll();

            }

        });

    }

    // RENDER

    function renderAll() {

        updateStats();

        renderTable();

        renderMarkers();

    }

    function deactivate() {

        stopPlacement();

        closeModal();

        closePopup();

    }

    // PUBLIC API

    return {

        init,

        deactivate,

        updateStats,

        getLocations

    };

})();