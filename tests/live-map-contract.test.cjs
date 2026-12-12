const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const live = fs.readFileSync(path.join(root, "frontend/live.js"), "utf8");
const map = fs.readFileSync(path.join(root, "frontend/modules/map/map-live-friends.js"), "utf8");
const toolbar = fs.readFileSync(path.join(root, "frontend/modules/map/map-compact.js"), "utf8");
const mapPage = fs.readFileSync(path.join(root, "frontend/modules/map/map.html"), "utf8");

test("Live GPS uses the single shared WebSocket transport", () => {
    assert.equal((live.match(/new WebSocket\(/g) || []).length, 1);
    assert.equal((map.match(/new WebSocket\(/g) || []).length, 0);
    assert.match(map, /HackstageLiveSocket\?\.send/);
});

test("compact toolbar owns each Live Friends button handler once", () => {
    assert.equal((toolbar.match(/\$\("rev-compact-open-friends"\)\.addEventListener/g) || []).length, 1);
    assert.equal((toolbar.match(/\$\("rev-compact-toggle-friends"\)\.addEventListener/g) || []).length, 1);
    assert.doesNotMatch(map, /rev-compact-open-friends.*addEventListener/);
    assert.doesNotMatch(map, /rev-compact-toggle-friends.*addEventListener/);
});

test("MapLibre friend marker updates reuse and remove keyed markers", () => {
    assert.match(map, /const markers = new Map\(\)/);
    assert.match(map, /markers\.get\(p\.user_id\)/);
    assert.match(map, /marker\.setLngLat/);
    assert.doesNotMatch(map, /markerAnimations/);
    assert.match(map, /markers\.get\(userId\)\?\.remove\(\)/);
    assert.match(map, /friend\.location\.offline/);
});

test("Live Friends prefers one WebSocket snapshot source and reconciles event races", () => {
    assert.match(map, /if \(!connected \|\| !send\(\{ type: "friends\.locations\.request" \}\)\)/);
    assert.match(map, /friendEventVersions/);
    assert.match(map, /offlineTimestamps/);
    assert.match(map, /updatedAt <= offlineAt/);
});

test("GPS lifecycle requires a deliberate permission flow and prevents duplicate watchers", () => {
    assert.match(map, /shareState === "REQUESTING_PERMISSION" \|\| shareState === "ACTIVE"/);
    assert.match(map, /navigator\.geolocation\.getCurrentPosition/);
    assert.match(map, /navigator\.geolocation\.watchPosition/);
    assert.match(map, /navigator\.geolocation\.clearWatch/);
    assert.match(map, /stopPending/);
    assert.match(map, /let latestPosition = null/);
    assert.match(map, /if \(latestPosition\) sendPosition\(latestPosition, true\)/);
    assert.doesNotMatch(map.slice(map.indexOf("function startShare()"), map.indexOf("function sendPosition")), /if \(!connected\)/);
});

test("Map toolbar reflects marker visibility and old map-only systems are not loaded", () => {
    assert.match(toolbar, /RevLiveFriends\?\.isVisible/);
    assert.match(mapPage, /map-live-friends\.js/);
    for (const oldModule of ["map-friends.js", "map-friends-sync.js", "map-friends-demo.js", "map-ghost.js"]) {
        assert.doesNotMatch(mapPage, new RegExp(oldModule.replaceAll(".", "\\.")));
    }
});
