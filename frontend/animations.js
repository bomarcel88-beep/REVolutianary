
"use strict";

(() => {

    /* ==========================================
       CONFIGURATION
       ========================================== */

    const CONFIG = {

        maxTilt: 3.5,

        revealThreshold: 0.08,

        staggerDelay: 75,

        maxStaggerDelay: 225,

        rippleDuration: 650

    };

    const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
    );

    const finePointer = window.matchMedia(
        "(hover: hover) and (pointer: fine)"
    );


    /* ==========================================
       HELPERS
       ========================================== */

    function selectAll(selector) {

        return Array.from(
            document.querySelectorAll(selector)
        );

    }

    function clamp(value, min, max) {

        return Math.min(
            Math.max(value, min),
            max
        );

    }


    /* ==========================================
       SCROLL REVEAL
       ========================================== */

    function initializeScrollReveal() {

        const selectors = [

            ".quick-access .section-heading",

            ".quick-card",

            ".explore-section .section-heading",

            ".experience-card",

            ".community-content",

            ".community-visual",

            ".arcade-banner",

            ".ai-card",

            ".join-content"

        ];

        const elements = selectAll(
            selectors.join(",")
        );

        if (
            reducedMotion.matches ||
            !("IntersectionObserver" in window)
        ) {

            elements.forEach(element => {

                element.classList.add(
                    "motion-visible"
                );

            });

            return;

        }

        const observer = new IntersectionObserver(

            (entries, currentObserver) => {

                entries.forEach(entry => {

                    if (!entry.isIntersecting) {
                        return;
                    }

                    entry.target.classList.add(
                        "motion-visible",
                        "visible"
                    );

                    currentObserver.unobserve(
                        entry.target
                    );

                });

            },

            {
                threshold: CONFIG.revealThreshold,
                rootMargin: "0px 0px -10px 0px"
            }

        );

        const staggerGroups = [

            ".quick-grid .quick-card",

            ".experience-grid .experience-card"

        ];

        staggerGroups.forEach(selector => {

            selectAll(selector).forEach(
                (element, index) => {

                    const delay = Math.min(

                        index * CONFIG.staggerDelay,

                        CONFIG.maxStaggerDelay

                    );

                    element.style.setProperty(
                        "--motion-delay",
                        `${delay}ms`
                    );

                }
            );

        });

        elements.forEach(element => {

            const rect =
                element.getBoundingClientRect();

            /*
             * Avoid hiding elements already visible.
             */

            if (rect.top < window.innerHeight) {

                element.classList.add(
                    "motion-visible",
                    "visible"
                );

                return;

            }

            element.classList.add(
                "motion-managed",
                "motion-reveal"
            );

            observer.observe(element);

        });

        reducedMotion.addEventListener?.(
            "change",
            event => {

                if (!event.matches) {
                    return;
                }

                elements.forEach(element => {

                    element.classList.add(
                        "motion-visible",
                        "visible"
                    );

                    observer.unobserve(element);

                });

            }
        );

    }


    /* ==========================================
       POINTER LIGHT
       ========================================== */

    function initializePointerLight() {

        const cards = selectAll(

            ".quick-card, " +
            ".experience-card, " +
            ".ai-card"

        );

        cards.forEach(card => {

            let animationFrame = null;

            let pointerX = 0;
            let pointerY = 0;

            function updateLight() {

                animationFrame = null;

                if (
                    reducedMotion.matches ||
                    !finePointer.matches
                ) {
                    return;
                }

                const rect =
                    card.getBoundingClientRect();

                if (
                    rect.width === 0 ||
                    rect.height === 0
                ) {
                    return;
                }

                const x = clamp(

                    pointerX - rect.left,

                    0,

                    rect.width

                );

                const y = clamp(

                    pointerY - rect.top,

                    0,

                    rect.height

                );

                card.style.setProperty(

                    "--pointer-x",

                    `${x}px`

                );

                card.style.setProperty(

                    "--pointer-y",

                    `${y}px`

                );

            }

            card.addEventListener(
                "pointermove",
                event => {

                    if (
                        event.pointerType !== "mouse" ||
                        reducedMotion.matches ||
                        !finePointer.matches
                    ) {
                        return;
                    }

                    pointerX = event.clientX;
                    pointerY = event.clientY;

                    if (animationFrame !== null) {
                        return;
                    }

                    animationFrame =
                        requestAnimationFrame(
                            updateLight
                        );

                },
                { passive: true }
            );

            card.addEventListener(
                "pointerleave",
                () => {

                    if (animationFrame !== null) {

                        cancelAnimationFrame(
                            animationFrame
                        );

                        animationFrame = null;

                    }

                    card.style.removeProperty(
                        "--pointer-x"
                    );

                    card.style.removeProperty(
                        "--pointer-y"
                    );

                }
            );

        });

    }


    /* ==========================================
       SUBTLE 3D CARD TILT
       ========================================== */

    function initializeCardTilt() {

        const cards = selectAll(

            ".quick-card, .experience-card"

        );

        cards.forEach(card => {

            let animationFrame = null;

            let targetX = 0;
            let targetY = 0;

            let bounds = null;

            function resetTilt() {

                if (animationFrame !== null) {

                    cancelAnimationFrame(
                        animationFrame
                    );

                    animationFrame = null;

                }

                bounds = null;

                card.style.setProperty(
                    "--tilt-x",
                    "0deg"
                );

                card.style.setProperty(
                    "--tilt-y",
                    "0deg"
                );

            }

            function updateTilt() {

                animationFrame = null;

                if (
                    reducedMotion.matches ||
                    !finePointer.matches
                ) {

                    resetTilt();

                    return;

                }

                card.style.setProperty(

                    "--tilt-x",

                    `${targetX.toFixed(2)}deg`

                );

                card.style.setProperty(

                    "--tilt-y",

                    `${targetY.toFixed(2)}deg`

                );

            }

            card.addEventListener(
                "pointerenter",
                event => {

                    if (
                        event.pointerType !== "mouse" ||
                        reducedMotion.matches ||
                        !finePointer.matches
                    ) {
                        return;
                    }

                    bounds =
                        card.getBoundingClientRect();

                }
            );

            card.addEventListener(
                "pointermove",
                event => {

                    if (
                        event.pointerType !== "mouse" ||
                        reducedMotion.matches ||
                        !finePointer.matches
                    ) {
                        return;
                    }

                    if (!bounds) {

                        bounds =
                            card.getBoundingClientRect();

                    }

                    if (
                        bounds.width === 0 ||
                        bounds.height === 0
                    ) {
                        return;
                    }

                    const relativeX =

                        (event.clientX - bounds.left) /
                        bounds.width;

                    const relativeY =

                        (event.clientY - bounds.top) /
                        bounds.height;

                    targetX = clamp(

                        (0.5 - relativeY) *
                        CONFIG.maxTilt * 2,

                        -CONFIG.maxTilt,

                        CONFIG.maxTilt

                    );

                    targetY = clamp(

                        (relativeX - 0.5) *
                        CONFIG.maxTilt * 2,

                        -CONFIG.maxTilt,

                        CONFIG.maxTilt

                    );

                    if (animationFrame !== null) {
                        return;
                    }

                    animationFrame =
                        requestAnimationFrame(
                            updateTilt
                        );

                },
                { passive: true }
            );

            card.addEventListener(
                "pointerleave",
                resetTilt
            );

            card.addEventListener(
                "pointercancel",
                resetTilt
            );

            card.addEventListener(
                "blur",
                resetTilt
            );

            window.addEventListener(
                "resize",
                resetTilt,
                { passive: true }
            );

            window.addEventListener(
                "scroll",
                resetTilt,
                { passive: true }
            );

            reducedMotion.addEventListener?.(
                "change",
                resetTilt
            );

            finePointer.addEventListener?.(
                "change",
                resetTilt
            );

        });

    }


    /* ==========================================
       BUTTON RIPPLE

       No header or hero interactions.
       ========================================== */

    function initializeButtonRipples() {

        const buttons = selectAll(

            ".community-section .primary-button, " +

            ".arcade-section .primary-button, " +

            ".join-section .primary-button"

        );

        buttons.forEach(button => {

            button.addEventListener(
                "pointerdown",
                event => {

                    if (
                        reducedMotion.matches ||
                        event.button !== 0
                    ) {
                        return;
                    }

                    const oldRipple =
                        button.querySelector(
                            ".motion-ripple"
                        );

                    oldRipple?.remove();

                    const rect =
                        button.getBoundingClientRect();

                    const x =
                        event.clientX - rect.left;

                    const y =
                        event.clientY - rect.top;

                    const size = Math.hypot(

                        Math.max(
                            x,
                            rect.width - x
                        ),

                        Math.max(
                            y,
                            rect.height - y
                        )

                    );

                    const ripple =
                        document.createElement("span");

                    ripple.className =
                        "motion-ripple";

                    ripple.setAttribute(
                        "aria-hidden",
                        "true"
                    );

                    ripple.style.left = `${x}px`;

                    ripple.style.top = `${y}px`;

                    ripple.style.setProperty(

                        "--ripple-scale",

                        String(size / 5)

                    );

                    button.appendChild(ripple);

                    ripple.addEventListener(

                        "animationend",

                        () => ripple.remove(),

                        { once: true }

                    );

                    /*
                     * Fallback cleanup.
                     */

                    setTimeout(

                        () => ripple.remove(),

                        CONFIG.rippleDuration + 100

                    );

                }
            );

        });

    }


    /* ==========================================
       COUNTDOWN NUMBER ANIMATION
       ========================================== */

    function initializeCountdownMotion() {

        if (!("MutationObserver" in window)) {
            return;
        }

        const ids = [

            "countdown-days",

            "countdown-hours",

            "countdown-minutes",

            "countdown-seconds"

        ];

        ids.forEach(id => {

            const element =
                document.getElementById(id);

            if (!element) {
                return;
            }

            let previousValue =
                element.textContent.trim();

            const observer = new MutationObserver(
                () => {

                    const nextValue =
                        element.textContent.trim();

                    if (nextValue === previousValue) {
                        return;
                    }

                    previousValue = nextValue;

                    if (
                        reducedMotion.matches ||
                        document.hidden ||
                        element.closest("[hidden]")
                    ) {
                        return;
                    }

                    element.classList.remove(
                        "motion-tick"
                    );

                    /*
                     * Restart the animation.
                     */

                    void element.offsetWidth;

                    element.classList.add(
                        "motion-tick"
                    );

                }
            );

            observer.observe(element, {

                childList: true,

                characterData: true,

                subtree: true

            });

        });

    }


    /* ==========================================
       OFFSCREEN PERFORMANCE
       ========================================== */

    function initializeAnimationPerformance() {

        if (!("IntersectionObserver" in window)) {
            return;
        }

        const sections = selectAll(

            ".community-section, " +

            ".arcade-section, " +

            ".ai-section, " +

            ".join-section"

        );

        const visibleSections = new Set();

        function updateState(section) {

            const paused =

                document.hidden ||

                reducedMotion.matches ||

                !visibleSections.has(section);

            section.classList.toggle(

                "motion-paused",

                paused

            );

        }

        function updateAllSections() {

            sections.forEach(updateState);

        }

        const observer = new IntersectionObserver(

            entries => {

                entries.forEach(entry => {

                    if (entry.isIntersecting) {

                        visibleSections.add(
                            entry.target
                        );

                    } else {

                        visibleSections.delete(
                            entry.target
                        );

                    }

                    updateState(entry.target);

                });

            },

            {
                threshold: 0
            }

        );

        sections.forEach(section => {

            section.classList.add(
                "motion-paused"
            );

            observer.observe(section);

        });

        document.addEventListener(

            "visibilitychange",

            updateAllSections

        );

        reducedMotion.addEventListener?.(

            "change",

            updateAllSections

        );

    }


    /* ==========================================
       KEYBOARD ACCESSIBILITY
       ========================================== */

    function initializeFocusReveal() {

        document.addEventListener(
            "focusin",
            event => {

                const element =
                    event.target.closest?.(
                        ".motion-reveal"
                    );

                if (!element) {
                    return;
                }

                element.classList.add(

                    "motion-visible",

                    "visible"

                );

            }
        );

    }


    /* ==========================================
       INITIALIZATION
       ========================================== */

    function initialize() {

        initializeScrollReveal();

        initializePointerLight();

        initializeCardTilt();

        initializeButtonRipples();

        initializeCountdownMotion();

        initializeAnimationPerformance();

        initializeFocusReveal();

    }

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