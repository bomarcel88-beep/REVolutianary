
"use strict";

(() => {

    const Data = window.FestivalMapData;

    const CONFIG = {
        pointsPerZone: 65,
        spread: 0.00022
    };

    let zones = [];
    let points = [];

    function random(min, max) {
        return min + Math.random() * (max - min);
    }

    function clamp(value, min, max) {
        return Math.max(min, Math.min(max, value));
    }

    function createZones() {

        if (!Data) return [];

        const locations = Data.getLocations();

        const supported = locations.filter(location =>
            [
                "stage",
                "restaurant",
                "bar",
                "entertainment",
                "entrance"
            ].includes(location.category)
        );

        if (!supported.length) {

            const [lng, lat] = Data.CONFIG.center;

            return [
                {
                    id: "demo-zone-1",
                    lng: lng - 0.00045,
                    lat: lat + 0.00040,
                    density: 0.95
                },
                {
                    id: "demo-zone-2",
                    lng: lng + 0.00055,
                    lat: lat + 0.00020,
                    density: 0.65
                },
                {
                    id: "demo-zone-3",
                    lng: lng - 0.00035,
                    lat: lat - 0.00055,
                    density: 0.30
                }
            ];
        }

        return supported.map(location => {

            let density = 0.25;

            switch (location.category) {

                case "stage":
                    density = random(0.65, 1);
                    break;

                case "restaurant":
                    density = random(0.30, 0.65);
                    break;

                case "bar":
                    density = random(0.35, 0.75);
                    break;

                case "entertainment":
                    density = random(0.15, 0.45);
                    break;

                case "entrance":
                    density = random(0.15, 0.35);
                    break;
            }

            return {
                id: location.id,
                lng: location.lng,
                lat: location.lat,
                density
            };
        });
    }

    function createPoints() {

        const result = [];

        zones.forEach(zone => {

            for (
                let index = 0;
                index < CONFIG.pointsPerZone;
                index++
            ) {

                const angle = random(0, Math.PI * 2);

                const distance =
                    Math.sqrt(Math.random()) *
                    CONFIG.spread;

                const lng =
                    zone.lng +
                    Math.cos(angle) * distance * 1.4;

                const lat =
                    zone.lat +
                    Math.sin(angle) * distance;

                if (!Data.isInsideFestival(lng, lat)) {
                    continue;
                }

                result.push({
                    zoneId: zone.id,
                    lng,
                    lat,
                    variation: random(0.65, 1)
                });
            }
        });

        return result;
    }

    function initialize() {

        zones = createZones();

        points = createPoints();
    }

    function tick() {

        zones.forEach(zone => {

            zone.density = clamp(
                zone.density + random(-0.035, 0.035),
                0.08,
                1
            );
        });

        return getData();
    }

    function getData() {

        const zoneMap = new Map(
            zones.map(zone => [zone.id, zone])
        );

        return {
            type: "FeatureCollection",

            features: points
                .filter(point => zoneMap.has(point.zoneId))
                .map(point => {

                    const zone = zoneMap.get(point.zoneId);

                    return {
                        type: "Feature",

                        geometry: {
                            type: "Point",
                            coordinates: [
                                point.lng,
                                point.lat
                            ]
                        },

                        properties: {
                            weight: clamp(
                                zone.density *
                                point.variation,
                                0,
                                1
                            )
                        }
                    };
                })
        };
    }

    function getAverageDensity() {

        if (!zones.length) return 0;

        return zones.reduce(
            (total, zone) => total + zone.density,
            0
        ) / zones.length;
    }

    window.RevHeatmapDemo = Object.freeze({

        initialize,

        tick,

        getData,

        getAverageDensity,

        getZones() {
            return zones.map(zone => ({ ...zone }));
        }

    });

    console.log("[HEATMAP DEMO] Script loaded.");

})();