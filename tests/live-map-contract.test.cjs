const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const live = fs.readFileSync(path.join(root, "frontend/live.js"), "utf8");
const map = fs.readFileSync(path.join(root, "frontend/modules/map/map-live-friends.js"), "utf8");
const toolbar = fs.readFileSync(path.join(root, "frontend/modules/map/map-compact.js"), "utf8");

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
    assert.match(map, /markers\.get\(userId\)\?\.remove\(\)/);
    assert.match(map, /friend\.location\.offline/);
});
