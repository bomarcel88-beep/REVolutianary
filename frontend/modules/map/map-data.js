"use strict";

window.FestivalMapData = (() => {

    const api = window.HackstageAPI;
    let locations = [], lineup = null, revision = 0;
    const menus = new Map();
    const CONFIG = {


        name: "HALO Events",

        center: [
            26.062566202406874,
            44.47657335774137
        ],

        bounds: [
            [26.06005, 44.47477],
            [26.06508, 44.47837]
        ],

        boundary: [
            [26.06005, 44.47477],
            [26.06508, 44.47477],
            [26.06508, 44.47837],
            [26.06005, 44.47837],
            [26.06005, 44.47477]
        ],

        zoom: 18.5,

        minZoom: 17.5,

        maxZoom: 22,

        style:
            "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json"

    };

    const CATEGORIES = {

        stage: {
            label: "Stage",
            icon: "mic-vocal",
            color: "#a78bfa"
        },

        restaurant: {
            label: "Restaurant",
            icon: "utensils",
            color: "#fb923c"
        },

        info_point: {label:"Information",color:"#67e8f9",icon:"info"},
        parking: {label:"Parking",color:"#bfdbfe",icon:"parking-circle"},

        toilet: {
            label: "Restrooms",
            icon: "bath",
            color: "#60a5fa"
        },

        entertainment: {
            label: "Entertainment",
            icon: "gamepad-2",
            color: "#f472b6"
        },

        medical: {
            label: "Medical point",
            icon: "cross",
            color: "#f87171"
        },

        entrance: {
            label: "Entrance",
            icon: "door-open",
            color: "#34d399"
        }

    };

    /* ======================================
       FESTIVAL BOUNDARIES
       ====================================== */

    function isInsideFestival(lng, lat) {

        if (
            !Number.isFinite(lng) ||
            !Number.isFinite(lat)
        ) {
            return false;
        }

        const [southWest, northEast] = CONFIG.bounds;

        return (

            lng >= southWest[0] &&

            lng <= northEast[0] &&

            lat >= southWest[1] &&

            lat <= northEast[1]

        );

    }

    async function refresh() {
        const version = ++revision;
        const [places, program] = await Promise.all([
            api.locations(), api.lineup().catch(error => { festivalError(error); return null; })
        ]);
        if (version !== revision) return false;
        locations = places;
        lineup = program;
        menus.clear();
        return true;
    }

    const getLocations = () => locations.slice();
    const getArtists = () => lineup?.artists || [];
    const getSchedule = () => lineup?.performances || [];
    const getStageSchedule = id => getSchedule().filter(p => p.stageId === id);
    const getRestaurantMenu = id => menus.get(id);
    const getMenus = () => Array.from(menus.values());

    async function loadMenu(location) {
        if (!location.menu_enabled || !location.restaurant_id || menus.has(location.id)) return;
        const version = revision;
        const rows = await api.once("menu:" + version + ":" + location.id, () =>
            api.getAll("/api/v1/restaurants/" + location.restaurant_id + "/menu"));
        if (revision !== version) return;
        menus.set(location.id, {locationId:location.id, products:rows.map(row => ({
            ...row, available: row.is_available
        }))});
    }
    /* ======================================
       CATEGORIES
       ====================================== */

    function getCategory(category) {

        return CATEGORIES[category] || {

            label: "Location",

            icon: "map-pin",

            color: "#a78bfa"

        };

    }

    /* ======================================
       GEOJSON
       ====================================== */

    function getBoundaryGeoJSON() {

        return {

            type: "Feature",

            properties: {},

            geometry: {

                type: "Polygon",

                coordinates: [
                    CONFIG.boundary
                ]

            }

        };

    }

    /* ======================================
       INITIALIZATION
       ====================================== */


    /* ======================================
       PUBLIC API
       ====================================== */

    return Object.freeze({

        CONFIG,

        refresh, loadMenu,
        timezone: () => lineup?.festival.timezone || "UTC",
        now: () => Date.now() + (lineup?.clockOffset || 0),

        CATEGORIES,

        getLocations,

        getArtists,

        getSchedule,

        getMenus,

        getCategory,

        getStageSchedule,

        getRestaurantMenu,

        getBoundaryGeoJSON,

        isInsideFestival

    });

})();
