
"use strict";

// =========================================
// ICONS
// =========================================

function refreshIcons() {
    if (window.lucide) {
        lucide.createIcons();
    }
}

refreshIcons();

// =========================================
// DOM ELEMENTS
// =========================================

const loginForm = document.getElementById("login-form");

const formMessage =
    document.getElementById("form-message");

// =========================================
// PASSWORD VISIBILITY
// =========================================

document.querySelectorAll(".password-toggle")
    .forEach(button => {

        button.addEventListener("click", () => {

            const input = document.getElementById(
                button.dataset.passwordTarget
            );

            if (!input) return;

            const visible = input.type === "password";

            input.type = visible
                ? "text"
                : "password";

            button.innerHTML = visible
                ? '<i data-lucide="eye-off"></i>'
                : '<i data-lucide="eye"></i>';

            button.setAttribute(
                "aria-label",
                visible
                    ? "Hide password"
                    : "Show password"
            );

            button.setAttribute(
                "aria-pressed",
                String(visible)
            );

            refreshIcons();

        });

    });

// =========================================
// MESSAGES
// =========================================

function showMessage(message, type = "error") {

    if (!formMessage) return;

    formMessage.textContent = message;

    formMessage.classList.toggle(
        "success",
        type === "success"
    );

    formMessage.hidden = false;

}

function clearMessage() {

    if (!formMessage) return;

    formMessage.textContent = "";
    formMessage.hidden = true;

    formMessage.classList.remove("success");

}

// =========================================
// LOADING STATE
// =========================================

function setLoading(form, loading, text) {

    const button = form.querySelector(".submit-button");

    const label = button.querySelector(".button-label");

    button.disabled = loading;

    label.textContent = text;

    form.setAttribute(
        "aria-busy",
        String(loading)
    );

}
const params = new URLSearchParams(location.search);
if (params.has("expired")) showMessage("Session expired. Log in again.");
const registerForm = document.getElementById("register-form");
registerForm?.addEventListener("submit", async event => {
    event.preventDefault();
    if (registerForm.ariaBusy === "true" || !registerForm.reportValidity()) return;
    const fields = new FormData(registerForm);
    const password = fields.get("password");
    if (password !== fields.get("confirmation")) {
        showMessage("Passwords do not match.");
        registerForm.elements.confirmation.focus();
        return;
    }
    clearMessage();
    setLoading(registerForm, true, "Creating account…");
    try {
        const user = await AuthManager.register(fields.get("email").trim(), fields.get("username"), password);
        AuthManager.redirectForRole(user.role);
    } catch (error) {
        showMessage(error.message);
        setLoading(registerForm, false, "Create account");
    }
});

loginForm?.addEventListener("submit", async event => {
    event.preventDefault();
    if (loginForm.ariaBusy === "true" || !loginForm.reportValidity()) return;
    clearMessage();
    setLoading(loginForm, true, "Signing in…");
    const fields = new FormData(loginForm);
    try {
        const user = await AuthManager.login(fields.get("email").trim(), fields.get("password"));
        const next = params.get("next");
        if (user.role === "USER" && /^\/#(friends|social|profile|map|artists|notifications|restaurants)$/.test(next)) {
            location.replace(HackstageAPI.url("index.html" + next.slice(1)));
        } else AuthManager.redirectForRole(user.role);
    } catch (error) {
        showMessage(error.message);
        setLoading(loginForm, false, "Log in");
    }
});
