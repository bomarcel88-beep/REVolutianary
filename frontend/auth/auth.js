
"use strict";

// =========================================
// REVOLUTION — AUTH CONFIGURATION
// =========================================

const CONFIG = {
    loginEndpoint: "/api/auth/login",
    registerEndpoint: "/api/auth/register",

    userRedirect: "/app",
    adminRedirect: "/admin",

    timeout: 15000
};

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

const registerForm = document.getElementById("register-form");

const passwordInput = document.getElementById("password");

const confirmPasswordInput =
    document.getElementById("confirm-password");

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

// =========================================
// PASSWORD CONFIRMATION
// =========================================

function validatePasswordMatch() {

    if (!confirmPasswordInput || !passwordInput) {
        return true;
    }

    const matches =
        passwordInput.value ===
        confirmPasswordInput.value;

    confirmPasswordInput.setCustomValidity(
        matches
            ? ""
            : "Passwords do not match."
    );

    return matches;

}

if (registerForm) {

    passwordInput.addEventListener(
        "input",
        validatePasswordMatch
    );

    confirmPasswordInput.addEventListener(
        "input",
        validatePasswordMatch
    );

}

// =========================================
// BACKEND API
// =========================================

async function authRequest(endpoint, payload) {

    const controller = new AbortController();

    const timeout = setTimeout(() => {

        controller.abort();

    }, CONFIG.timeout);

    try {

        const response = await fetch(endpoint, {

            method: "POST",

            headers: {
                "Content-Type": "application/json",
                "Accept": "application/json"
            },

            credentials: "same-origin",

            body: JSON.stringify(payload),

            signal: controller.signal

        });

        if (
            response.status === 404 ||
            response.status === 405
        ) {

            throw new Error(
                "Authentication is not available yet."
            );

        }

        if (response.status === 429) {

            throw new Error(
                "Too many attempts. Please try again later."
            );

        }

        const contentType =
            response.headers.get("content-type") || "";

        if (!contentType.includes("application/json")) {

            throw new Error(
                "Unexpected server response. Please try again."
            );

        }

        const data = await response.json();

        if (!data || typeof data !== "object") {

            throw new Error(
                "Invalid server response."
            );

        }

        if (!response.ok || data.success !== true) {

            throw new Error(

                typeof data.message === "string"

                    ? data.message

                    : "Something went wrong. Please try again."

            );

        }

        return data;

    } catch (error) {

        if (error.name === "AbortError") {

            throw new Error(
                "Connection timed out. Please try again."
            );

        }

        if (error instanceof TypeError) {

            throw new Error(
                "Could not connect. Check your internet connection."
            );

        }

        throw error;

    } finally {

        clearTimeout(timeout);

    }

}

// =========================================
// LOGIN
// =========================================

if (loginForm) {

    loginForm.addEventListener("submit", async event => {

        event.preventDefault();

        if (
            loginForm.getAttribute("aria-busy") === "true"
        ) {
            return;
        }

        clearMessage();

        if (!loginForm.reportValidity()) return;

        const formData = new FormData(loginForm);

        const payload = {

            email: String(
                formData.get("email") || ""
            ).trim(),

            password: String(
                formData.get("password") || ""
            ),

            remember:
                formData.get("remember") === "on"

        };

        setLoading(
            loginForm,
            true,
            "Logging in..."
        );

        let redirecting = false;

        try {

            const data = await authRequest(
                CONFIG.loginEndpoint,
                payload
            );

            const role = String(
                data.user?.role || ""
            ).toLowerCase();

            if (
                role !== "admin" &&
                role !== "user"
            ) {

                throw new Error(
                    "Invalid account role."
                );

            }

            showMessage(
                "Login successful. Redirecting...",
                "success"
            );

            const destination = role === "admin"

                ? CONFIG.adminRedirect

                : CONFIG.userRedirect;

            window.location.assign(destination);

            redirecting = true;

        } catch (error) {

            showMessage(error.message);

        } finally {

            if (!redirecting) {

                setLoading(
                    loginForm,
                    false,
                    "Log in"
                );

            }

        }

    });

}

// =========================================
// REGISTER
// =========================================

if (registerForm) {

    registerForm.addEventListener("submit", async event => {

        event.preventDefault();

        if (
            registerForm.getAttribute("aria-busy") === "true"
        ) {
            return;
        }

        clearMessage();

        if (!validatePasswordMatch()) {

            confirmPasswordInput.reportValidity();

            return;

        }

        if (!registerForm.reportValidity()) return;

        const formData = new FormData(registerForm);

        const payload = {

            fullName: String(
                formData.get("fullName") || ""
            ).trim(),

            username: String(
                formData.get("username") || ""
            ).trim(),

            email: String(
                formData.get("email") || ""
            ).trim(),

            password: String(
                formData.get("password") || ""
            )

        };

        if (payload.fullName.length < 2) {

            showMessage(
                "Please enter your full name."
            );

            return;

        }

        if (
            !/^[a-zA-Z0-9_]{3,24}$/.test(
                payload.username
            )
        ) {

            showMessage(
                "Please choose a valid username."
            );

            return;

        }

        if (payload.password.length < 8) {

            showMessage(
                "Password must contain at least 8 characters."
            );

            return;

        }

        setLoading(
            registerForm,
            true,
            "Creating account..."
        );

        let redirecting = false;

        try {

            await authRequest(
                CONFIG.registerEndpoint,
                payload
            );

            showMessage(
                "Account created. Welcome to REVOLUTION!",
                "success"
            );

            registerForm.reset();

            redirecting = true;

            setTimeout(() => {

                window.location.assign("./login.html");

            }, 1000);

        } catch (error) {

            showMessage(error.message);

        } finally {

            if (!redirecting) {

                setLoading(
                    registerForm,
                    false,
                    "Create account"
                );

            }

        }

    });

}

// =========================================
// CLEAR ERRORS WHEN EDITING
// =========================================

document.querySelectorAll(".auth-form input")
    .forEach(input => {

        input.addEventListener("input", () => {

            if (
                !formMessage?.classList.contains("success")
            ) {

                clearMessage();

            }

        });

    });