/* Frontend-only settings. Never put database credentials or JWT secrets here. */
window.HACKSTAGE_CONFIG = Object.freeze({
    API_BASE_URL: window.HACKSTAGE_API_BASE_URL || "http://localhost:8000",
    API_V1_PREFIX: "/api/v1",
    REQUEST_TIMEOUT_MS: 15000
});

/* Backwards compatibility for older frontend modules. */
window.HACKSTAGE_API_BASE_URL = window.HACKSTAGE_CONFIG.API_BASE_URL;
