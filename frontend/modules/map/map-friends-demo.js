
"use strict";

window.RevFriendsDemo = (() => {

    const center = window.FestivalMapData.CONFIG.center;

    const now = Date.now();

    const friends = [

        {
            id: "demo-1",
            username: "alex",
            fullName: "Alex Morgan",
            photo: "",
            color: "#a855f7",
            favoriteGenre: "EDM",
            bio: "Enjoying the festival!",
            lng: center[0] - 0.00055,
            lat: center[1] + 0.00045,
            lastSeen: now,
            locationSharing: true,
            ghostMode: false,
            simulatedActive: true
        },

        {
            id: "demo-2",
            username: "maria",
            fullName: "Maria Pop",
            photo: "",
            color: "#ec4899",
            favoriteGenre: "Techno",
            bio: "See you at Main Stage!",
            lng: center[0] + 0.00065,
            lat: center[1] + 0.00030,
            lastSeen: now,
            locationSharing: true,
            ghostMode: false,
            simulatedActive: true
        },

        {
            id: "demo-3",
            username: "andrei",
            fullName: "Andrei David",
            photo: "",
            color: "#3b82f6",
            favoriteGenre: "House",
            bio: "Looking for good music.",
            lng: center[0] - 0.00070,
            lat: center[1] - 0.00040,
            lastSeen: now - 12 * 60000,
            locationSharing: true,
            ghostMode: false,
            simulatedActive: false
        },

        {
            id: "demo-4",
            username: "daria",
            fullName: "Daria Elena",
            photo: "",
            color: "#f472b6",
            favoriteGenre: "Pop",
            bio: "Festival memories.",
            lng: center[0] + 0.00075,
            lat: center[1] - 0.00050,
            lastSeen: now - 45 * 60000,
            locationSharing: true,
            ghostMode: false,
            simulatedActive: false
        },

        {
            id: "demo-5",
            username: "vlad",
            fullName: "Vlad Stefan",
            photo: "",
            color: "#6366f1",
            favoriteGenre: "Drum & Bass",
            bio: "Let's dance!",
            lng: center[0] + 0.00010,
            lat: center[1] + 0.00080,
            lastSeen: now,
            locationSharing: true,
            ghostMode: false,
            simulatedActive: true
        }

    ];

    function getFriends() {

        return friends.map(friend => ({

            ...friend,

            development: true

        }));

    }

    function tick() {

        friends.forEach(friend => {

            if (
                !friend.simulatedActive ||
                friend.ghostMode ||
                !friend.locationSharing
            ) {
                return;
            }

            const lng =
                friend.lng +
                (Math.random() - 0.5) * 0.000045;

            const lat =
                friend.lat +
                (Math.random() - 0.5) * 0.000045;

            if (
                window.FestivalMapData.isInsideFestival(
                    lng,
                    lat
                )
            ) {

                friend.lng = lng;
                friend.lat = lat;

            }

            friend.lastSeen = Date.now();

        });

        return getFriends();

    }

    function setStatus(id, status) {

        const friend = friends.find(
            item => item.id === id
        );

        if (!friend) {
            return false;
        }

        friend.ghostMode = false;
        friend.locationSharing = true;

        switch (status) {

            case "active":

                friend.simulatedActive = true;
                friend.lastSeen = Date.now();

                break;

            case "inactive":

                friend.simulatedActive = false;
                friend.lastSeen =
                    Date.now() - 15 * 60000;

                break;

            case "expired":

                friend.simulatedActive = false;
                friend.lastSeen =
                    Date.now() - 25 * 3600000;

                break;

            case "hidden":

                friend.simulatedActive = false;
                friend.ghostMode = true;

                break;

            default:

                return false;

        }

        return true;

    }

    return Object.freeze({

        getFriends,
        tick,
        setStatus

    });

})();