
"use strict";

(() => {

    const Data = window.FestivalMapData;

    const timeFormatter = {format: time => new Intl.DateTimeFormat("en-GB", {
        timeZone: Data.timezone(), hour:"2-digit", minute:"2-digit"
    }).format(time)};
    const dateFormatter = {format: time => new Intl.DateTimeFormat("en-GB", {
        timeZone: Data.timezone(), day:"numeric",month:"short"
    }).format(time)};
    function escapeHTML(value) {

        return String(value ?? "")

            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");

    }

    function refreshIcons() {

        window.lucide?.createIcons();

    }

    /* =====================================
       RESTAURANT RATINGS
       ===================================== */

    function renderMenu(locationId) {

        const menu = Data.getRestaurantMenu(locationId);

        if (

            !menu ||

            !Array.isArray(menu.products) ||

            !menu.products.length

        ) {

            return `

                <div class="popup-empty">

                    <i data-lucide="utensils"></i>

                    <p>Menu not available yet.</p>

                </div>

            `;

        }

        const products = menu.products.filter(item =>

            item &&

            typeof item.name === "string" &&

            Number.isFinite(Number(item.price)) &&

            Number(item.price) >= 0

        );

        if (!products.length) {

            return `
                <div class="popup-empty">
                    No products available.
                </div>
            `;

        }

        return `

            <div class="popup-menu">

                ${products.map(product => {

                    const available =
                        product.available !== false;

                    return `

                        <div class="popup-menu-item
                            ${available ? "" : "sold-out"}">

                            <div class="popup-product-info">

                                <strong>

                                    ${escapeHTML(product.name)}

                                </strong>

                                ${product.description ? `

                                    <small>

                                        ${escapeHTML(
                                            product.description
                                        )}

                                    </small>

                                ` : ""}

                                ${!available ? `

                                    <span class="sold-out-label">

                                        Unavailable

                                    </span>

                                ` : ""}

                            </div>

                            <span class="popup-product-price">

                                ${escapeHTML(
                            new Intl.NumberFormat("ro-RO", {style:"currency", currency:product.currency}).format(
                                        Number(product.price)
                                    )
                                )}

                            </span>

                        </div>

                    `;

                }).join("")}

            </div>

        `;

    }

    /* =====================================
       RATING COMPONENT
       ===================================== */

    function renderRating() { return "<small>Ratings unavailable</small>"; }
    function renderRestaurant(location) {

        return `

            <section class="popup-section">

                ${renderRating(location.id)}

            </section>

            <section class="popup-section">

                <div class="popup-section-heading">

                    <i data-lucide="utensils"></i>

                    <h3>Menu</h3>

                </div>

                ${renderMenu(location.id)}

            </section>

        `;

    }

    /* =====================================
       STAGE SCHEDULE
       ===================================== */

    const getPerformanceStatus = performance => performance.liveStatus;
    function renderLivePerformance(performance) {

        if (!performance) {

            return `

                <div class="popup-empty">

                    <i data-lucide="music"></i>

                    <p>No artist performing right now.</p>

                </div>

            `;

        }

        const duration =
            performance.endAt - performance.startAt;

        const progress = Math.max(

            0,

            Math.min(

                100,

                (Data.now() - performance.startAt)
                / duration * 100

            )

        );

        return `

            <div class="popup-live-performance">

                <div class="popup-live-label">

                    <span></span>

                    LIVE NOW

                </div>

                <h3>

                    ${escapeHTML(
                        performance.artist.name
                    )}

                </h3>

                <p>

                    ${escapeHTML(
                        performance.artist.genre || ""
                    )}

                </p>

                <div class="popup-performance-progress">

                    <div style="width:${progress}%"></div>

                </div>

                <div class="popup-performance-times">

                    <span>

                        ${timeFormatter.format(
                            performance.startAt
                        )}

                    </span>

                    <span>

                        ${timeFormatter.format(
                            performance.endAt
                        )}

                    </span>

                </div>

            </div>

        `;

    }

    function renderStage(location) {

        const schedule =
            Data.getStageSchedule(location.id);

        const live = schedule.find(item =>

            getPerformanceStatus(item) === "live"

        );

        const next = schedule.find(item =>

            getPerformanceStatus(item) === "upcoming"

        );

        return `

            <section class="popup-section">

                ${renderLivePerformance(live)}

                ${next ? `

                    <div class="popup-next-performance">

                        <small>UP NEXT</small>

                        <strong>

                            ${escapeHTML(next.artist.name)}

                        </strong>

                        <span>

                            ${dateFormatter.format(next.startAt)}

                            ·

                            ${timeFormatter.format(next.startAt)}

                        </span>

                    </div>

                ` : ""}

            </section>

            <section class="popup-section">

                <div class="popup-section-heading">

                    <i data-lucide="calendar-clock"></i>

                    <h3>Stage schedule</h3>

                </div>

                ${schedule.length ? `

                    <div class="popup-schedule">

                        ${schedule.map(performance => {

                            const status =
                                getPerformanceStatus(
                                    performance
                                );

                            return `

                                <div class="popup-schedule-item
                                    ${status}">

                                    <div class="popup-schedule-time">

                                        <small>

                                            ${dateFormatter.format(
                                                performance.startAt
                                            )}

                                        </small>

                                        <strong>

                                            ${timeFormatter.format(
                                                performance.startAt
                                            )}

                                        </strong>

                                        <small>

                                            ${timeFormatter.format(
                                                performance.endAt
                                            )}

                                        </small>

                                    </div>

                                    <div class="popup-schedule-artist">

                                        <strong>

                                            ${escapeHTML(
                                                performance.artist.name
                                            )}

                                        </strong>

                                        <small>

                                            ${escapeHTML(
                                                performance.artist.genre || ""
                                            )}

                                        </small>

                                        <span class="popup-schedule-status">

                                            ${status === "live"
                                                ? "Live now"
                                                : status === "finished"
                                                    ? "Finished"
                                                    : "Upcoming"}

                                        </span>

                                    </div>

                                </div>

                            `;

                        }).join("")}

                    </div>

                ` : `

                    <div class="popup-empty">

                        No performances scheduled.

                    </div>

                `}

            </section>

        `;

    }

    /* =====================================
       EXISTING MAP INTEGRATION
       ===================================== */

    let currentLocationId = null;

    let observer = null;

    let refreshTimer = null;

    function getSelectedLocation() {

        const id = document.getElementById("location-details-content")?.dataset.locationId;
        if (!id) {
            return null;
        }

        return Data.getLocations().find(

            item => item.id === id

        ) || null;

    }

    async function enhanceDetails(force = false) {

        const panel = document.getElementById(

            "location-details"

        );

        const content = document.getElementById(

            "location-details-content"

        );

        if (!panel || !content || panel.hidden) {

            currentLocationId = null;

            return;

        }

        const location = getSelectedLocation();

        if (!location) {
            return;
        }

        let extension = content.querySelector(

            "#map-popup-extension"

        );

        if (

            !force &&

            extension &&

            currentLocationId === location.id

        ) {

            return;

        }

        currentLocationId = location.id;

        if (!extension) {

            extension = document.createElement("div");

            extension.id = "map-popup-extension";

            const centerButton = content.querySelector(

                "#center-location"

            );

            if (centerButton) {

                content.insertBefore(

                    extension,

                    centerButton

                );

            } else {

                content.appendChild(extension);

            }

        }

        if (location.category === "restaurant") {
            extension.textContent = "Loading menu…";
            try {
                await Data.loadMenu(location);
                if (currentLocationId !== location.id || !extension.isConnected) return;
                extension.innerHTML = renderRestaurant(location);
            } catch (error) { extension.textContent = error.message; }

        } else if (location.category === "stage") {

            extension.innerHTML =
                renderStage(location);

        } else {

            extension.innerHTML = "";

        }

        refreshIcons();

    }

    function initialize() {

        if (!Data) {

            console.error(

                "[MAP POPUPS] map-data.js is missing."

            );

            return;

        }

        const panel = document.getElementById(

            "location-details"

        );

        const content = document.getElementById(

            "location-details-content"

        );

        if (!panel || !content) {
            return;
        }

        observer = new MutationObserver(() => {

            enhanceDetails();

        });

        observer.observe(panel, {

            attributes: true,

            attributeFilter: ["hidden"]

        });

        observer.observe(content, {

            childList: true

        });

        refreshTimer = setInterval(() => {

            const location = getSelectedLocation();

            if (location?.category === "stage") {

                enhanceDetails(true);

            }

        }, 15000);

        window.addEventListener("pagehide", () => {

            clearInterval(refreshTimer);

        });

        enhanceDetails();

        console.log("[MAP POPUPS] Ready.");

    }

    window.RevMapPopups = Object.freeze({

        refresh() {

            enhanceDetails(true);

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
