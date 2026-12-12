
"use strict";

const Settings = (() => {

    const STORAGE_KEY = "revolution_settings_v1";

    const FEATURES = [

        {
            key: "map",
            name: "Festival Map",
            description: "Interactive festival map and locations.",
            icon: "map"
        },

        {
            key: "friends",
            name: "Friends",
            description: "Friend requests and social features.",
            icon: "users"
        },

        {
            key: "liveLocation",
            name: "Live Location",
            description: "Optional location sharing between friends.",
            icon: "map-pin"
        },

        {
            key: "feed",
            name: "Community Feed",
            description: "Festival photos, posts and likes.",
            icon: "images"
        },

        {
            key: "badges",
            name: "Badges",
            description: "Achievements and festival rewards.",
            icon: "award"
        },

        {
            key: "games",
            name: "REV Arcade",
            description: "Mini-games and competitive highscores.",
            icon: "gamepad-2"
        },

        {
            key: "ai",
            name: "AI Assistant",
            description: "AI-powered festival information.",
            icon: "bot"
        },

        {
            key: "notifications",
            name: "Notifications",
            description: "Announcements and festival reminders.",
            icon: "bell"
        },

        {
            key: "feedback",
            name: "Artist Feedback",
            description: "Artist ratings and performance reviews.",
            icon: "star"
        }

    ];

    const APPLICATION_OPTIONS = [

        {
            key: "registration",
            name: "Registration",
            description: "Allow new participant accounts.",
            icon: "user-plus"
        },

        {
            key: "maintenance",
            name: "Maintenance Mode",
            description: "Temporarily restrict participant access.",
            icon: "wrench"
        },

        {
            key: "photoUploads",
            name: "Photo Uploads",
            description: "Allow participants to upload photos.",
            icon: "camera"
        },

        {
            key: "leaderboards",
            name: "Leaderboards",
            description: "Enable competitive game rankings.",
            icon: "trophy"
        },

        {
            key: "photoModeration",
            name: "Photo Moderation",
            description: "Require approval before photos become public.",
            icon: "shield-check"
        }

    ];

    const TABS = [

        {
            key: "festival",
            label: "Festival",
            icon: "music"
        },

        {
            key: "features",
            label: "Features",
            icon: "sliders-horizontal"
        },

        {
            key: "application",
            label: "Application",
            icon: "smartphone"
        },

        {
            key: "contacts",
            label: "Emergency & Contact",
            icon: "phone"
        },

        {
            key: "data",
            label: "Data Management",
            icon: "database"
        },

        {
            key: "account",
            label: "Admin Account",
            icon: "shield"
        }

    ];

    function getDefaults() {

        return {

            festival: {

                name: "REVOLUTION",

                description: "",

                location: "",

                startAt: "",

                endAt: "",

                timezone: "Europe/Bucharest",

                status: "upcoming",

                logo: ""

            },

            features: Object.fromEntries(

                FEATURES.map(feature => [

                    feature.key,

                    feature.key !== "liveLocation"

                ])

            ),

            application: {

                registration: true,

                maintenance: false,

                photoUploads: true,

                leaderboards: true,

                photoModeration: true,

                maintenanceMessage:
                    "REVOLUTION is temporarily under maintenance."

            },

            contacts: {

                organizer: "",

                security: "",

                medical: "",

                emergency: "112",

                email: "",

                instructions: ""

            },

            account: {

                displayName: "Administrator"

            },

            updatedAt: null

        };

    }

    let settings = getDefaults();

    let section = null;

    let activeTab = "festival";

    let selectedLogo = "";

    let logoRequestId = 0;

    let processingLogo = false;

    // =====================================
    // HELPERS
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

        return String(value ?? "")

            .replace(/&/g, "&amp;")

            .replace(/</g, "&lt;")

            .replace(/>/g, "&gt;")

            .replace(/"/g, "&quot;")

            .replace(/'/g, "&#039;");

    }

    function clone(value) {

        return JSON.parse(JSON.stringify(value));

    }

    function isValidLogo(value) {

        return typeof value === "string" &&

            /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/
                .test(value);

    }

    // =====================================
    // STORAGE
    // =====================================

    function loadSettings(saved = {}) {

        const defaults = getDefaults();

        if (!saved || typeof saved !== "object") return defaults;

        const result = clone(defaults);

            for (const group of [

                "festival",

                "features",

                "application",

                "contacts",

                "account"

            ]) {

                for (const key of Object.keys(defaults[group])) {

                    const value = saved[group]?.[key];

                    if (

                        typeof value ===

                        typeof defaults[group][key]

                    ) {

                        result[group][key] = value;

                    }

                }

            }

            if (!isValidLogo(result.festival.logo)) {

                result.festival.logo = "";

            }

            if (![

                "upcoming",

                "live",

                "ended"

            ].includes(result.festival.status)) {

                result.festival.status = "upcoming";

            }

            result.festival.timezone = "Europe/Bucharest";

            result.updatedAt = Number.isFinite(saved.updatedAt)

                ? saved.updatedAt

                : null;

        return result;

    }

    function getSettings() {

        return clone(settings);

    }

    function getPublicSettings() {

        const current = getSettings();

        return {

            festival: current.festival,

            features: current.features,

            application: current.application,

            contacts: current.contacts

        };

    }

    function isFeatureEnabled(key) {

        return getSettings().features[key] === true;

    }

    async function commitSettings(nextSettings) {

        try {

            nextSettings.updatedAt = Date.now();
            await window.HackstageAPI.put("/api/v1/admin/settings/festival_config", { value: nextSettings });
            settings = nextSettings;
            window.dispatchEvent(new CustomEvent("festival:settings-changed", { detail: getPublicSettings() }));
            updateLastSaved();
            return true;

        } catch (error) {

            console.error(error);
            showError(`Could not save settings: ${error.message}`);
            return false;

        }
    }

    // =====================================
    // UI HELPERS
    // =====================================

    function createToggleRow(option, group) {

        return `

            <div class="settings-feature-row">

                <div class="settings-feature-icon">

                    <i data-lucide="${option.icon}"></i>

                </div>

                <div class="settings-feature-info">

                    <h4>${option.name}</h4>

                    <p>${option.description}</p>

                </div>

                <label class="settings-switch">

                    <input

                        type="checkbox"

                        data-settings-group="${group}"

                        data-settings-key="${option.key}"

                        aria-label="${option.name}"

                    >

                    <span class="settings-switch-track"></span>

                </label>

            </div>

        `;

    }

    function createField(

        id,

        label,

        type = "text",

        placeholder = "",

        full = false,

        maxLength = 200

    ) {

        return `

            <div class="settings-field ${full ? "full" : ""}">

                <label for="${id}">${label}</label>

                <input

                    id="${id}"

                    type="${type}"

                    placeholder="${escapeHTML(placeholder)}"

                    maxlength="${maxLength}"

                >

            </div>

        `;

    }

    function createTextarea(id, label, placeholder) {

        return `

            <div class="settings-field full">

                <label for="${id}">${label}</label>

                <textarea

                    id="${id}"

                    maxlength="1500"

                    placeholder="${escapeHTML(placeholder)}"

                ></textarea>

            </div>

        `;

    }

    // =====================================
    // CREATE INTERFACE
    // =====================================

    function createSection() {

        section = document.createElement("section");

        section.id = "settings-content";

        section.hidden = true;

        section.innerHTML = `

            <div class="settings-banner">

                <div class="settings-banner-info">

                    <div class="settings-banner-icon">

                        <i data-lucide="settings"></i>

                    </div>

                    <div>

                        <h2>Festival configuration</h2>

                        <p id="settings-last-saved">

                            Manage your festival environment.

                        </p>

                    </div>

                </div>

                <button

                    class="primary-button"

                    id="settings-save"

                    type="submit"

                    form="settings-form"

                >

                    <i data-lucide="save"></i>

                    Save changes

                </button>

            </div>

            <div

                class="settings-tabs"

                role="tablist"

                aria-label="Settings categories"

            >

                ${TABS.map(tab => `

                    <button

                        class="settings-tab"

                        id="settings-tab-${tab.key}"

                        data-settings-tab="${tab.key}"

                        type="button"

                        role="tab"

                        aria-controls="settings-panel-${tab.key}"

                        aria-selected="false"

                    >

                        <i data-lucide="${tab.icon}"></i>

                        ${tab.label}

                    </button>

                `).join("")}

            </div>

            <div

                class="settings-error"

                id="settings-error"

                role="alert"

                hidden

            ></div>

            <form id="settings-form" novalidate>

                <!-- FESTIVAL -->

                <div

                    id="settings-panel-festival"

                    data-settings-panel="festival"

                    role="tabpanel"

                    aria-labelledby="settings-tab-festival"

                >

                    <article class="settings-panel">

                        <div class="settings-panel-header">

                            <h3>Festival information</h3>

                            <p>

                                General information displayed

                                throughout the participant application.

                            </p>

                        </div>

                        <div class="settings-panel-body">

                            <div class="settings-logo-row">

                                <div

                                    class="settings-logo-preview"

                                    id="settings-logo-preview"

                                >

                                    <i data-lucide="audio-lines"></i>

                                </div>

                                <div class="settings-logo-actions">

                                    <input

                                        id="settings-logo-input"

                                        type="file"

                                        accept="image/png,image/jpeg,image/webp"

                                        hidden

                                    >

                                    <button

                                        class="secondary-button"

                                        id="settings-upload-logo"

                                        type="button"

                                    >

                                        <i data-lucide="upload"></i>

                                        Upload logo

                                    </button>

                                    <button

                                        class="text-button"

                                        id="settings-remove-logo"

                                        type="button"

                                    >

                                        Remove logo

                                    </button>

                                    <p>

                                        PNG, JPEG or WEBP. Max 5 MB.

                                    </p>

                                </div>

                            </div>

                            <div class="settings-form-grid">

                                ${createField(

                                    "settings-festival-name",

                                    "Festival name",

                                    "text",

                                    "REVOLUTION",

                                    false,

                                    80

                                )}

                                ${createField(

                                    "settings-location",

                                    "Festival location",

                                    "text",

                                    "City, venue"

                                )}

                                ${createField(

                                    "settings-start",

                                    "Start date and time",

                                    "datetime-local"

                                )}

                                ${createField(

                                    "settings-end",

                                    "End date and time",

                                    "datetime-local"

                                )}

                                <div class="settings-field">

                                    <label for="settings-status">

                                        Festival status

                                    </label>

                                    <select id="settings-status">

                                        <option value="upcoming">

                                            Upcoming

                                        </option>

                                        <option value="live">

                                            Live

                                        </option>

                                        <option value="ended">

                                            Ended

                                        </option>

                                    </select>

                                </div>

                                <div class="settings-field">

                                    <label for="settings-timezone">

                                        Festival timezone

                                    </label>

                                    <input

                                        id="settings-timezone"

                                        value="Europe/Bucharest"

                                        readonly

                                    >

                                </div>

                                ${createTextarea(

                                    "settings-description",

                                    "Festival description",

                                    "Describe your festival..."

                                )}

                            </div>

                        </div>

                    </article>

                </div>

                <!-- FEATURES -->

                <div

                    id="settings-panel-features"

                    data-settings-panel="features"

                    role="tabpanel"

                    aria-labelledby="settings-tab-features"

                    hidden

                >

                    <div class="settings-notice">

                        <i data-lucide="info"></i>

                        <span>

                            Feature preferences are saved locally.

                            The participant application must enforce

                            these settings when connected.

                        </span>

                    </div>

                    <article class="settings-panel">

                        <div class="settings-panel-header">

                            <h3>Feature management</h3>

                            <p id="settings-feature-count"></p>

                        </div>

                        ${FEATURES.map(feature =>

                            createToggleRow(feature, "features")

                        ).join("")}

                    </article>

                </div>

                <!-- APPLICATION -->

                <div

                    id="settings-panel-application"

                    data-settings-panel="application"

                    role="tabpanel"

                    aria-labelledby="settings-tab-application"

                    hidden

                >

                    <article class="settings-panel">

                        <div class="settings-panel-header">

                            <h3>Application controls</h3>

                            <p>

                                Configure the participant experience.

                            </p>

                        </div>

                        ${APPLICATION_OPTIONS.map(option =>

                            createToggleRow(option, "application")

                        ).join("")}

                    </article>

                    <article class="settings-panel">

                        <div class="settings-panel-header">

                            <h3>Maintenance message</h3>

                            <p>

                                Message shown when maintenance

                                mode is enabled.

                            </p>

                        </div>

                        <div class="settings-panel-body">

                            ${createTextarea(

                                "settings-maintenance-message",

                                "Message",

                                "The application is under maintenance."

                            )}

                        </div>

                    </article>

                </div>

                <!-- CONTACTS -->

                <div

                    id="settings-panel-contacts"

                    data-settings-panel="contacts"

                    role="tabpanel"

                    aria-labelledby="settings-tab-contacts"

                    hidden

                >

                    <article class="settings-panel">

                        <div class="settings-panel-header">

                            <h3>Emergency and support contacts</h3>

                            <p>

                                Contact information available

                                to festival participants.

                            </p>

                        </div>

                        <div class="settings-panel-body">

                            <div class="settings-form-grid">

                                ${createField(

                                    "settings-organizer",

                                    "Festival organizer",

                                    "tel",

                                    "+40..."

                                )}

                                ${createField(

                                    "settings-security",

                                    "Security contact",

                                    "tel",

                                    "+40..."

                                )}

                                ${createField(

                                    "settings-medical",

                                    "Medical assistance",

                                    "tel",

                                    "+40..."

                                )}

                                ${createField(

                                    "settings-emergency",

                                    "Emergency services",

                                    "tel",

                                    "112"

                                )}

                                ${createField(

                                    "settings-email",

                                    "Support email",

                                    "email",

                                    "support@example.com",

                                    true

                                )}

                                ${createTextarea(

                                    "settings-instructions",

                                    "Emergency instructions",

                                    "Information for participants..."

                                )}

                            </div>

                        </div>

                    </article>

                </div>

                <!-- DATA -->

                <div

                    id="settings-panel-data"

                    data-settings-panel="data"

                    role="tabpanel"

                    aria-labelledby="settings-tab-data"

                    hidden

                >

                    <article class="settings-panel">

                        <div class="settings-panel-header">

                            <h3>Export festival data</h3>

                            <p>

                                Export locally stored festival

                                configuration as JSON.

                            </p>

                        </div>

                        ${createDataRow(

                            "Festival schedule",

                            "Artists and scheduled performances.",

                            "schedule"

                        )}

                        ${createDataRow(

                            "Locations and menus",

                            "Map locations, restaurants and products.",

                            "locations"

                        )}

                        ${createDataRow(

                            "Announcements and badges",

                            "Festival messages and achievement definitions.",

                            "community"

                        )}

                        ${createDataRow(

                            "Festival configuration backup",

                            "All supported configuration modules. Excludes participant accounts and photos.",

                            "backup"

                        )}

                    </article>

                    <div class="settings-notice">

                        <i data-lucide="shield-alert"></i>

                        <span>

                            Exported files may contain unpublished

                            announcements and secret badge codes.

                            Keep backups private.

                        </span>

                    </div>

                    <article

                        class="settings-panel settings-danger-panel"

                    >

                        <div class="settings-panel-header">

                            <h3>Reset settings</h3>

                            <p>

                                Restore default application preferences.

                            </p>

                        </div>

                        <div class="settings-data-row">

                            <div class="settings-data-info">

                                <h4>Restore defaults</h4>

                                <p>

                                    Does not delete artists, locations,

                                    menus, participants or other modules.

                                </p>

                            </div>

                            <button

                                class="settings-danger-button"

                                id="settings-reset"

                                type="button"

                            >

                                <i data-lucide="rotate-ccw"></i>

                                Reset settings

                            </button>

                        </div>

                    </article>

                </div>

                <!-- ACCOUNT -->

                <div

                    id="settings-panel-account"

                    data-settings-panel="account"

                    role="tabpanel"

                    aria-labelledby="settings-tab-account"

                    hidden

                >

                    <article class="settings-panel">

                        <div class="settings-panel-header">

                            <h3>Administrator profile</h3>

                            <p>Manage your local display preferences.</p>

                        </div>

                        <div class="settings-panel-body">

                            <div class="settings-admin-profile">

                                <div class="settings-admin-avatar">

                                    <i data-lucide="shield"></i>

                                </div>

                                <div>

                                    <h3 id="settings-admin-preview">

                                        Administrator

                                    </h3>

                                    <p>Admin Console</p>

                                </div>

                            </div>

                            <div class="settings-form-grid">

                                ${createField(

                                    "settings-admin-name",

                                    "Display name",

                                    "text",

                                    "Administrator",

                                    true,

                                    80

                                )}

                            </div>

                        </div>

                    </article>

                    <article class="settings-panel">

                        <div class="settings-panel-header">

                            <h3>Account security</h3>

                            <p>

                                Authentication and session management.

                            </p>

                        </div>

                        <div class="settings-panel-body">

                            <div class="settings-notice">

                                <i data-lucide="lock"></i>

                                <span>

                                    Password changes, secure sessions

                                    and account permissions require

                                    the Bun authentication backend.

                                    Under development.

                                </span>

                            </div>

                        </div>

                    </article>

                </div>

            </form>

        `;

        const placeholder = el("module-content");

        if (placeholder) {

            placeholder.before(section);

        } else {

            document.querySelector(".main-content")

                .appendChild(section);

        }

    }

    function createDataRow(title, description, key) {

        return `

            <div class="settings-data-row">

                <div class="settings-data-info">

                    <h4>${title}</h4>

                    <p>${description}</p>

                </div>

                <button

                    class="secondary-button"

                    data-settings-export="${key}"

                    type="button"

                >

                    <i data-lucide="download"></i>

                    Export JSON

                </button>

            </div>

        `;

    }

    // =====================================
    // TAB NAVIGATION
    // =====================================

    function selectTab(key) {

        if (!TABS.some(tab => tab.key === key)) {

            return;

        }

        activeTab = key;

        section.querySelectorAll(

            "[data-settings-tab]"

        ).forEach(button => {

            const active =

                button.dataset.settingsTab === key;

            button.classList.toggle("active", active);

            button.setAttribute(

                "aria-selected",

                String(active)

            );

            button.tabIndex = active ? 0 : -1;

        });

        section.querySelectorAll(

            "[data-settings-panel]"

        ).forEach(panel => {

            panel.hidden =

                panel.dataset.settingsPanel !== key;

        });

        icons();

    }

    // =====================================
    // RENDER SETTINGS
    // =====================================

    function renderSettings() {

        if (!section) return;

        const festival = settings.festival;

        el("settings-festival-name").value = festival.name;

        el("settings-description").value = festival.description;

        el("settings-location").value = festival.location;

        el("settings-start").value = festival.startAt;

        el("settings-end").value = festival.endAt;

        el("settings-status").value = festival.status;

        el("settings-timezone").value = festival.timezone;

        selectedLogo = festival.logo;

        updateLogoPreview();

        section.querySelectorAll(

            "[data-settings-group][data-settings-key]"

        ).forEach(input => {

            const group = input.dataset.settingsGroup;

            const key = input.dataset.settingsKey;

            input.checked = settings[group][key] === true;

        });

        el("settings-maintenance-message").value =

            settings.application.maintenanceMessage;

        el("settings-organizer").value =

            settings.contacts.organizer;

        el("settings-security").value =

            settings.contacts.security;

        el("settings-medical").value =

            settings.contacts.medical;

        el("settings-emergency").value =

            settings.contacts.emergency;

        el("settings-email").value =

            settings.contacts.email;

        el("settings-instructions").value =

            settings.contacts.instructions;

        el("settings-admin-name").value =

            settings.account.displayName;

        el("settings-admin-preview").textContent =

            settings.account.displayName;

        updateFeatureCount();

        updateLastSaved();

        selectTab(activeTab);

        clearError();

        icons();

    }

    function updateFeatureCount() {

        if (!section) return;

        const count = section.querySelectorAll(

            '[data-settings-group="features"]:checked'

        ).length;

        el("settings-feature-count").textContent =

            `${count} of ${FEATURES.length} features enabled`;

    }

    function updateLastSaved() {

        if (!section) return;

        const element = el("settings-last-saved");

        if (!settings.updatedAt) {

            element.textContent =

                "Manage your festival environment.";

            return;

        }

        const formatted = new Intl.DateTimeFormat(

            "en-GB",

            {

                dateStyle: "medium",

                timeStyle: "short",

                timeZone: "Europe/Bucharest"

            }

        ).format(new Date(settings.updatedAt));

        element.textContent = `Last saved: ${formatted}`;

    }

    function showError(message) {

        if (!section) return;

        const error = el("settings-error");

        error.textContent = message;

        error.hidden = false;

        error.scrollIntoView({

            behavior: "smooth",

            block: "nearest"

        });

    }

    function clearError() {

        if (!section) return;

        el("settings-error").hidden = true;

        el("settings-error").textContent = "";

    }

    // =====================================
    // LOGO MANAGEMENT
    // =====================================

    function updateLogoPreview() {

        const preview = el("settings-logo-preview");

        preview.replaceChildren();

        if (isValidLogo(selectedLogo)) {

            const image = document.createElement("img");

            image.src = selectedLogo;

            image.alt = "Festival logo";

            preview.appendChild(image);

        } else {

            const icon = document.createElement("i");

            icon.dataset.lucide = "audio-lines";

            preview.appendChild(icon);

        }

        el("settings-remove-logo").hidden = !selectedLogo;

        icons();

    }

    function processLogo(file) {

        return new Promise((resolve, reject) => {

            if (![

                "image/jpeg",

                "image/png",

                "image/webp"

            ].includes(file.type)) {

                reject(new Error("Unsupported image format."));

                return;

            }

            if (file.size > 5 * 1024 * 1024) {

                reject(new Error("Logo must be smaller than 5 MB."));

                return;

            }

            const url = URL.createObjectURL(file);

            const image = new Image();

            image.onload = () => {

                try {

                    const scale = Math.min(

                        1,

                        512 / Math.max(

                            image.naturalWidth,

                            image.naturalHeight

                        )

                    );

                    const canvas = document.createElement("canvas");

                    canvas.width = Math.max(

                        1,

                        Math.round(image.naturalWidth * scale)

                    );

                    canvas.height = Math.max(

                        1,

                        Math.round(image.naturalHeight * scale)

                    );

                    const context = canvas.getContext("2d");

                    if (!context) {

                        throw new Error("Image processing unavailable.");

                    }

                    context.drawImage(

                        image,

                        0,

                        0,

                        canvas.width,

                        canvas.height

                    );

                    const result = canvas.toDataURL(

                        "image/webp",

                        0.85

                    );

                    if (!isValidLogo(result)) {

                        throw new Error("Could not process logo.");

                    }

                    resolve(result);

                } catch (error) {

                    reject(error);

                } finally {

                    URL.revokeObjectURL(url);

                }

            };

            image.onerror = () => {

                URL.revokeObjectURL(url);

                reject(new Error("Could not read image."));

            };

            image.src = url;

        });

    }

    async function handleLogoUpload(event) {

        const file = event.target.files?.[0];

        if (!file) return;

        const requestId = ++logoRequestId;

        processingLogo = true;

        el("settings-save").disabled = true;

        clearError();

        try {

            const result = await processLogo(file);

            if (requestId !== logoRequestId) return;

            selectedLogo = result;

            updateLogoPreview();

        } catch (error) {

            if (requestId === logoRequestId) {

                showError(error.message);

            }

        } finally {

            if (requestId === logoRequestId) {

                processingLogo = false;

                el("settings-save").disabled = false;

                event.target.value = "";

            }

        }

    }

    // =====================================
    // SAVE SETTINGS
    // =====================================

    async function saveSettings(event) {

        event.preventDefault();

        if (processingLogo) return;

        clearError();

        const next = getSettings();

        const name = el("settings-festival-name")

            .value.trim();

        const start = el("settings-start").value;

        const end = el("settings-end").value;

        if (!name || name.length > 80) {

            selectTab("festival");

            showError("Enter a valid festival name.");

            return;

        }

        if (Boolean(start) !== Boolean(end)) {

            selectTab("festival");

            showError("Enter both festival dates or leave both empty.");

            return;

        }

        if (start && end && end <= start) {

            selectTab("festival");

            showError("The end date must be after the start date.");

            return;

        }

        const email = el("settings-email");

        if (!email.checkValidity()) {

            selectTab("contacts");

            showError("Enter a valid support email.");

            return;

        }

        const adminName = el("settings-admin-name")

            .value.trim();

        if (!adminName || adminName.length > 80) {

            selectTab("account");

            showError("Enter a valid administrator display name.");

            return;

        }

        next.festival = {

            name,

            description:

                el("settings-description").value.trim(),

            location:

                el("settings-location").value.trim(),

            startAt: start,

            endAt: end,

            timezone: "Europe/Bucharest",

            status: el("settings-status").value,

            logo: selectedLogo

        };

        section.querySelectorAll(

            "[data-settings-group][data-settings-key]"

        ).forEach(input => {

            const group = input.dataset.settingsGroup;

            const key = input.dataset.settingsKey;

            next[group][key] = input.checked;

        });

        next.application.maintenanceMessage =

            el("settings-maintenance-message")

                .value.trim();

        if (

            next.application.maintenance &&

            !next.application.maintenanceMessage

        ) {

            selectTab("application");

            showError("Enter a maintenance message.");

            return;

        }

        next.contacts = {

            organizer:

                el("settings-organizer").value.trim(),

            security:

                el("settings-security").value.trim(),

            medical:

                el("settings-medical").value.trim(),

            emergency:

                el("settings-emergency").value.trim(),

            email: email.value.trim(),

            instructions:

                el("settings-instructions").value.trim()

        };

        next.account.displayName = adminName;

        el("settings-save").disabled = true;
        if (!await commitSettings(next)) {
            el("settings-save").disabled = false;
            return;
        }
        el("settings-save").disabled = false;

        el("settings-admin-preview").textContent = adminName;

        activity("Updated festival settings");

        notify("Settings saved successfully.");

    }

    // =====================================
    // EXPORT DATA
    // =====================================

    function downloadJSON(filename, data) {

        const blob = new Blob(

            [JSON.stringify(data, null, 2)],

            {

                type: "application/json"

            }

        );

        const url = URL.createObjectURL(blob);

        const link = document.createElement("a");

        link.href = url;

        link.download = filename;

        document.body.appendChild(link);

        link.click();

        link.remove();

        setTimeout(() => {

            URL.revokeObjectURL(url);

        }, 1000);

    }

    async function exportData(type) {

        try {

            const groups = {

                schedule: [

                    "artists",

                    "schedule"

                ],

                locations: [

                    "locations",

                    "restaurants",

                    "menus"

                ],

                community: [

                    "announcements",

                    "badges"

                ],

                backup: [

                    "artists",

                    "schedule",

                    "locations",

                    "restaurants",

                    "menus",

                    "announcements",

                    "badges",

                    "settings"

                ]

            };

            if (!Object.hasOwn(groups, type)) {

                return;

            }

            const data = {};

            const selected = new Set(groups[type]);

            const requests = {

                artists: () => window.HackstageAPI.getAll("/api/v1/admin/artists"),

                schedule: () => window.HackstageAPI.getAll("/api/v1/admin/schedule/events"),

                locations: () => window.HackstageAPI.getAll("/api/v1/locations"),

                restaurants: () => window.HackstageAPI.getAll("/api/v1/restaurants"),

                announcements: () => window.HackstageAPI.getAll("/api/v1/admin/notifications"),

                badges: () => window.HackstageAPI.getAll("/api/v1/admin/badges"),

                settings: () => window.HackstageAPI.get("/api/v1/admin/settings")

            };

            const ordinaryKeys = groups[type].filter(key => key !== "menus");

            await Promise.all(ordinaryKeys.map(async key => {

                data[key] = await requests[key]();

            }));

            if (selected.has("menus")) {

                const restaurants = selected.has("restaurants")

                    ? data.restaurants

                    : await requests.restaurants();

                const menus = await Promise.all(restaurants.map(async restaurant => {

                    const items = await window.HackstageAPI.getAll(

                        `/api/v1/restaurants/${encodeURIComponent(restaurant.id)}/menu`

                    );

                    return [restaurant.id, items];

                }));

                data.menus = Object.fromEntries(menus);

            }

            const exportedAt = new Date().toISOString();

            downloadJSON(

                `revolution-${type}-${exportedAt.slice(0, 10)}.json`,

                {

                    application: "REVOLUTION",

                    version: 1,

                    exportedAt,

                    data

                }

            );

            activity(`Exported festival data: ${type}`);

            notify("Export generated.");

        } catch (error) {

            console.error(error);

            showError("Could not export festival data.");

        }

    }

    // =====================================
    // RESET SETTINGS
    // =====================================

    async function resetSettings() {

        const confirmed = window.confirm(

            "Restore all settings to their defaults? " +

            "Other festival modules will not be deleted."

        );

        if (!confirmed) return;

        logoRequestId++;

        processingLogo = false;

        el("settings-save").disabled = false;

        el("settings-logo-input").value = "";

        const defaults = getDefaults();

        if (!await commitSettings(defaults)) return;

        renderSettings();

        activity("Restored default festival settings");

        notify("Settings restored.");

    }

    // =====================================
    // EVENTS
    // =====================================

    function bindEvents() {

        section.querySelectorAll(

            "[data-settings-tab]"

        ).forEach(button => {

            button.addEventListener("click", () => {

                selectTab(button.dataset.settingsTab);

            });

            button.addEventListener("keydown", event => {

                const keys = [

                    "ArrowLeft",

                    "ArrowRight",

                    "Home",

                    "End"

                ];

                if (!keys.includes(event.key)) return;

                event.preventDefault();

                const current = TABS.findIndex(

                    tab => tab.key === activeTab

                );

                let next = current;

                if (event.key === "ArrowRight") {

                    next = (current + 1) % TABS.length;

                }

                if (event.key === "ArrowLeft") {

                    next = (current - 1 + TABS.length) % TABS.length;

                }

                if (event.key === "Home") {

                    next = 0;

                }

                if (event.key === "End") {

                    next = TABS.length - 1;

                }

                selectTab(TABS[next].key);

                el(`settings-tab-${TABS[next].key}`).focus();

            });

        });

        el("settings-form").addEventListener(

            "submit",

            saveSettings

        );

        el("settings-form").addEventListener(

            "input",

            clearError

        );

        section.querySelectorAll(

            '[data-settings-group="features"]'

        ).forEach(input => {

            input.addEventListener(

                "change",

                updateFeatureCount

            );

        });

        el("settings-upload-logo").addEventListener(

            "click",

            () => el("settings-logo-input").click()

        );

        el("settings-logo-input").addEventListener(

            "change",

            handleLogoUpload

        );

        el("settings-remove-logo").addEventListener(

            "click",

            () => {

                logoRequestId++;

                processingLogo = false;

                el("settings-save").disabled = false;

                el("settings-logo-input").value = "";

                selectedLogo = "";

                updateLogoPreview();

            }

        );

        el("settings-admin-name").addEventListener(

            "input",

            event => {

                el("settings-admin-preview").textContent =

                    event.target.value.trim() ||

                    "Administrator";

            }

        );

        section.querySelectorAll(

            "[data-settings-export]"

        ).forEach(button => {

            button.addEventListener("click", () => {

                exportData(button.dataset.settingsExport);

            });

        });

        el("settings-reset").addEventListener(

            "click",

            resetSettings

        );

    }

    // =====================================
    // INITIALIZATION
    // =====================================

    async function init() {

        if (!section) {

            createSection();

            bindEvents();

        }

        try {
            const saved = await window.HackstageAPI.get("/api/v1/admin/settings");
            settings = loadSettings(saved.festival_config || {});
        } catch (error) {
            settings = getDefaults();
            showError(`Could not load saved festival settings: ${error.message}`);
        }

        section.hidden = false;

        renderSettings();

    }

    function deactivate() {

        if (!section) return;

        logoRequestId++;

        processingLogo = false;

        el("settings-save").disabled = false;

        el("settings-logo-input").value = "";

        section.hidden = true;

    }

    return {

        init,

        deactivate,

        getSettings,

        getPublicSettings,

        isFeatureEnabled

    };

})();

// =====================================
// SETTINGS MODULE INTEGRATION
// =====================================

(() => {

    const currentScript = document.currentScript;

    if (currentScript?.src) {

        const stylesheet = document.createElement("link");

        stylesheet.rel = "stylesheet";

        stylesheet.href = new URL(

            "./settings.css",

            currentScript.src

        ).href;

        document.head.appendChild(stylesheet);

    }

    function connectSettingsModule() {

        if (typeof navigateTo !== "function") {

            console.error(

                "Settings: dashboard navigation unavailable."

            );

            return;

        }

        const originalNavigateTo = navigateTo;

        navigateTo = function(pageName) {

            Settings.deactivate();

            originalNavigateTo(pageName);

            if (pageName === "settings") {

                try {

                    Settings.init();

                    const placeholder =

                        document.getElementById("module-content");

                    if (placeholder) {

                        placeholder.hidden = true;

                    }

                } catch (error) {

                    Settings.deactivate();

                    console.error(

                        "Settings initialization failed.",

                        error

                    );

                    if (typeof showModuleError === "function") {

                        showModuleError(

                            "Settings",

                            "modules/settings/settings.js",

                            error

                        );

                    }

                }

            }

        };

        if (window.location.hash === "#settings") {

            navigateTo("settings");

        }

    }

    if (document.readyState === "loading") {

        document.addEventListener(

            "DOMContentLoaded",

            connectSettingsModule,

            { once: true }

        );

    } else {

        connectSettingsModule();

    }

})();
