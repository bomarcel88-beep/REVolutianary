"use strict";

(() => {

    const now = Date.now();

    const users = [

        {
            id: "demo-1",
            username: "alex",
            fullName: "Alex Morgan",
            color: "#a855f7",
            photo: "",
            favoriteGenre: "EDM",
            bio: "Here for the music and good vibes.",
            lastSeen: now,
            locationSharing: true,
            ghostMode: false,
            simulatedActive: true
        },

        {
            id: "demo-2",
            username: "maria",
            fullName: "Maria Pop",
            color: "#ec4899",
            photo: "",
            favoriteGenre: "Techno",
            bio: "Never missing a good techno set.",
            lastSeen: now,
            locationSharing: true,
            ghostMode: false,
            simulatedActive: true
        },

        {
            id: "demo-3",
            username: "andrei",
            fullName: "Andrei David",
            color: "#3b82f6",
            photo: "",
            favoriteGenre: "House",
            bio: "Music connects everyone.",
            lastSeen: now - 12 * 60000,
            locationSharing: true,
            ghostMode: false
        },

        {
            id: "demo-4",
            username: "daria",
            fullName: "Daria Elena",
            color: "#f472b6",
            photo: "",
            favoriteGenre: "Pop",
            bio: "Collecting festival memories.",
            lastSeen: now - 45 * 60000,
            locationSharing: true,
            ghostMode: false
        },

        {
            id: "demo-5",
            username: "vlad",
            fullName: "Vlad Stefan",
            color: "#6366f1",
            photo: "",
            favoriteGenre: "Drum & Bass",
            bio: "Bass, friends and festival nights.",
            lastSeen: now,
            locationSharing: true,
            ghostMode: false,
            simulatedActive: true
        },

        {
            id: "demo-6",
            username: "sofia",
            fullName: "Sofia Matei",
            color: "#d946ef",
            photo: "",
            favoriteGenre: "Techno",
            bio: "Living for the next festival.",
            lastSeen: now,
            locationSharing: false,
            ghostMode: true,
            simulatedActive: true
        },

        {
            id: "demo-7",
            username: "david",
            fullName: "David Luca",
            color: "#0ea5e9",
            photo: "",
            favoriteGenre: "House",
            bio: "Good music. Better company.",
            lastSeen: now - 8 * 60000,
            locationSharing: false,
            ghostMode: true
        },

        {
            id: "demo-8",
            username: "emma",
            fullName: "Emma Radu",
            color: "#f43f5e",
            photo: "",
            favoriteGenre: "Pop",
            bio: "Making every moment count.",
            lastSeen: now,
            locationSharing: false,
            ghostMode: true,
            simulatedActive: true
        },

        {
            id: "demo-9",
            username: "lucas",
            fullName: "Lucas Marin",
            color: "#14b8a6",
            photo: "",
            favoriteGenre: "EDM",
            bio: "See you at the main stage.",
            lastSeen: now - 20 * 60000,
            locationSharing: false,
            ghostMode: true
        },

        {
            id: "demo-10",
            username: "bianca",
            fullName: "Bianca Pavel",
            color: "#8b5cf6",
            photo: "",
            favoriteGenre: "Techno",
            bio: "Festival season is my favourite season.",
            lastSeen: now,
            locationSharing: false,
            ghostMode: true,
            simulatedActive: true
        }

    ];

    function getUsers() {

        return users.map(user => ({

            ...user,

            lastSeen: user.simulatedActive
                ? Date.now()
                : user.lastSeen,

            development: true

        }));
    }

    function getInitialRelationships() {

        return {

            friends: [
                "demo-1",
                "demo-2",
                "demo-3",
                "demo-4",
                "demo-5"
            ],

            incoming: [
                "demo-6",
                "demo-7"
            ],

            outgoing: []

        };
    }

    window.RevFriendsPageDemo = Object.freeze({

        getUsers,

        getInitialRelationships

    });

})();