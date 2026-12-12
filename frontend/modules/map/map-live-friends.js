"use strict";
(() => {
    const api = window.HackstageAPI;
    let festivalId = null, map = null, markers = new Map(), stages = [], sharing = false, expiryTimer = null;
    const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
    function setup() {
        const host = document.querySelector(".map-information");
        if (!host || document.getElementById("live-friends-card")) return;
        const card = document.createElement("section"); card.id = "live-friends-card"; card.className = "live-friends-card";
        card.innerHTML = `<h2>Live Friends</h2><p id="live-friends-status">Loading friends…</p><label for="live-friends-zone">Share a festival stage zone</label><select id="live-friends-zone"><option value="">Choose a stage</option></select><button id="live-friends-share" type="button">Share my zone</button><button id="live-friends-ghost" type="button">Ghost Mode</button><div id="live-friends-list" aria-live="polite"></div>`;
        host.prepend(card);
        card.querySelector("#live-friends-share").onclick = share;
        card.querySelector("#live-friends-ghost").onclick = ghost;
    }
    async function init() {
        await window.festivalReady;
        const [festival, stageRows] = await Promise.all([api.get("/api/v1/festivals/active"), api.getAll("/api/v1/stages")]);
        festivalId = festival.id;
        stages = stageRows.filter(s => s.festival_id === festivalId && Number.isFinite(Number(s.latitude)) && Number.isFinite(Number(s.longitude)));
        setup();
        const select = document.getElementById("live-friends-zone");
        if (select) select.innerHTML = `<option value="">Choose a stage</option>` + stages.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("");
        for (let i=0; i<100 && !window.RevFestivalMap?.isReady?.(); i++) await new Promise(r=>setTimeout(r,100));
        map = window.RevFestivalMap?.getMap();
        await sync();
    }
    async function share() {
        const select = document.getElementById("live-friends-zone"), button = document.getElementById("live-friends-share");
        if (!select?.value) { setStatus("Choose a stage zone first."); return; }
        button.disabled = true;
        try { await api.put("/api/v1/friends/me/presence", {festival_id:festivalId, zone_id:select.value, sharing_enabled:true}); sharing=true; setStatus("Sharing this stage zone with accepted friends."); await sync(); }
        catch(e) { setStatus(e.message); } finally { button.disabled=false; }
    }
    async function ghost() {
        const button = document.getElementById("live-friends-ghost"); button.disabled=true;
        try { await api.post("/api/v1/friends/me/ghost", {}); sharing=false; setStatus("Ghost Mode is on. Your zone was removed."); }
        catch(e) { setStatus(e.message); } finally { button.disabled=false; }
    }
    function setStatus(message) { const el=document.getElementById("live-friends-status"); if(el) el.textContent=message; }
    async function sync() {
        if (!festivalId) return;
        try {
            const [own, friends] = await Promise.all([api.get("/api/v1/friends/me/presence",{festival_id:festivalId}),api.get("/api/v1/friends/presence",{festival_id:festivalId})]);
            sharing=own.sharing_enabled;
            for(const marker of markers.values()) marker.remove(); markers.clear();
            const list=document.getElementById("live-friends-list");
            if(list) list.innerHTML=friends.items.length ? "" : "<p>No friends are sharing a zone right now.</p>";
            let nextExpiry=Infinity;
            for(const person of friends.items) {
                if(Date.parse(person.expires_at)<=Date.now()) continue;
                nextExpiry=Math.min(nextExpiry,Date.parse(person.expires_at));
                if(list) {const item=document.createElement("p"); item.textContent=`${person.display_name || person.username || "Friend"} · ${person.zone_name}`; list.append(item);}
                if(map && window.maplibregl) { const el=document.createElement("div"); el.className="live-friend-marker"; el.textContent=(person.display_name||person.username||"F").slice(0,1).toUpperCase(); el.title=`${person.display_name||person.username} · ${person.zone_name}`; markers.set(person.user_id,new maplibregl.Marker({element:el}).setLngLat([person.longitude,person.latitude]).addTo(map)); }
            }
            clearTimeout(expiryTimer);
            if(Number.isFinite(nextExpiry)) expiryTimer=setTimeout(sync,Math.max(100,nextExpiry-Date.now()+50));
        } catch(e) { setStatus(e.message || "Could not load live friend zones."); }
    }
    window.addEventListener("festival:live", ({detail})=>{ if(detail?.type?.startsWith("friends.")) sync(); });
    window.addEventListener("festival:sync", sync);
    window.addEventListener("festival:logout",()=>{for(const marker of markers.values()) marker.remove();markers.clear();sharing=false;});
    window.addEventListener("festival:locations-changed",()=>{if(festivalId) sync();});
    window.festivalReady.then(user=>{if(user)init().catch(e=>setStatus(e.message));});
})();
