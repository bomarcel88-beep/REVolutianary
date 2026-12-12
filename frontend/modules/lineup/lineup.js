
"use strict";

(() => {

    const api = window.HackstageAPI;
    let favorites = new Set(), saved = new Set(), catalog = [], main;
    let revision = 0, clockOffset = 0, refreshTimer;
    let timeFormatter, dateFormatter;

    let selectedStage = "all";
    let selectedDay = "all";

    let stages = [];
    let performances = [];

    const el = id => document.getElementById(id);


    /* STORAGE */

    function escapeHTML(value) {

        return String(value ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");

    }

    const safePhoto = api.asset;
    function formatTime(timestamp) {

        return timeFormatter.format(
            new Date(timestamp)
        );

    }

    function formatDay(timestamp) {

        return dateFormatter.format(
            new Date(timestamp)
        );

    }

    const getStatus = item => item.liveStatus;
    function getProgress(performance) {

        return Math.max(
            0,
            Math.min(
                100,
                (Date.now() + clockOffset - performance.startAt) /
                (performance.endAt - performance.startAt)
                * 100
            )
        );

    }


    /* LOAD ADMIN DATA */

    async function loadData() {
        const version = ++revision;
        try {
            const [data, artists, personal] = await Promise.all([
                api.lineup(), api.get("/api/v1/participants/me/favorite-artists"),
                api.get("/api/v1/participants/me/schedule")
            ]);
            if (version !== revision) return;
            ({stages, performances, main, clockOffset, artists:catalog} = data);
            const timeZone = data.festival.timezone;
            timeFormatter = new Intl.DateTimeFormat("en-GB", {timeZone,hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
            dateFormatter = new Intl.DateTimeFormat("en-GB", {timeZone,day:"numeric",month:"short",year:"numeric"});
            favorites = new Set(artists.map(a => a.id));
            saved = new Set(personal.map(row => row.id));
            if (!stages.some(s => s.id === selectedStage)) selectedStage = "all";
            const picker = el("artist-filter"), previous = picker.value;
            picker.replaceChildren(new Option("All artists", ""));
            catalog.forEach(a => picker.add(new Option(a.name, a.id)));
            if (catalog.some(a => a.id === previous)) picker.value = previous;
            el("lineup-zone").textContent = data.festival.name + " · " + timeZone + " · Ratings unavailable";
            renderAll();
            clearTimeout(refreshTimer);
            const now = Date.now() + clockOffset;
            const transition = performances.flatMap(p => [p.startAt,p.endAt])
                .filter(t => t > now).reduce((min,t) => Math.min(min,t), now + 60000);
            refreshTimer = setTimeout(loadData, transition - now + 350);
        } catch (error) {
            if (version !== revision) return;
            el("live-stages").textContent = error.message;
            el("stage-schedule").textContent = "Could not load the schedule.";
            clearTimeout(refreshTimer);
            refreshTimer = setTimeout(loadData, 30000);
        }
    }

    function getVisibleStages() {

        return stages.filter(stage =>
            selectedStage === "all" ||
            String(stage.id) === selectedStage
        );

    }

    function getStagePerformances(stageId) {

        return performances.filter(item =>
            String(item.stageId) === String(stageId)
        );

    }


    /* RATINGS */

    function favoriteButton(id) {
        const active = favorites.has(id);
        return '<button class="festival-action" data-favorite="' + escapeHTML(id) +
            '" aria-pressed="' + active + '">' + (active ? '♥ Favorite' : '♡ Favorite') + '</button>';
    }
    function controls(item) {
        return favoriteButton(item.artistId) + ' <button class="festival-action" data-save="' +
            escapeHTML(item.id) + '" aria-pressed="' + saved.has(item.id) + '">' +
            (saved.has(item.id) ? "Remove from schedule" : "Add to schedule") + '</button>';
    }

    function renderFilters() {

        const options = [
            { id: "all", name: "All stages" },
            ...stages
        ];

        el("stage-filters").innerHTML =
            options.map(stage => {

                const active =
                    String(stage.id) === selectedStage;

                return `
                    <button
                        type="button"
                        class="stage-filter ${active ? "active" : ""}"
                        data-stage="${escapeHTML(stage.id)}"
                        aria-pressed="${active}">

                        ${escapeHTML(stage.name)}${stage.is_main_stage ? " · Main Stage" : ""}

                    </button>
                `;

            }).join("");

    }

    function renderDays() {

        const days = [
            ...new Set(
                performances.map(item =>
                    formatDay(item.startAt)
                )
            )
        ];

        if (
            selectedDay !== "all" &&
            !days.includes(selectedDay)
        ) {
            selectedDay = "all";
        }

        el("day-filter").innerHTML = `
            <option value="all">All days</option>

            ${days.map(day => `
                <option value="${escapeHTML(day)}">
                    ${escapeHTML(day)}
                </option>
            `).join("")}
        `;

        el("day-filter").value = selectedDay;

    }


    /* STARS */

    function renderLiveStages() {

        const visibleStages = getVisibleStages();

        if (!visibleStages.length) {

            el("live-stages").innerHTML = `
                <div class="lineup-empty">

                    No stages published yet.

                </div>
            `;

            return;

        }

        el("live-stages").innerHTML =
            visibleStages.map(stage => {

                const items =
                    getStagePerformances(stage.id);

            const isMain = main.stage?.id === stage.id;
            const current = items.find(item => isMain ? item.id === main.current?.id : item.liveStatus === "live");
            const next = items.find(item => isMain ? item.id === main.upcoming?.id : item.liveStatus === "upcoming");

                const photo = current
                    ? safePhoto(current.artist.photo)
                    : "";

                return `
                    <article class="stage-card">

                        <div class="stage-visual">

                            ${photo ? `
                                <img
                                    src="${escapeHTML(photo)}"
                                    alt="${escapeHTML(current.artist.name)}">
                            ` : ""}

                            <div class="stage-overlay"></div>

                            <span class="stage-name">

                                ${escapeHTML(stage.name)}${stage.is_main_stage ? " · Main Stage" : ""}

                            </span>

                            <div class="stage-artist">

                                <small>

                                    ${current
                                        ? "ON STAGE NOW"
                                        : "STAGE STANDBY"}

                                </small>

                                <h3>

                                    ${current
                                        ? escapeHTML(current.artist.name)
                                        : "Between sets."}

                                </h3>

                                <p>

                                    ${current
                                        ? formatTime(current.startAt) +
                                          " — " +
                                          formatTime(current.endAt)
                                        : "No live performance right now."}

                                </p>

                            </div>

                        </div>

                        <div class="stage-details">

                            ${current ? `

                                <div class="stage-progress">

                                    <div
                                        class="stage-progress-fill"
                                        data-start="${current.startAt}"
                                        data-end="${current.endAt}"
                                        style="width:${getProgress(current)}%">
                                    </div>

                                </div>

                                ${controls(current)}

                            ` : ""}

                            <div class="stage-next">

                                <small>

                                    ${next
                                        ? "UP NEXT · " +
                                          formatTime(next.startAt)
                                        : "UP NEXT"}

                                </small>

                                <strong>

                                    ${next
                                        ? escapeHTML(next.artist.name)
                                        : "No upcoming performance"}

                                </strong>

                            </div>

                        </div>

                    </article>
                `;

            }).join("");

    }


    /* SCHEDULE */

    function renderSchedule() {

        const artist = catalog.find(a => a.id === el("artist-filter").value);
        el("artist-info").textContent = artist ? [artist.name, artist.genre, artist.bio || artist.description].filter(Boolean).join(" · ") + " " : "";
        if (artist) el("artist-info").insertAdjacentHTML("beforeend", favoriteButton(artist.id));
        const visibleStages = getVisibleStages();

        if (!visibleStages.length) {

            el("stage-schedule").innerHTML = `
                <div class="lineup-empty">

                    No stage schedule available.

                </div>
            `;

            return;

        }

        el("stage-schedule").innerHTML =
            visibleStages.map(stage => {

                const items =
                getStagePerformances(stage.id)
                    .filter(item => (!artist || item.artistId === artist.id) && (!el("personal-filter").checked || saved.has(item.id)))
                        .filter(item =>
                            selectedDay === "all" ||
                            formatDay(item.startAt) === selectedDay
                        );

                return `
                    <div class="schedule-group">

                        <div class="schedule-stage-name">

                            ${escapeHTML(stage.name)}${stage.is_main_stage ? " · Main Stage" : ""}

                        </div>

                        <div class="schedule-list">

                            ${items.length
                                ? items.map(item => {

                                    const status =
                                        getStatus(item);

                                    return `
                                        <div class="schedule-row ${status === "live" ? "current" : ""}">

                                            <span class="schedule-time">

                                                ${formatTime(item.startAt)}

                                            </span>

                                            <div class="schedule-artist">

                                                <strong>

                                                    ${escapeHTML(item.artist.name)}

                                                </strong>

                                                <small>

                                                    ${formatTime(item.startAt)}
                                                    —
                                                    ${formatTime(item.endAt)}
                                                    ·
                                                    ${escapeHTML(formatDay(item.startAt))}

                                                </small>
                                <div class="schedule-actions">${controls(item)}</div>

                                            </div>

                                            <span class="schedule-status ${status}">

                                                ${status.toUpperCase()}

                                            </span>

                                        </div>
                                    `;

                                }).join("")
                                : `
                                    <div class="lineup-empty">

                                        No performances scheduled.

                                    </div>
                                `}

                        </div>

                    </div>
                `;

            }).join("");

    }


    /* LIVE UPDATES */

    function updateClock() {
        if (timeFormatter) el("festival-clock").textContent = formatTime(Date.now() + clockOffset);
    }
    function updateLive() {
        updateClock();
        document.querySelectorAll(".stage-progress-fill").forEach(bar => {

            const progress = getProgress({

                startAt: Number(bar.dataset.start),
                endAt: Number(bar.dataset.end)

            });

            bar.style.width = progress + "%";

        });

    }

    function renderAll() {
        renderFilters();
        renderDays();
        renderLiveStages();
        renderSchedule();
        updateClock();
    }

    window.festivalReady.then(user => {
        if (!user) return;
        el("live-stages").textContent = "Loading lineup…";
        document.addEventListener("click", async event => {
            const filter = event.target.closest("[data-stage]");
            if (filter) {
                selectedStage = filter.dataset.stage;
                renderAll();
                return;
            }
            const button = event.target.closest("[data-favorite],[data-save]");
            if (!button || button.disabled) return;
            const {favorite,save} = button.dataset;
            button.disabled = true;
            const path = favorite ? "/api/v1/artists/" + favorite + "/favorite" : "/api/v1/participants/me/schedule/" + save;
            try {
                if (favorite ? favorites.has(favorite) : saved.has(save)) await api.delete(path);
                else await api.post(path);
                await loadData();
            } catch (error) { festivalError(error); }
            finally { button.disabled = false; }
        });
        el("day-filter").onchange = event => { selectedDay = event.target.value; renderSchedule(); };
        el("artist-filter").onchange = el("personal-filter").onchange = renderSchedule;
        window.addEventListener("festival:sync", loadData);
        window.addEventListener("festival:live", ({detail}) => {
            if (detail.type.startsWith("lineup.")) loadData();
        });
        setInterval(updateLive, 1000);
        loadData();
    });
})();
