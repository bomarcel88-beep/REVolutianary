"use strict";

(() => {

    const DEV_MODE = true;

    if (!DEV_MODE) return;

    const FEATURES = {

        explore: "Explore",

        artists: "Artists & Lineup",

        lineup: "Artists & Lineup",

        map: "Festival Map",

        restaurants: "Food & Drinks",

        arcade: "REV Arcade",

        social: "Community",

        friends: "Friends",

        feed: "Community Feed",

        profile: "Your Profile",

        notifications: "Notifications",

        ai: "REV AI"

    };

    const ROUTES = {

        artists: "modules/lineup/lineup.html",

        lineup: "modules/lineup/lineup.html",

        map: "modules/map/map.html",

        friends: "modules/friends/friends.html",

        profile: "modules/profile/profile.html"

    };

    const modules = new Map();

    const demoUser = {

        id: "dev-user",

        username: "developer",

        fullName: "Festival Developer",

        role: "user",

        development: true

    };

    function getSettings() {

        try {

            return JSON.parse(

                localStorage.getItem(

                    "revolution_settings_v1"

                ) || "null"

            );

        } catch {

            return null;
        }
    }

    function getCurrentUser() {

        try {

            const profile = JSON.parse(

                localStorage.getItem(

                    "revolution_user_profile_v1"

                ) || "null"

            );

            return {

                ...demoUser,

                username:

                    typeof profile?.username === "string"

                        ? profile.username

                        : demoUser.username,

                fullName:

                    typeof profile?.fullName === "string"

                        ? profile.fullName

                        : demoUser.fullName

            };

        } catch {

            return { ...demoUser };
        }
    }

    function openFeature(feature) {

        if (!Object.hasOwn(FEATURES, feature)) {

            return false;
        }

        if (Object.hasOwn(ROUTES, feature)) {

            window.location.href = ROUTES[feature];

            return true;
        }

        const handler = modules.get(feature);

        if (handler) {

            handler({

                user: getCurrentUser(),

                settings: getSettings(),

                development: true

            });

            return true;
        }

        const authModal =

            document.getElementById("auth-modal");

        if (authModal?.open) {

            authModal.close();
        }

        const modal =

            document.getElementById("feature-modal");

        const title =

            document.getElementById("feature-modal-title") ||

            modal?.querySelector("h2");

        const description =

            document.getElementById("feature-modal-description") ||

            modal?.querySelector("p");

        if (title) {

            title.textContent = FEATURES[feature];
        }

        if (description) {

            description.textContent =

                "This feature is currently under development.";
        }

        if (modal && !modal.open) {

            modal.showModal();

            document.body.classList.add("modal-open");
        }

        window.lucide?.createIcons();

        return true;
    }

    document.addEventListener(

        "click",

        event => {

            const button = event.target.closest(

                "[data-protected]"

            );

            if (!button) return;

            const feature =

                button.dataset.navId ||

                button.dataset.protected;

            if (!Object.hasOwn(FEATURES, feature)) {

                return;
            }

            event.preventDefault();

            event.stopImmediatePropagation();

            openFeature(feature);

        },

        true

    );

    function handleHash() {

        const feature =

            window.location.hash.slice(1).trim();

        if (

            !feature ||

            feature === "home" ||

            !Object.hasOwn(FEATURES, feature)

        ) {

            return;
        }

        history.replaceState(

            null,

            "",

            window.location.pathname +

            window.location.search

        );

        openFeature(feature);
    }

    window.addEventListener(

        "hashchange",

        event => {

            const feature =

                window.location.hash.slice(1).trim();

            if (

                feature &&

                feature !== "home" &&

                Object.hasOwn(FEATURES, feature)

            ) {

                event.stopImmediatePropagation();

                handleHash();
            }

        },

        true

    );

    window.RevDev = Object.freeze({

        enabled: true,

        openFeature,

        registerFeature(feature, handler) {

            if (typeof handler !== "function") {

                return false;
            }

            modules.set(feature, handler);

            return true;
        },

        getCurrentUser

    });

    if (document.readyState === "loading") {

        document.addEventListener(

            "DOMContentLoaded",

            handleHash,

            { once: true }

        );

    } else {

        handleHash();
    }

    console.log(

        "[REVOLUTION] Development mode enabled."

    );

})();