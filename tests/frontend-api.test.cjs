"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.resolve(__dirname, "../frontend/api.js"), "utf8");

function client(handler, page = "http://localhost:5500/index.html") {
    const storage = new Map();
    const redirects = [];
    const location = new URL(page);
    location.replace = target => redirects.push(target);
    const context = {
        location, document: {currentScript:{src:new URL("api.js", location).href}},
        URL, URLSearchParams, FormData, AbortController, setTimeout, clearTimeout, Event,
        dispatchEvent() {}, addEventListener() {},
        sessionStorage: {
            getItem: key => storage.get(key),
            setItem: (key,value) => storage.set(key,value),
            removeItem: key => storage.delete(key)
        },
        fetch: async (target, options) => {
            const url = new URL(target);
            assert.equal(url.origin, "http://localhost:8000");
            assert.ok(!url.href.includes("private-test-value"));
            if (url.pathname === "/api/v1/auth/login") {
                assert.equal(options.headers.Authorization, undefined);
                return Response.json({user:{role:"USER"}, access_token:"private-test-value", refresh_token:"fixture"});
            }
            return handler(url, options);
        }
    };
    context.window = context;
    vm.runInNewContext(source, context);
    return {api:context.HackstageAPI, auth:context.AuthManager, storage, redirects};
}

test("REST, avatars and WebSocket follow the frontend hostname and scheme", () => {
    for (const [page, base] of [
        ["http://localhost:5500", "http://localhost:8000"],
        ["http://127.0.0.1:5500", "http://127.0.0.1:8000"],
        ["http://192.168.1.20:5500", "http://192.168.1.20:8000"],
        ["https://festival.example.org", "https://festival.example.org"]
    ]) {
        const {api} = client(null, page);
        assert.equal(api.baseUrl, base);
        assert.equal(api.socketUrl("/api/v1/friends/ws").href, base.replace(/^http/, "ws") + "/api/v1/friends/ws");
        const avatar = "/api/v1/participants/abc/avatar/file.png";
        assert.equal(api.asset(avatar), base + avatar);
    }
});

test("parallel 401 responses share a single refresh and retry with the rotated session", async () => {
    let count = 0;
    const {auth,api,storage} = client((url, options) => {
        if (url.pathname.endsWith("/refresh")) {
            count++;
            return Response.json({access_token:"new-access",refresh_token:"rotated"});
        }
        if (options.headers.Authorization !== "Bearer new-access") return new Response(null,{status:401});
        return Response.json({success:true,data:{role:"USER"}});
    });
    await auth.login("user@example.test","fixture");
    await Promise.all([api.get("/api/v1/auth/me"),api.get("/api/v1/auth/me")]);
    assert.equal(count,1);
    assert.deepEqual(JSON.parse([...storage.values()][0]),{refreshToken:"rotated",portal:"USER"});
});

test("expired refresh clears the session and redirects once", async () => {
    const {auth,api,storage,redirects} = client(() => new Response(null,{status:401}));
    await auth.login("user@example.test","fixture");
    await assert.rejects(api.get("/api/v1/auth/me"),{status:401});
    assert.equal(storage.size,0);
    assert.deepEqual(redirects,["http://localhost:5500/auth/login.html?expired=1"]);
});

test("a forbidden admin request does not trigger a retry as admin", async () => {
    const calls = [];
    const {auth,api} = client(url => {
        calls.push(url.pathname);
        return new Response(null,{status:403});
    });
    await auth.login("user@example.test","fixture");
    await assert.rejects(api.get("/api/v1/admin/dashboard"),{status:403});
    assert.deepEqual(calls,["/api/v1/admin/dashboard"]);
});

test("encoded queries retain pagination and malformed pages stop loading", async () => {
    const {auth,api} = client(url => {
        if (!url.searchParams.has("q")) return Response.json({items:[1]});
        assert.equal(url.searchParams.get("q"),"A & B");
        return Response.json({success:true,data:{items:[url.searchParams.get("page")], total_pages:2}});
    });
    await auth.login("user@example.test","fixture");
    assert.deepEqual(Array.from(await api.getAll("/api/v1/friends/search",{q:"A & B"})),["1","2"]);
    await assert.rejects(api.getAll("/api/v1/friends"),/Unexpected list/);
});

test("duplicate writes coalesce while pending and accept an empty 204", async () => {
    let count = 0;
    const {auth,api} = client(() => { count++; return new Response(null,{status:204}); });
    await auth.login("user@example.test","fixture");
    const save = () => api.post("/api/v1/artists/a/favorite");
    assert.deepEqual(await Promise.all([save(),save()]),[null,null]);
    assert.equal(count,1);
    await save();
    assert.equal(count,2);
});

test("editing one record leaves unchanged records untouched", async () => {
    const calls = [];
    const {auth,api} = client((url, options) => {
        calls.push([options.method,url.pathname]);
        return Response.json(JSON.parse(options.body));
    });
    await auth.login("user@example.test","fixture");
    const current = [{id:"a",name:"One"},{id:"b",name:"Two"}];
    await api.syncCollection({
        current, next:[{...current[0]},{...current[1],name:"Updated"}],
        updatePath:"/api/v1/admin/artists", toPayload:row=>row
    });
    assert.deepEqual(calls,[["PATCH","/api/v1/admin/artists/b"]]);
});

test("avatar paths use the configured API origin and unsafe image schemes are rejected", () => {
    const {api} = client();
    const avatar = "/api/v1/participants/abc/avatar/face.png";
    assert.equal(api.asset(avatar), "http://localhost:8000"+avatar);
    assert.equal(api.asset("javascript:alert(1)"),"");
    assert.equal(api.asset("data:text/html;base64,QQ=="),"");
});
