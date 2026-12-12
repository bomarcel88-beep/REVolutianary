"use strict";

(() => {

    const STORAGE_KEY =
        "revolution_friend_relationships_v1";

    const DEFAULT_FRIENDS = [];

    const Demo = window.RevFriendsDemo;

    if (!Demo) {
        console.error(
            "[FRIENDS SYNC] Module not loaded."
        );
        return;
    }

    function isRealUserId(id) {
        return (
            typeof id === "string" &&
            id.trim().length > 0 &&
            !id.startsWith("demo-")
        );
    }

    function getFriendIds() {
        try {
            const raw = localStorage.getItem(
                STORAGE_KEY
            );

            if (raw === null) {
                return [...DEFAULT_FRIENDS];
            }

            const data = JSON.parse(raw);

            if (!Array.isArray(data?.friends)) {
                return [];
            }

            return [
                ...new Set(
                    data.friends.filter(isRealUserId)
                )
            ];

        } catch (error) {
            console.error(
                "[FRIENDS SYNC] Storage error:",
                error
            );

            return [];
        }
    }

    function isFriend(userId) {
        return (
            isRealUserId(userId) &&
            getFriendIds().includes(userId)
        );
    }

    function filterFriends(users) {
        const friendIds = new Set(
            getFriendIds()
        );

        if (!Array.isArray(users)) {
            return [];
        }

        return users.filter(user => {
            return (
                user &&
                isRealUserId(user.id) &&
                friendIds.has(user.id) &&
                user.locationSharing === true &&
                user.ghostMode !== true
            );
        }).map(user => ({ ...user }));
    }

    function getFriends() {
        return filterFriends(
            Demo.getFriends()
        );
    }

    function tick() {
        return filterFriends(
            Demo.tick()
        );
    }

    function setStatus(userId, status) {
        if (!isFriend(userId)) {
            return false;
        }

        return Demo.setStatus(
            userId,
            status
        );
    }

    function synchronize() {
        const Friends = window.RevFriends;

        if (Friends?.isReady?.()) {
            Friends.refresh();
        }

        window.dispatchEvent(
            new CustomEvent(
                "festival:friends-synchronized",
                {
                    detail: {
                        friendIds: getFriendIds(),
                        visibleFriends: getFriends().length,
                        development: true
                    }
                }
            )
        );

        console.log(
            "[FRIENDS SYNC] Synchronized:",
            getFriendIds().length,
            "friends."
        );
    }

    /* FILTERED PROVIDER */

    window.RevFriendsDemo = Object.freeze({
        ...Demo,
        getFriends,
        tick,
        setStatus
    });

    /* CROSS-TAB SYNCHRONIZATION */

    window.addEventListener(
        "storage",
        event => {
            if (
                event.key === STORAGE_KEY ||
                event.key === null
            ) {
                synchronize();
            }
        }
    );

    window.addEventListener(
        "festival:friends-changed",
        synchronize
    );

    window.addEventListener(
        "pageshow",
        synchronize
    );

    document.addEventListener(
        "visibilitychange",
        () => {
            if (
                document.visibilityState === "visible"
            ) {
                synchronize();
            }
        }
    );

    /* PUBLIC API */

    window.RevFriendsSync = Object.freeze({

        version: "1.0.1",

        getFriendIds,

        isFriend,

        getFriends,

        synchronize,

        getFriendCount() {
            return getFriendIds().length;
        },

        getVisibleFriendCount() {
            return getFriends().length;
        }

    });

    console.log(
        "[FRIENDS SYNC] Module loaded successfully."
    );

})();