
"use strict";

const Restaurants = (() => {

    const STORAGE_KEY = "revolution_restaurant_menus_v1";

    let menus = [];

    let initialized = false;
    let activeFilter = "all";
    let searchQuery = "";
    let editingLocationId = null;

    let section = null;

    // =====================================
    // UTILITIES
    // =====================================

    function el(id) {
        return document.getElementById(id);
    }

    function icons() {
        if (window.lucide) {
            lucide.createIcons();
        }
    }

    function notify(message) {
        if (typeof showToast === "function") {
            showToast(message);
        }
    }

    function activity(message) {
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

        if (globalThis.crypto?.randomUUID) {
            return crypto.randomUUID();
        }

        return Date.now().toString(36) +
            Math.random().toString(36).slice(2);

    }

    function formatPrice(price, currency = "RON") {

        return new Intl.NumberFormat("ro-RO", {
            style: "currency",
            currency
        }).format(price);

    }

    // =====================================
    // MYSQL API
    // =====================================

    function loadMenus() {
        return menus.map(menu => ({ ...menu, products: menu.products.map(product => ({ ...product })) }));
    }

    async function loadApiMenus() {
        const locations = getLocations();
        const results = await Promise.all(locations.filter(location => location.restaurant_id).map(async location => {
            const first = await window.HackstageAPI.get(`/api/v1/restaurants/${location.restaurant_id}/menu`, { limit: 100, page: 1 });
            const pages = await Promise.all(Array.from({ length: Math.max(0, (first?.total_pages || 1) - 1) }, (_, index) =>
                window.HackstageAPI.get(`/api/v1/restaurants/${location.restaurant_id}/menu`, { limit: 100, page: index + 2 })
            ));
            const rows = [first, ...pages].flatMap(result => result?.items || []);
            return {
                locationId: location.id,
                restaurantId: location.restaurant_id,
                enabled: location.menu_enabled === true,
                products: rows.map(row => ({
                    id: String(row.id), name: row.name, description: row.description || "",
                    price: Number(row.price), available: row.is_available,
                    currency: row.currency || "RON", imageUrl: row.image_url || "", category: row.category || ""
                }))
            };
        }));
        menus = results;
        window.dispatchEvent(new CustomEvent("festival:menus-changed", { detail: getMenus() }));
        return menus;
    }

    async function commitMenus(nextMenus) {
        try {
            const before = new Map(menus.map(menu => [menu.locationId, menu]));
            const after = new Map(nextMenus.map(menu => [menu.locationId, menu]));
            const locations = new Map(getLocations().map(location => [location.id, location]));
            const savedMenus = new Map(menus.map(menu => [menu.locationId, menu]));
            for (const locationId of new Set([...before.keys(), ...after.keys()])) {
                const oldMenu = before.get(locationId);
                const nextMenu = after.get(locationId);
                if (JSON.stringify(oldMenu) === JSON.stringify(nextMenu)) continue;
                const location = locations.get(locationId);
                const restaurantId = location?.restaurant_id || oldMenu?.restaurantId || nextMenu?.restaurantId;
                if (!restaurantId) throw new Error("This location has no restaurant record in the backend.");
                const items = (nextMenu?.products || []).map(product => ({
                    ...(product.id && !product.id.startsWith("new-") ? { id: product.id } : {}),
                    name: product.name,
                    description: product.description || null,
                    price: product.price,
                    currency: product.currency || "RON",
                    image_url: product.imageUrl || null,
                    category: product.category || null,
                    is_available: product.available !== false
                }));
                const result = await window.HackstageAPI.put(`/api/v1/restaurants/${restaurantId}/menu`, { items });
                savedMenus.set(locationId, {
                    locationId, restaurantId, enabled: result.menu_enabled === true,
                    products: (result.items || []).map(row => ({
                        id: String(row.id), name: row.name, description: row.description || "",
                        price: Number(row.price), available: row.is_available,
                        currency: row.currency || "RON", imageUrl: row.image_url || "", category: row.category || ""
                    }))
                });
            }
            menus = [...savedMenus.values()];
            window.dispatchEvent(new CustomEvent("festival:menus-changed", { detail: getMenus() }));
            return true;
        } catch (error) {
            console.error("Could not save menus:", error);
            notify(`Could not save menu: ${error.message}`);
            return false;
        }
    }

    // =====================================
    // FESTIVAL MAP CONNECTION
    // =====================================

    function getLocations() {

        if (typeof FestivalMap === "undefined") {
            return [];
        }

        return FestivalMap.getLocations().filter(location => location.category === "restaurant");

    }

    function getMenu(locationId) {

        return menus.find(menu => menu.locationId === locationId && menu.enabled) || null;

    }

    function getMenus() {

        const validIds = new Set(
            getLocations().map(location => location.id)
        );

        return menus
            .filter(menu => menu.enabled && validIds.has(menu.locationId))
            .map(menu => ({
                ...menu,
                products: menu.products.map(product => ({
                    ...product
                }))
            }));

    }

    function getMissingMenus() {

        return getLocations().filter(
            location => !getMenu(location.id)
        );

    }

    // =====================================
    // MODULE HTML
    // =====================================

    function createInterface() {

        section = document.createElement("section");

        section.id = "restaurants-content";
        section.hidden = true;

        section.innerHTML = `

            <div class="restaurant-stats">

                <div class="restaurant-stat">
                    <i data-lucide="utensils"></i>
                    <strong id="restaurant-total-count">0</strong>
                    <span>Restaurants</span>
                </div>

                <div class="restaurant-stat">
                    <i data-lucide="book-open"></i>
                    <strong id="restaurant-menu-count">0</strong>
                    <span>Configured menus</span>
                </div>

                <div class="restaurant-stat">
                    <i data-lucide="clipboard-list"></i>
                    <strong id="restaurant-missing-count">0</strong>
                    <span>Missing menus</span>
                </div>

                <div class="restaurant-stat">
                    <i data-lucide="shopping-bag"></i>
                    <strong id="restaurant-product-count">0</strong>
                    <span>Total products</span>
                </div>

            </div>

            <div class="restaurant-toolbar">

                <div class="restaurant-search">

                    <i data-lucide="search"></i>

                    <input
                        type="search"
                        id="restaurant-search"
                        aria-label="Search restaurants"
                        placeholder="Search restaurants..."
                    >

                </div>

                <button
                    type="button"
                    class="primary-button"
                    id="restaurant-add-menu"
                >
                    <i data-lucide="plus"></i>
                    Add menu
                </button>

            </div>

            <div class="restaurant-filters">

                <button type="button"
                        class="restaurant-filter active"
                        data-restaurant-filter="all"
                        aria-pressed="true">
                    All locations
                </button>

                <button type="button"
                        class="restaurant-filter"
                        data-restaurant-filter="restaurant"
                        aria-pressed="false">
                    Restaurants
                </button>

                <button type="button"
                        class="restaurant-filter"
                        data-restaurant-filter="configured"
                        aria-pressed="false">
                    Configured
                </button>

                <button type="button"
                        class="restaurant-filter"
                        data-restaurant-filter="missing"
                        aria-pressed="false">
                    Missing menu
                </button>

            </div>

            <div id="restaurant-grid"
                 class="restaurant-grid">
            </div>

            <div id="restaurant-empty"
                 class="restaurant-empty"
                 hidden>
            </div>

        `;

        const main = document.querySelector(".main-content");

        if (!main) {

            throw new Error(
                "Admin main-content container was not found."
            );

        }

        main.appendChild(section);

        createDialogs();

    }

    // =====================================
    // DIALOGS
    // =====================================

    function createDialogs() {

        document.body.insertAdjacentHTML("beforeend", `

            <dialog
                id="restaurant-menu-modal"
                class="restaurant-modal"
                aria-labelledby="restaurant-modal-title"
            >

                <div class="restaurant-modal-header">

                    <div>

                        <h2 id="restaurant-modal-title">
                            Create menu
                        </h2>

                        <p>
                            Configure food and drink products.
                        </p>

                    </div>

                    <button
                        type="button"
                        class="restaurant-close"
                        id="restaurant-close-modal"
                        aria-label="Close menu editor"
                    >
                        <i data-lucide="x"></i>
                    </button>

                </div>

                <form id="restaurant-menu-form">

                    <div class="restaurant-modal-body">

                        <div class="restaurant-field">

                            <label for="restaurant-location-select">
                                Restaurant / Bar
                            </label>

                            <select
                                id="restaurant-location-select"
                                required
                            ></select>

                        </div>

                        <div class="restaurant-editor-heading">

                            <h3>Menu products</h3>

                            <span id="restaurant-editor-count">
                                0 products
                            </span>

                        </div>

                        <div id="restaurant-product-list"></div>

                        <button
                            type="button"
                            class="restaurant-add-product"
                            id="restaurant-add-product"
                        >
                            <i data-lucide="plus"></i>
                            Add another product
                        </button>

                        <div
                            id="restaurant-form-error"
                            class="restaurant-error"
                            role="alert"
                            hidden
                        ></div>

                    </div>

                    <div class="restaurant-modal-footer">

                        <button
                            type="button"
                            class="secondary-button"
                            id="restaurant-cancel-menu"
                        >
                            Cancel
                        </button>

                        <button
                            type="submit"
                            class="primary-button"
                        >
                            <i data-lucide="save"></i>
                            Save menu
                        </button>

                    </div>

                </form>

            </dialog>

            <dialog
                id="restaurant-info-modal"
                class="restaurant-modal restaurant-info-modal"
                aria-labelledby="restaurant-info-title"
            >

                <div class="restaurant-modal-header">

                    <h2 id="restaurant-info-title"></h2>

                    <button
                        type="button"
                        class="restaurant-close"
                        id="restaurant-close-info"
                        aria-label="Close message"
                    >
                        <i data-lucide="x"></i>
                    </button>

                </div>

                <div class="restaurant-modal-body">

                    <p id="restaurant-info-message"></p>

                </div>

                <div class="restaurant-modal-footer">

                    <button
                        type="button"
                        class="secondary-button"
                        id="restaurant-info-cancel"
                    >
                        Close
                    </button>

                    <button
                        type="button"
                        class="primary-button"
                        id="restaurant-info-action"
                        hidden
                    ></button>

                </div>

            </dialog>

        `);

    }

    // =====================================
    // STATISTICS
    // =====================================

    function updateStats() {

        const locations = getLocations();
        const configured = getMenus();

        const totalProducts = configured.reduce(
            (total, menu) => total + menu.products.length,
            0
        );

        el("restaurant-total-count").textContent =
            locations.length;

        el("restaurant-menu-count").textContent =
            configured.length;

        el("restaurant-missing-count").textContent =
            getMissingMenus().length;

        el("restaurant-product-count").textContent =
            totalProducts;

    }

    // =====================================
    // FILTERS
    // =====================================

    function getFilteredLocations() {

        return getLocations().filter(location => {

            const menu = getMenu(location.id);

            if (
                activeFilter === "restaurant" &&
                location.category !== "restaurant"
            ) return false;

            if (
                activeFilter === "configured" &&
                !menu
            ) return false;

            if (
                activeFilter === "missing" &&
                menu
            ) return false;

            const searchable = [

                location.name,
                location.description,
                location.category,

                ...(menu?.products.map(
                    product => product.name
                ) || [])

            ].join(" ").toLowerCase();

            return searchable.includes(searchQuery);

        });

    }

    // =====================================
    // RESTAURANT CARDS
    // =====================================

    function createCard(location) {

        const menu = getMenu(location.id);

        const categoryLabel = "Restaurant";
        const categoryIcon = "utensils";

        const products = menu?.products || [];

        const preview = products.length

            ? products.slice(0, 3).map(product => `

                <div class="restaurant-product-preview
                    ${product.available ? "" : "unavailable"}">

                    <span>
                        ${escapeHTML(product.name)}
                        ${product.available ? "" : " · Sold out"}
                    </span>

                    <strong>
                        ${formatPrice(product.price, product.currency || "RON")}
                    </strong>

                </div>

            `).join("")

            : `

                <div class="restaurant-no-products">
                    No menu has been added yet.
                </div>

            `;

        return `

            <article class="restaurant-card">

                <div class="restaurant-card-header">

                    <div class="restaurant-icon
                        ">

                        <i data-lucide="${categoryIcon}"></i>

                    </div>

                    <div class="restaurant-card-info">

                        <h3>${escapeHTML(location.name)}</h3>

                        <p>
                            ${categoryLabel} ·
                            ${products.length} products
                        </p>

                    </div>

                </div>

                <div class="restaurant-status
                    ${menu ? "ready" : "missing"}">

                    <i data-lucide="${
                        menu ? "check-circle" : "alert-circle"
                    }"></i>

                    ${menu ? "Menu configured" : "Missing menu"}

                </div>

                ${location.status !== "active" ? `

                    <div class="restaurant-status hidden-location">
                        Hidden on festival map
                    </div>

                ` : ""}

                <p class="restaurant-card-description">

                    ${escapeHTML(
                        location.description ||
                        "Festival food and drink location."
                    )}

                </p>

                <div class="restaurant-products-preview">

                    ${preview}

                    ${products.length > 3 ? `

                        <p class="restaurant-more-products">
                            +${products.length - 3} more products
                        </p>

                    ` : ""}

                </div>

                <div class="restaurant-card-footer">

                    <span class="restaurant-map-link">

                        <i data-lucide="map-pin"></i>
                        Linked to map

                    </span>

                    <div class="restaurant-card-actions">

                        <button
                            type="button"
                            class="restaurant-action"
                            data-menu-action="${menu ? "edit" : "add"}"
                            data-location-id="${escapeHTML(location.id)}"
                        >

                            <i data-lucide="${
                                menu ? "pencil" : "plus"
                            }"></i>

                            ${menu ? "Edit menu" : "Add menu"}

                        </button>

                        ${menu ? `

                            <button
                                type="button"
                                class="restaurant-action danger"
                                data-menu-action="delete"
                                data-location-id="${escapeHTML(location.id)}"
                                aria-label="Delete menu"
                                title="Delete menu"
                            >

                                <i data-lucide="trash-2"></i>

                            </button>

                        ` : ""}

                    </div>

                </div>

            </article>

        `;

    }

    // =====================================
    // RENDER
    // =====================================

    function render() {

        if (!initialized) return;

        updateStats();

        const locations = getFilteredLocations();

        const grid = el("restaurant-grid");
        const empty = el("restaurant-empty");

        grid.innerHTML = locations.map(createCard).join("");

        grid.hidden = locations.length === 0;
        empty.hidden = locations.length > 0;

        if (!locations.length) {

            const noLocations = getLocations().length === 0;

            empty.innerHTML = `

                <div class="restaurant-empty-icon">

                    <i data-lucide="${
                        noLocations ? "utensils" : "search"
                    }"></i>

                </div>

                <h3>

                    ${noLocations
                        ? "No restaurants yet"
                        : "No matching locations"}

                </h3>

                <p>

                    ${noLocations
                        ? "Add a restaurant to the Festival Map before creating a menu."
                        : "Try another search or change your filters."}

                </p>

                ${noLocations ? `

                    <button
                        type="button"
                        class="primary-button"
                        data-target="map"
                    >

                        <i data-lucide="map"></i>
                        Open Festival Map

                    </button>

                ` : ""}

            `;

        }

        icons();

    }

    // =====================================
    // INFORMATION MESSAGES
    // =====================================

    function showInfo(title, message, action = null) {

        el("restaurant-info-title").textContent = title;

        el("restaurant-info-message").textContent = message;

        const button = el("restaurant-info-action");

        button.hidden = !action;

        button.onclick = null;

        if (action) {

            button.textContent = action.label;

            button.onclick = () => {

                el("restaurant-info-modal").close();

                action.callback();

            };

        }

        el("restaurant-info-modal").showModal();

        icons();

    }

    // =====================================
    // ADD MENU LOGIC
    // =====================================

    function handleAddMenu(locationId = null) {

        const locations = getLocations();

        // CASE 1: NO RESTAURANTS

        if (!locations.length) {

            showInfo(

                "No restaurants",

                "There are no restaurant locations on the Festival Map. Add one before creating a menu.",

                {
                    label: "Open Festival Map",

                    callback: () => {

                        if (typeof requestNavigation === "function") {

                            requestNavigation("map");

                        } else {

                            window.location.hash = "map";

                        }

                    }
                }

            );

            return;

        }

        const missing = getMissingMenus();

        // CASE 2: ALL MENUS CONFIGURED

        if (!missing.length) {

            showInfo(

                "All menus are configured",

                "Every restaurant already has a menu. Use Edit menu to update products, prices or details."

            );

            return;

        }

        // CASE 3: LOCATIONS WITHOUT MENUS

        openEditor(locationId, false);

    }

    // =====================================
    // OPEN MENU EDITOR
    // =====================================

    function openEditor(locationId = null, editing = false) {

        const locations = getLocations();

        const location = locations.find(
            item => item.id === locationId
        );

        const existingMenu = menus.find(menu => menu.locationId === locationId) || null;
        const activeMenu = getMenu(locationId);

        if (editing && (!location || !activeMenu)) {

            notify("This menu is no longer available.");

            render();

            return;

        }

        editingLocationId = editing
            ? locationId
            : null;

        el("restaurant-modal-title").textContent = editing

            ? "Edit menu"

            : "Create menu";

        const select = el("restaurant-location-select");

        const options = editing

            ? [location]

            : getMissingMenus();

        select.replaceChildren();

        const placeholder = document.createElement("option");

        placeholder.value = "";
        placeholder.textContent = "Select restaurant";
        placeholder.disabled = true;

        select.appendChild(placeholder);

        options.forEach(item => {

            const option = document.createElement("option");

            option.value = item.id;

            option.textContent = `${item.name} — Restaurant`;

            select.appendChild(option);

        });

        select.value = options.some(
            item => item.id === locationId
        ) ? locationId : "";

        select.disabled = editing;

        el("restaurant-product-list").replaceChildren();

        clearError();

        if (existingMenu) {

            existingMenu.products.forEach(product => {
                addProduct(product);
            });

        } else {

            addProduct();

        }

        el("restaurant-menu-modal").showModal();

        icons();

    }

    // =====================================
    // ADD PRODUCT
    // =====================================

    function addProduct(product = null) {

        const row = document.createElement("div");

        row.className = "restaurant-product-editor";

        row.dataset.productId = product?.id || `new-${generateId()}`;

        const fieldId = generateId();

        row.innerHTML = `

            <div class="restaurant-product-header">

                <span class="restaurant-product-number">
                    Product
                </span>

                <button
                    type="button"
                    class="restaurant-remove-product"
                    aria-label="Remove product"
                >
                    <i data-lucide="trash-2"></i>
                </button>

            </div>

            <div class="restaurant-product-fields">

                <div class="restaurant-field">

                    <label for="product-name-${fieldId}">
                        Product name
                    </label>

                    <input
                        type="text"
                        id="product-name-${fieldId}"
                        class="product-name"
                        placeholder="e.g. Double cheeseburger"
                        maxlength="100"
                        required
                    >

                </div>

                <div class="restaurant-field">

                    <label for="product-price-${fieldId}">
                        Price
                    </label>

                    <input
                        type="number"
                        id="product-price-${fieldId}"
                        class="product-price"
                        placeholder="35.00"
                        min="0"
                        max="999999"
                        step="0.01"
                        inputmode="decimal"
                        required
                    >

                </div>

                <div class="restaurant-field">
                    <label for="product-currency-${fieldId}">Currency</label>
                    <select id="product-currency-${fieldId}" class="product-currency">
                        <option value="RON">RON</option><option value="EUR">EUR</option><option value="USD">USD</option>
                    </select>
                </div>

                <div class="restaurant-field">
                    <label for="product-category-${fieldId}">Category</label>
                    <input type="text" id="product-category-${fieldId}" class="product-category" maxlength="80" placeholder="Food, drink, dessert">
                </div>

                <div class="restaurant-field full-width">
                    <label for="product-image-${fieldId}">Image URL</label>
                    <input type="url" id="product-image-${fieldId}" class="product-image-url" maxlength="2048" placeholder="https://…">
                </div>

                <div class="restaurant-field full-width">

                    <label for="product-description-${fieldId}">
                        Product details
                    </label>

                    <textarea
                        id="product-description-${fieldId}"
                        class="product-description"
                        placeholder="Ingredients, portion size, allergens..."
                        maxlength="1000"
                    ></textarea>

                </div>

            </div>

            <label class="restaurant-availability">

                <input
                    type="checkbox"
                    class="product-available"
                    checked
                >

                Available for purchase

            </label>

        `;

        row.querySelector(".product-name").value =
            product?.name || "";

        row.querySelector(".product-price").value =
            product?.price ?? "";

        row.querySelector(".product-currency").value = product?.currency || "RON";
        row.querySelector(".product-category").value = product?.category || "";
        row.querySelector(".product-image-url").value = product?.imageUrl || "";

        row.querySelector(".product-description").value =
            product?.description || "";

        row.querySelector(".product-available").checked =
            product?.available ?? true;

        row.querySelector(".restaurant-remove-product")
            .addEventListener("click", () => {

                row.remove();

                updateProductNumbers();

            });

        el("restaurant-product-list").appendChild(row);

        updateProductNumbers();

        icons();

        return row;

    }

    function updateProductNumbers() {

        const rows = document.querySelectorAll(
            "#restaurant-product-list .restaurant-product-editor"
        );

        rows.forEach((row, index) => {

            row.querySelector(
                ".restaurant-product-number"
            ).textContent = `Product ${index + 1}`;

        });

        el("restaurant-editor-count").textContent =
            `${rows.length} products`;

    }

    // =====================================
    // FORM ERRORS
    // =====================================

    function showError(message) {

        const error = el("restaurant-form-error");

        error.textContent = message;

        error.hidden = false;

    }

    function clearError() {

        const error = el("restaurant-form-error");

        error.textContent = "";

        error.hidden = true;

    }

    // =====================================
    // SAVE MENU
    // =====================================

    async function saveMenu(event) {

        event.preventDefault();

        clearError();

        menus = loadMenus();

        const locationId = editingLocationId ||
            el("restaurant-location-select").value;

        const location = getLocations().find(
            item => item.id === locationId
        );

        if (!location) {

            showError(
                "Select a restaurant from the Festival Map."
            );

            return;

        }

        const existingMenu = menus.find(menu => menu.locationId === locationId) || null;
        const activeMenu = getMenu(locationId);

        if (!editingLocationId && activeMenu) {

            showError(
                "This location already has a menu. Close the editor and use Edit menu."
            );

            return;

        }

        if (editingLocationId && !activeMenu) {

            showError(
                "This menu was removed. Close the editor and create a new menu."
            );

            return;

        }

        const rows = Array.from(
            document.querySelectorAll(
                "#restaurant-product-list .restaurant-product-editor"
            )
        );

        if (!rows.length) {

            showError(
                "Add at least one product before saving the menu."
            );

            return;

        }

        const products = [];

        for (const row of rows) {

            const name = row.querySelector(
                ".product-name"
            ).value.trim();

            const priceInput = row.querySelector(
                ".product-price"
            );

            const price = priceInput.valueAsNumber;

            const description = row.querySelector(
                ".product-description"
            ).value.trim();

            const available = row.querySelector(
                ".product-available"
            ).checked;
            const currency = row.querySelector(".product-currency").value;
            const category = row.querySelector(".product-category").value.trim();
            const imageUrl = row.querySelector(".product-image-url").value.trim();

            if (!name || name.length > 100) {

                showError("Enter a valid name for every product.");

                return;

            }

            if (
                !Number.isFinite(price) ||
                price < 0 ||
                price > 999999 ||
                !priceInput.validity.valid
            ) {

                showError("Enter a valid price for every product.");

                return;

            }

            if (imageUrl && !/^https:\/\//i.test(imageUrl)) {
                showError("Product images must use a secure HTTPS URL.");
                return;
            }

            products.push({

                id: row.dataset.productId,

                name,

                price: Math.round(price * 100) / 100,

                description,

                available,
                currency,
                category,
                imageUrl

            });

        }

        const menu = {

            locationId,

            restaurantId: location.restaurant_id,

            enabled: true,

            products,

            createdAt: existingMenu?.createdAt || Date.now(),

            updatedAt: Date.now()

        };

        const nextMenus = [

            ...menus.filter(
                item => item.locationId !== locationId
            ),

            menu

        ];

        if (!await commitMenus(nextMenus)) {

            showError(
                "The menu could not be saved. Please try again."
            );

            return;

        }

        el("restaurant-menu-modal").close();

        editingLocationId = null;

        resetFilters();

        render();

        const message = existingMenu

            ? `Menu updated for ${location.name}.`

            : `Menu created for ${location.name}.`;

        activity(message);

        notify(message);

    }

    // =====================================
    // DELETE MENU
    // =====================================

    function deleteMenu(locationId) {

        const location = getLocations().find(
            item => item.id === locationId
        );

        if (!location) return;

        showInfo(

            "Delete menu?",

            `The menu for ${location.name} and all its products will be removed. The location will remain on the Festival Map.`,

            {

                label: "Delete menu",

                callback: async () => {

                    menus = loadMenus();

                    const current = menus.find(menu => menu.locationId === locationId);
                    if (!current) return;
                    const nextMenus = menus.map(menu => menu.locationId === locationId
                        ? { ...menu, enabled: false, products: [] }
                        : menu);

                    if (!await commitMenus(nextMenus)) return;

                    activity(
                        `Menu deleted for ${location.name}.`
                    );

                    notify("Menu deleted successfully.");

                    render();

                }

            }

        );

    }

    // =====================================
    // RESET FILTERS
    // =====================================

    function resetFilters() {

        activeFilter = "all";

        searchQuery = "";

        el("restaurant-search").value = "";

        section.querySelectorAll(
            ".restaurant-filter"
        ).forEach(button => {

            const active =
                button.dataset.restaurantFilter === "all";

            button.classList.toggle("active", active);

            button.setAttribute(
                "aria-pressed",
                String(active)
            );

        });

    }

    // =====================================
    // MAP SYNCHRONIZATION
    // =====================================

    async function syncLocations() {

        try { await loadApiMenus(); }
        catch (error) { notify(`Could not refresh restaurant menus: ${error.message}`); }

        // Menus belonging to removed or recategorized
        // locations are excluded from the visible list.

        if (initialized) {

            render();

        }

    }

    // =====================================
    // EVENT LISTENERS
    // =====================================

    function bindEvents() {

        el("restaurant-add-menu").addEventListener(
            "click",
            () => handleAddMenu()
        );

        el("restaurant-search").addEventListener(
            "input",
            event => {

                searchQuery =
                    event.target.value.trim().toLowerCase();

                render();

            }
        );

        section.querySelectorAll(
            ".restaurant-filter"
        ).forEach(button => {

            button.addEventListener("click", () => {

                activeFilter = button.dataset.restaurantFilter;

                section.querySelectorAll(
                    ".restaurant-filter"
                ).forEach(item => {

                    const active = item === button;

                    item.classList.toggle("active", active);

                    item.setAttribute(
                        "aria-pressed",
                        String(active)
                    );

                });

                render();

            });

        });

        el("restaurant-grid").addEventListener(
            "click",
            event => {

                const button = event.target.closest(
                    "[data-menu-action]"
                );

                if (!button) return;

                const id = button.dataset.locationId;

                const action = button.dataset.menuAction;

                if (action === "add") {
                    handleAddMenu(id);
                }

                if (action === "edit") {
                    openEditor(id, true);
                }

                if (action === "delete") {
                    deleteMenu(id);
                }

            }
        );

        el("restaurant-add-product").addEventListener(
            "click",
            () => {

                const row = addProduct();

                row.querySelector(".product-name").focus();

            }
        );

        el("restaurant-menu-form").addEventListener(
            "submit",
            saveMenu
        );

        el("restaurant-menu-form").addEventListener(
            "input",
            clearError
        );

        el("restaurant-close-modal").addEventListener(
            "click",
            () => el("restaurant-menu-modal").close()
        );

        el("restaurant-cancel-menu").addEventListener(
            "click",
            () => el("restaurant-menu-modal").close()
        );

        el("restaurant-close-info").addEventListener(
            "click",
            () => el("restaurant-info-modal").close()
        );

        el("restaurant-info-cancel").addEventListener(
            "click",
            () => el("restaurant-info-modal").close()
        );

        window.addEventListener(
            "festival:locations-changed",
            syncLocations
        );

        window.addEventListener("storage", event => {

            if (
                event.key === STORAGE_KEY ||
                event.key === "revolution_festival_locations_v1" ||
                event.key === null
            ) {

                menus = loadMenus();

                render();

            }

        });

    }

    // =====================================
    // PUBLIC MODULE API
    // =====================================

    async function init() {

        if (!initialized) {

            createInterface();

            bindEvents();

            initialized = true;

        }

        section.hidden = false;
        try {
            await FestivalMap.refreshLocations();
            await loadApiMenus();
            render();
        } catch (error) {
            menus = [];
            render();
            notify(`Could not load restaurants and menus: ${error.message}`);
        }

    }

    function deactivate() {

        if (!initialized) return;

        section.hidden = true;

        if (el("restaurant-menu-modal").open) {

            el("restaurant-menu-modal").close();

        }

        if (el("restaurant-info-modal").open) {

            el("restaurant-info-modal").close();

        }

    }

    return {

        init,

        deactivate,

        render,

        getMenus,

        getLocations

    };

})();
