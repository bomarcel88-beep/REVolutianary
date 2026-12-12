const FestivalMap = (() => {
    "use strict";

    // CONFIGURATION

    const api = window.HackstageAPI;

    const CENTER = [
        26.062566202406874,
        44.47657335774137
    ];

    const DEFAULT_ZOOM = 18.5;
    const MIN_ZOOM = 17.5;
    const MAX_ZOOM = 22;

    const FESTIVAL_BOUNDS = [
        [26.06005, 44.47477],
        [26.06508, 44.47837]
    ];

    const FESTIVAL_BOUNDARY = [
        [26.06005, 44.47477],
        [26.06508, 44.47477],
        [26.06508, 44.47837],
        [26.06005, 44.47837],
        [26.06005, 44.47477]
    ];

    const MAP_STYLE =
        "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";

    // CATEGORIES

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
        info_point: {label:"Information",color:"#67e8f9",icon:"info"},
        parking: {label:"Parking",color:"#bfdbfe",icon:"parking-circle"},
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

    // APPLICATION STATE

    let map = null;
    let markers = [];

    let locations = [], revision = 0;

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

    async function refreshLocations() {
        const version = ++revision;
        const rows = await api.locations(true);
        if (version === revision) locations = rows;
    }

    function endpoint(item) {
        if (item.category === "stage") return "/api/v1/admin/stages";
        if (item.category === "restaurant") return "/api/v1/restaurants";
        return "/api/v1/locations";
    }
    function resource(item) {
        return endpoint(item) + "/" + (item.restaurant_id || item.id);
    }

    async function persist(operation) {
        try {
            await operation();
        } catch (error) {
            notify(error.message);
            getElement("map-error").textContent = error.message;
            return false;
        }
        try {
            await refreshLocations();
            window.dispatchEvent(new CustomEvent("festival:locations-changed", {detail:getLocations()}));
        } catch (error) {
            // The write already succeeded. Do not retry the POST from an open editor.
            notify("Location saved. Reload the map to refresh the list.");
        }
        return true;
    }

    async function saveLocation(item) {
        const previous = locations.find(row => row.id === item.id);
        const changed = previous && previous.category !== item.category;
        if (item.id && !previous) return notify("Location no longer exists.");
        const category = CATEGORIES[item.category];
        const fields = {
            name:item.name, description:item.description || null,
            latitude:item.lat, longitude:item.lng, is_active:item.status === "active"
        };
        if (!previous || changed) Object.assign(fields, {
            category:item.category === "entertainment" ? "OTHER" : item.category.toUpperCase(),
            icon:category.icon, icon_color:category.color
        });
        if (item.category === "stage" && !changed &&
            (item.is_main_stage !== previous?.is_main_stage || !previous)) {
            fields.is_main_stage = item.is_main_stage;
        }
        return persist(async () => {
            if (changed) await api.patch("/api/v1/locations/" + item.id, fields);
            else if (previous) await api.patch(resource(previous), fields);
            else await api.post(endpoint(item), fields);
        });
    }

    function updateMainStageControl() {
        const previous = locations.find(item => item.id === getElement("location-id").value);
        getElement("main-stage-field").hidden = getElement("location-category").value !== "stage"
            || !!(previous && previous.category !== "stage");
    }

    function getLocations() {
        return locations.map(location => ({
            ...location
        }));
    }

    // INITIALIZE MAP

    async function init() {
        await refreshLocations();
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
            notify(
                "MapLibre could not be loaded. Check your internet connection."
            );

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
                minZoom: MIN_ZOOM,
                maxZoom: MAX_ZOOM,
                maxBounds: FESTIVAL_BOUNDS,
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
                    coordinates: [FESTIVAL_BOUNDARY]
                }
            }
        });

        map.addLayer({
            id: "festival-area-fill",
            type: "fill",
            source: "festival-area",

            paint: {
                "fill-color": "#c084fc",
                "fill-opacity": 0.06
            }
        });

        map.addLayer({
            id: "festival-area-border",
            type: "line",
            source: "festival-area",

            paint: {
                "line-color": "#c084fc",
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

            element.setAttribute(
                "aria-label",
                location.name
            );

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

            marker.on("dragend", async () => {
                const coordinates = marker.getLngLat().wrap();

                if (Math.abs(coordinates.lat) > 85) {
                    marker.setLngLat([
                        location.lng,
                        location.lat
                    ]);

                    notify("Invalid marker position.");

                    return;
                }

                const fields = {latitude:coordinates.lat, longitude:coordinates.lng};
                if (await persist(() => api.patch(resource(location), fields))) {
                    recordActivity(
                        `${location.name} position updated.`
                    );

                    notify(
                        `${location.name} position updated.`
                    );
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
                            <div
                                class="location-table-icon"
                                style="--category-color:${category.color}">

                                <i data-lucide="${category.icon}"></i>
                            </div>

                            <strong>
                                ${escapeHTML(location.name)}
                            </strong>
                        </div>
                    </td>

                    <td>
                        <span
                            class="location-category"
                            style="--category-color:${category.color}">

                            ${category.label}
                        </span>
                    </td>

                    <td>
                        ${location.lat.toFixed(5)},
                        ${location.lng.toFixed(5)}
                    </td>

                    <td>
                        <span class="status-badge ${active ? "active" : "inactive"}">
                            ${active ? "Active" : "Inactive"}
                        </span>
                    </td>

                    <td>
                        <div class="map-table-actions">

                            <button
                                type="button"
                                class="map-action-button"
                                data-map-action="focus"
                                data-id="${escapeHTML(location.id)}"
                                title="View on map"
                                aria-label="View on map">

                                <i data-lucide="map-pin"></i>
                            </button>

                            <button
                                type="button"
                                class="map-action-button"
                                data-map-action="edit"
                                data-id="${escapeHTML(location.id)}"
                                title="Edit location"
                                aria-label="Edit location">

                                <i data-lucide="pencil"></i>
                            </button>

                            <button
                                type="button"
                                class="map-action-button danger"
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
            marker.getElement().style.pointerEvents = 'none';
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
            marker.getElement().style.pointerEvents = '';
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

        getElement("map-error").textContent = "";
        getElement("location-main-stage").checked = !!location?.is_main_stage;
        updateMainStageControl();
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
                const active =
                    button.dataset.category === "all";

                button.classList.toggle(
                    "active",
                    active
                );

                button.setAttribute(
                    "aria-pressed",
                    String(active)
                );
            });
    }

    // SAVE LOCATION

    function handleFormSubmit(event) {
        event.preventDefault();
        return submitOnce(event.currentTarget, saveForm);
    }
    async function saveForm() {

        const id =
            getElement("location-id").value;

        const name =
            getElement("location-name").value.trim();

        const category =
            getElement("location-category").value;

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
            notify(
                "Please enter valid location information."
            );

            return;
        }

        const location = {
            id, is_main_stage:getElement("location-main-stage").checked && status === "active",
            name,
            category,
            description,
            lat,
            lng,
            status
        };

        if (!await saveLocation(location)) return;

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

    async function deleteLocation(id) {
        const location = locations.find(item =>
            item.id === id
        );

        if (!location) return;

        const confirmed = window.confirm(
            `Hide "${location.name}" from the festival map?`
        );

        if (!confirmed) return;

        if (!await persist(() => api.delete(resource(location)))) return;

        renderAll();

        recordActivity(
            `${location.name} was removed from the festival map.`
        );

        notify("Location hidden.");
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
            .addEventListener(
                "click",
                startPlacement
            );

        getElement("cancel-map-placement")
            .addEventListener(
                "click",
                stopPlacement
            );

        getElement("close-map-modal")
            .addEventListener(
                "click",
                closeModal
            );

        getElement("cancel-map-modal")
            .addEventListener(
                "click",
                closeModal
            );

        getElement("map-location-form")
            .addEventListener(
                "submit",
                handleFormSubmit
            );

        getElement("map-modal")
            .addEventListener("click", event => {
                if (
                    event.target ===
                    getElement("map-modal")
                ) {
                    const rect =
                        getElement("map-modal")
                            .getBoundingClientRect();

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

                        item.classList.toggle(
                            "active",
                            active
                        );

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

        getElement("location-category").addEventListener("change", updateMainStageControl);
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
        getLocations, refreshLocations
    };

})();
