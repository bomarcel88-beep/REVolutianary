
"use strict";

(() => {

    /* ==========================================
       REVOLUTION — UNIVERSAL NAVIGATION
       ========================================== */

    const NAVIGATION = [

        {
            id: "home",
            label: "Home",
            icon: "house",
            protected: false
        },

        {
            id: "artists",
            label: "Lineup",
            icon: "headphones",
            protected: true
        },

        {
            id: "map",
            label: "Map",
            icon: "map",
            protected: true
        },

        {
            id: "friends",
            label: "Friends",
            icon: "users",
            protected: true
        },

        {
            id: "arcade",
            label: "Games",
            icon: "gamepad-2",
            protected: true
        },

        {
            id: "feed",
            label: "Feed",
            icon: "images",
            protected: true
        },

        {
            id: "profile",
            label: "Profile",
            icon: "user-round",
            protected: true
        }

    ];


    /* ==========================================
       TEMPORARY MODULE CONNECTIONS

       Friends and Feed currently use the
       existing Community authentication flow.
       ========================================== */

    const FEATURE_ROUTES = {

        friends: "social",

        feed: "social"

    };


    /* ==========================================
       CREATE NAVIGATION ITEM
       ========================================== */

    function createNavigationItem(item) {

        const element = document.createElement(

            item.protected ? "button" : "a"

        );

        element.className = "rev-nav-item";

        element.dataset.navId = item.id;

        element.setAttribute(
            "aria-label",
            item.label
        );

        if (item.protected) {

            element.type = "button";

            element.dataset.protected =

                FEATURE_ROUTES[item.id] ||
                item.id;

        } else {

            element.href = "#home";

        }

        if (item.id === "profile") {

            element.classList.add(
                "rev-nav-profile"
            );

        }

        const icon = document.createElement("i");

        icon.setAttribute(
            "data-lucide",
            item.icon
        );

        icon.setAttribute(
            "aria-hidden",
            "true"
        );

        const label = document.createElement("span");

        label.textContent = item.label;

        element.append(icon, label);

        return element;

    }


    /* ==========================================
       CREATE UNIVERSAL NAVIGATION
       ========================================== */

    function createNavigation() {

        const navigation =
            document.createElement("nav");

        navigation.className = "rev-navigation";

        navigation.id = "rev-navigation";

        navigation.setAttribute(
            "aria-label",
            "Main navigation"
        );

        NAVIGATION.forEach(item => {

            navigation.appendChild(

                createNavigationItem(item)

            );

        });

        return navigation;

    }


    /* ==========================================
       ACTIVE NAVIGATION
       ========================================== */

    function setActiveNavigation(id) {

        const navigation =
            document.getElementById(
                "rev-navigation"
            );

        if (!navigation) {
            return;
        }

        navigation
            .querySelectorAll(".rev-nav-item")
            .forEach(item => {

                const active =
                    item.dataset.navId === id;

                item.classList.toggle(
                    "active",
                    active
                );

                if (active) {

                    item.setAttribute(
                        "aria-current",
                        "page"
                    );

                } else {

                    item.removeAttribute(
                        "aria-current"
                    );

                }

            });

    }


    /* ==========================================
       SYNCHRONIZE NAVIGATION WITH URL
       ========================================== */

    function synchronizeNavigation() {

        const hash = window.location.hash

            .replace(/^#/, "")

            .trim();

        const valid = NAVIGATION.some(

            item => item.id === hash

        );

        setActiveNavigation(

            valid ? hash : "home"

        );

    }


    /* ==========================================
       REMOVE OLD NAVIGATION
       ========================================== */

    function removeMobileNavigation() {

        document

            .querySelectorAll(".mobile-navigation")

            .forEach(element => element.remove());

    }


    /* ==========================================
       INITIALIZATION
       ========================================== */

    function initialize() {

        if (
            document.getElementById(
                "rev-navigation"
            )
        ) {
            return;
        }

        const oldNavigation =
            document.querySelector(
                ".desktop-navigation"
            );

        if (!oldNavigation) {

            console.warn(
                "REV Navigation: header not found."
            );

            return;

        }

        const navigation = createNavigation();

        oldNavigation.replaceWith(navigation);

        removeMobileNavigation();

        synchronizeNavigation();

        window.addEventListener(

            "hashchange",

            synchronizeNavigation

        );

        if (window.lucide?.createIcons) {

            window.lucide.createIcons();

        }

    }


    /* ==========================================
       PUBLIC NAVIGATION API

       Future modules can update the active tab.
       ========================================== */

    window.RevNavigation = Object.freeze({

        setActive: setActiveNavigation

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