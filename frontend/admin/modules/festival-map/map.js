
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

        parking: { label: "Parking", color: "#f472b6", icon: "parking-circle" },
        info_point: { label: "Info point", color: "#38bdf8", icon: "info" },
        other: { label: "Other", color: "#cbd5e1", icon: "map-pin" },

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

// APPLICATION STATE

    let map = null;
    let markers = [];

    let locations = [];
    let readOnly = false;
    let loading = false;
    let activeRestaurantId = null;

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
        } else if (getElement("toast") && getElement("toast-message")) {
            getElement("toast-message").textContent = message;
            getElement("toast").hidden = false;
            setTimeout(() => { getElement("toast").hidden = true; }, 4000);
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

    // LOCAL STORAGE

    function fromAPI(row) {
        return {
            ...row,
            category: String(row.category).toLowerCase(),
            lng: Number(row.longitude),
            lat: Number(row.latitude),
            status: row.is_active ? "active" : "inactive",
            restaurant_id: row.id && row.location_id ? row.id : null,
            restaurant_description: row.restaurant_description || null
        };
    }

    function toLocationPayload(location) {
        return {
            name: location.name,
            description: location.description || null,
            category: location.category.toUpperCase() === "ENTERTAINMENT" ? "OTHER" : location.category.toUpperCase(),
            latitude: location.lat,
            longitude: location.lng,
            icon: location.icon || CATEGORIES[location.category].icon,
            icon_color: location.icon_color || CATEGORIES[location.category].color,
            is_active: location.status === "active"
        };
    }

    async function loadLocations() {
        if (!window.HackstageAPI) throw new Error("API client is unavailable.");
        const getAllPages = async path => {
            const first = await window.HackstageAPI.get(path, { limit: 100, page: 1, is_active: readOnly ? true : undefined });
            const pages = await Promise.all(Array.from({ length: Math.max(0, (first?.total_pages || 1) - 1) }, (_, index) =>
                window.HackstageAPI.get(path, { limit: 100, page: index + 2, is_active: readOnly ? true : undefined })
            ));
            return [first, ...pages].flatMap(result => result?.items || []);
        };
        const [locationRows, restaurantRows] = await Promise.all([
            getAllPages("/api/v1/locations"),
            getAllPages("/api/v1/restaurants")
        ]);
        const restaurantByLocation = new Map(restaurantRows.map(item => [item.location_id, item]));
        locations = locationRows.map(row => {
            const normalized = fromAPI(row);
            const restaurant = restaurantByLocation.get(row.id);
            return restaurant ? {
                ...normalized,
                restaurant_id: restaurant.id,
                restaurant_description: restaurant.restaurant_description,
                image_url: restaurant.image_url,
                price_range: restaurant.price_range,
                opening_hours: restaurant.opening_hours,
                menu_enabled: restaurant.menu_enabled
            } : normalized;
        });
        renderAll();
        return locations;
    }

    function configureLegacyImport() {
        const button = getElement("import-legacy-locations");
        if (!button) return;
        button.hidden = readOnly || !localStorage.getItem(STORAGE_KEY);
    }

    async function importLegacyLocations() {
        if (readOnly) return;
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return;
        let legacy;
        try { legacy = JSON.parse(raw); } catch { notify("Legacy map data was found but could not be read. It remains saved in this browser."); return; }
        if (!Array.isArray(legacy) || !legacy.length) return;
        const valid = legacy.filter(item => item && typeof item.name === "string" && Number.isFinite(Number(item.lat)) && Number.isFinite(Number(item.lng)) && Math.abs(Number(item.lat)) <= 85 && Math.abs(Number(item.lng)) <= 180);
        if (!valid.length) { notify("Legacy map data was found but contains no importable locations. It remains saved."); return; }
        if (!window.confirm(`Found ${valid.length} older map locations in this browser. Import locations that are not already in the backend? The original browser data will be preserved.`)) return;
        let imported = 0;
        for (const old of valid) {
            let category = String(old.category || "other").toLowerCase();
            if (category === "entertainment" || !Object.hasOwn(CATEGORIES, category)) category = "other";
            const duplicate = locations.some(item => item.name.trim().toLowerCase() === old.name.trim().toLowerCase() && item.category === category && Math.abs(item.lat - Number(old.lat)) < 0.00001 && Math.abs(item.lng - Number(old.lng)) < 0.00001);
            if (duplicate) continue;
            const record = {
                name: old.name.trim(), description: old.description || null, category,
                latitude: Number(old.lat), longitude: Number(old.lng),
                icon: CATEGORIES[category].icon, icon_color: CATEGORIES[category].color,
                is_active: old.status !== "inactive"
            };
            try {
                let saved;
                if (category === "restaurant") {
                    saved = await window.HackstageAPI.post("/api/v1/restaurants", {
                        ...record, category: "RESTAURANT", restaurant_description: old.description || null, image_url: null, price_range: null, opening_hours: null
                    });
                    locations.push({ ...fromAPI({ ...saved, id: saved.location_id }), restaurant_id: saved.id });
                } else {
                    saved = await window.HackstageAPI.post("/api/v1/locations", { ...record, category: category.toUpperCase() });
                    locations.push(fromAPI(saved));
                }
                imported += 1;
            } catch (error) { notify(`Legacy import stopped after ${imported} records: ${error.message}. Source data remains saved.`); break; }
        }
        renderAll();
        const button = getElement("import-legacy-locations");
        if (button && imported) button.disabled = true;
        notify(`${imported} legacy location${imported === 1 ? "" : "s"} imported. Original browser data is still preserved.`);
    }

    function setLocations(nextLocations) {
        locations = nextLocations;
        window.dispatchEvent(new CustomEvent("festival:locations-changed", { detail: getLocations() }));
    }

    function getLocations() {

        return locations.map(location => ({
            ...location
        }));

    }

    // INITIALIZE MAP

    async function init(options = {}) {

        readOnly = options.readOnly === true;
        const addButton = getElement("add-map-location");
        if (addButton) addButton.hidden = readOnly;
        configureLegacyImport();
        const modal = getElement("map-modal");
        if (modal) modal.hidden = readOnly;

        if (!eventsBound) {

            bindEvents();

            eventsBound = true;

        }

        updateStats();
        renderTable();

        if (!loading) {
            loading = true;
            loadLocations().then(configureLegacyImport)
                .catch(error => notify(`Could not load festival locations: ${error.message}`))
                .finally(() => { loading = false; });
        }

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
            renderAll();

            map.resize();

        });

        map.on("click", event => {

            if (!placementMode || readOnly) return;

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

        const category = CATEGORIES[location.category] || CATEGORIES.other;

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
                location.restaurant_description || location.description ||
                    "No description available."
                )}
            </p>

            ${location.image_url ? `<img class="popup-image" src="${escapeHTML(location.image_url)}" alt="${escapeHTML(location.name)}">` : ""}
            ${location.price_range ? `<p>${escapeHTML(location.price_range)}</p>` : ""}
            ${location.opening_hours ? `<p>${escapeHTML(JSON.stringify(location.opening_hours))}</p>` : ""}
            ${location.restaurant_id && (readOnly ? location.menu_enabled === true : true) ? `<button class="popup-menu-button">View menu</button>` : ""}
            ${readOnly ? "" : `<button class="popup-edit-button">Edit location</button>`}

        `;

        content.querySelector(".popup-edit-button")?.addEventListener("click", () => {
            closePopup(); openModal(location);
        });
        content.querySelector(".popup-menu-button")?.addEventListener("click", async () => {
            try {
                const items = await window.HackstageAPI.get(`/api/v1/restaurants/${location.restaurant_id}/menu`);
                const lines = (items?.items || []).map(item => `${item.name} — ${item.price}`).join("\n");
                window.alert(lines || "No menu items are currently available.");
            } catch (error) { notify(`Could not load menu: ${error.message}`); }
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

            const category = CATEGORIES[location.category] || CATEGORIES.other;

            const element = document.createElement("button");

            element.type = "button";

            element.className = "festival-marker";

            element.setAttribute("aria-label", location.name);

            if (location.status === "inactive") {
                element.classList.add("inactive");
            }

            element.style.setProperty(
                "--marker-color",
                location.icon_color || category.color
            );

            element.innerHTML = `

                <i data-lucide="${escapeHTML(location.icon || category.icon)}"></i>

                <span class="marker-label">
                    ${escapeHTML(location.name)}
                </span>

            `;

            const marker = new maplibregl.Marker({

                element,

                anchor: "center",

                draggable: !readOnly && !placementMode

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

                try {
                    const payload = { latitude: coordinates.lat, longitude: coordinates.lng };
                    if (location.restaurant_id) {
                        await window.HackstageAPI.patch(`/api/v1/restaurants/${location.restaurant_id}`, payload);
                    } else {
                        await window.HackstageAPI.patch(`/api/v1/locations/${location.id}`, payload);
                    }
                    setLocations(locations.map(item => item.id === location.id ? { ...item, lat: coordinates.lat, lng: coordinates.lng } : item));

                    recordActivity(
                        `${location.name} position updated.`
                    );

                    notify(`${location.name} position updated.`);

                } catch (error) { marker.setLngLat([location.lng, location.lat]); notify(`Could not save position: ${error.message}`); }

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

        if (getElement("map-stage-count")) getElement("map-stage-count").textContent = count("stage");

        if (getElement("map-food-count")) getElement("map-food-count").textContent = count("restaurant");

        if (getElement("map-wc-count")) getElement("map-wc-count").textContent = count("toilet");

        if (getElement("map-fun-count")) getElement("map-fun-count").textContent = count("other");

        if (getElement("locations-count")) getElement("locations-count").textContent = locations.filter(location => location.status === "active").length;

        if (getElement("restaurants-count")) getElement("restaurants-count").textContent = locations.filter(location => location.category === "restaurant" && location.status === "active").length;

    }

    // LOCATIONS TABLE

    function renderTable() {

        const table = getElement("map-locations-table");
        if (!table) return;

        const filtered = getFilteredLocations();

        if (getElement("map-location-count")) getElement("map-location-count").textContent = `${filtered.length} of ${locations.length} locations`;

        if (!filtered.length) {

            table.innerHTML = `

                <tr>
                    <td colspan="5" class="map-empty-row">
                        ${loading ? "Loading locations…" : "No locations found."}
                    </td>
                </tr>

            `;

            return;

        }

        table.innerHTML = filtered.map(location => {

            const category = CATEGORIES[location.category] || CATEGORIES.other;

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

                            ${readOnly ? "" : `<button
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

                            </button>`}

                        </div>

                    </td>

                </tr>

            `;

        }).join("");

        refreshMapIcons();

    }

    // PLACEMENT MODE

    function startPlacement() {

        if (readOnly) return;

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

        const categoryConfig = CATEGORIES[location?.category || "stage"];
        getElement("location-icon").value = location?.icon || categoryConfig.icon;
        getElement("location-icon-color").value = location?.icon_color || categoryConfig.color;
        activeRestaurantId = location?.restaurant_id || null;
        getElement("restaurant-fields").hidden = getElement("location-category").value !== "restaurant";
        getElement("restaurant-description").value = location?.restaurant_description || "";
        getElement("restaurant-image-url").value = location?.image_url || "";
        getElement("restaurant-price-range").value = location?.price_range || "";
        getElement("restaurant-opening-hours").value = location?.opening_hours ? JSON.stringify(location.opening_hours, null, 2) : "";
        getElement("menu-editor").hidden = !activeRestaurantId;
        if (activeRestaurantId) loadMenuItems(activeRestaurantId);

        const modal = getElement("map-modal");

        if (!modal.open) {
            modal.showModal();
        }

        getElement("location-name").focus();

    }

    async function loadMenuItems(restaurantId) {
        const list = getElement("menu-items-list");
        if (!list) return;
        list.textContent = "Loading menu…";
        try {
            const items = await window.HackstageAPI.get(`/api/v1/restaurants/${restaurantId}/menu`);
            list.replaceChildren();
            for (const item of items?.items || []) {
                const row = document.createElement("div");
                row.className = "menu-item-row";
                const label = document.createElement("span");
                label.textContent = `${item.name} · ${item.price}${item.is_available ? "" : " (unavailable)"}`;
                const edit = document.createElement("button"); edit.type = "button"; edit.textContent = "Edit";
                edit.addEventListener("click", async () => {
                    const name = window.prompt("Menu item name", item.name);
                    if (name === null) return;
                    const price = window.prompt("Price", item.price);
                    if (price === null) return;
                    try { await window.HackstageAPI.patch(`/api/v1/menu-items/${item.id}`, { name: name.trim(), price: Number(price) }); await loadMenuItems(restaurantId); }
                    catch (error) { notify(`Could not update menu item: ${error.message}`); }
                });
                const toggle = document.createElement("button"); toggle.type = "button"; toggle.textContent = item.is_available ? "Hide" : "Restore";
                toggle.addEventListener("click", async () => {
                    try { await window.HackstageAPI.patch(`/api/v1/menu-items/${item.id}`, { is_available: !item.is_available }); await loadMenuItems(restaurantId); }
                    catch (error) { notify(`Could not update menu item: ${error.message}`); }
                });
                const remove = document.createElement("button"); remove.type = "button"; remove.textContent = "Delete";
                remove.addEventListener("click", async () => {
                    if (!window.confirm(`Hide menu item “${item.name}”?`)) return;
                    try { await window.HackstageAPI.delete(`/api/v1/menu-items/${item.id}`); await loadMenuItems(restaurantId); }
                    catch (error) { notify(`Could not delete menu item: ${error.message}`); }
                });
                row.append(label, edit, toggle, remove); list.appendChild(row);
            }
            if (!(items?.items || []).length) list.textContent = "No menu items yet.";
        } catch (error) { list.textContent = `Could not load menu: ${error.message}`; }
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

    async function handleFormSubmit(event) {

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
            id, name, category, description, lat, lng, status,
            icon: getElement("location-icon")?.value || CATEGORIES[category].icon,
            icon_color: getElement("location-icon-color")?.value || CATEGORIES[category].color,
            restaurant_description: getElement("restaurant-description")?.value.trim() || null,
            image_url: getElement("restaurant-image-url")?.value.trim() || null,
            price_range: getElement("restaurant-price-range")?.value.trim() || null
        };
        const existing = locations.find(item => item.id === id);
        if (existing && ((existing.category === "restaurant") !== (category === "restaurant"))) {
            notify("Convert a location to or from a restaurant by recreating it with the correct details.");
            return;
        }
        const submit = getElement("map-location-form").querySelector("button[type=submit]");
        submit.disabled = true;
        try {
            const payload = toLocationPayload(location);
            let saved;
            if (category === "restaurant") {
                const hoursRaw = getElement("restaurant-opening-hours")?.value.trim();
                let opening_hours = null;
                if (hoursRaw) { try { opening_hours = JSON.parse(hoursRaw); } catch { throw new Error("Opening hours must be valid JSON."); } }
                const restaurantPayload = {
                    ...payload,
                    restaurant_description: location.restaurant_description,
                    image_url: location.image_url || null,
                    price_range: location.price_range || null,
                    opening_hours
                };
                if (id) delete restaurantPayload.category;
                saved = id
                    ? await window.HackstageAPI.patch(`/api/v1/restaurants/${activeRestaurantId}`, restaurantPayload)
                    : await window.HackstageAPI.post("/api/v1/restaurants", restaurantPayload);
                const savedLocation = { ...location, id: saved.location_id || saved.id, restaurant_id: saved.id };
                setLocations(id ? locations.map(item => item.id === id ? savedLocation : item) : [...locations, savedLocation]);
            } else {
                saved = id
                    ? await window.HackstageAPI.patch(`/api/v1/locations/${id}`, payload)
                    : await window.HackstageAPI.post("/api/v1/locations", payload);
                const savedLocation = { ...location, id: saved.id };
                setLocations(id ? locations.map(item => item.id === id ? savedLocation : item) : [...locations, savedLocation]);
            }
        } catch (error) {
            notify(`Could not save location: ${error.message}`);
            return;
        } finally { submit.disabled = false; }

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
            `Hide "${location.name}" from the map? Existing records and menus will be preserved.`
        );

        if (!confirmed) return;

        try {
            if (location.restaurant_id) await window.HackstageAPI.delete(`/api/v1/restaurants/${location.restaurant_id}`);
            else await window.HackstageAPI.delete(`/api/v1/locations/${id}`);
            setLocations(locations.filter(item => item.id !== id));
        } catch (error) { notify(`Could not hide location: ${error.message}`); return; }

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

        getElement("import-legacy-locations")?.addEventListener("click", importLegacyLocations);

        getElement("cancel-map-placement")
            .addEventListener("click", stopPlacement);

        getElement("close-map-modal")
            .addEventListener("click", closeModal);

        getElement("cancel-map-modal")
            .addEventListener("click", closeModal);

        getElement("map-location-form")
            .addEventListener("submit", handleFormSubmit);

        getElement("location-category").addEventListener("change", event => {
            getElement("restaurant-fields").hidden = event.target.value !== "restaurant";
        });

        getElement("add-menu-item").addEventListener("click", async () => {
            if (!activeRestaurantId) return;
            const name = getElement("menu-item-name").value.trim();
            const price = Number(getElement("menu-item-price").value);
            const description = getElement("menu-item-description").value.trim();
            if (!name || !Number.isFinite(price) || price < 0) { notify("Enter a name and a valid price."); return; }
            try {
                await window.HackstageAPI.post(`/api/v1/restaurants/${activeRestaurantId}/menu`, { name, price, description: description || null });
                getElement("menu-item-name").value = "";
                getElement("menu-item-price").value = "";
                getElement("menu-item-description").value = "";
                await loadMenuItems(activeRestaurantId);
            } catch (error) { notify(`Could not add menu item: ${error.message}`); }
        });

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

        getLocations,
        refreshLocations: loadLocations

    };

})();

window.FestivalMap = FestivalMap;
