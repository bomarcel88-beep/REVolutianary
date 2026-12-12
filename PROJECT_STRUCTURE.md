# HACKSTAGE – Structura proiectului și pașii rămași

Document de orientare pentru structura curentă a proiectului, responsabilitățile modulelor și lucrările recomandate.

## Structura principală

```text
REVolutianary/
├── AGENTS.MD
├── docs/
│   ├── api.md
│   └── INTEGRATION.md
├── backend/
│   ├── app/
│   │   ├── main.py
│   │   ├── core/
│   │   ├── models/
│   │   ├── schemas/
│   │   ├── routers/
│   │   ├── services/
│   │   └── websockets/
│   ├── alembic/
│   ├── tests/
│   ├── requirements.txt
│   └── alembic.ini
├── frontend/
│   ├── index.html
│   ├── api.js
│   ├── live.js
│   ├── auth/
│   ├── modules/
│   │   ├── map/
│   │   ├── friends/
│   │   ├── lineup/
│   │   └── profile/
│   └── admin/
└── tests/
    └── frontend-api.test.cjs
```

## Documentație și reguli

- `AGENTS.MD` — arhitectura și convențiile obligatorii: MySQL, API contract, securitate, migrații și testare.
- `docs/api.md` — contractul HTTP/WebSocket dintre frontend și backend. Trebuie actualizat când se schimbă API-ul.
- `docs/INTEGRATION.md` — note de integrare și folosire a API-ului în aplicație.

## Backend

### Aplicația și infrastructura

- `backend/app/main.py` — construiește aplicația FastAPI, înregistrează routerele, configurarea CORS și lifecycle-ul schedulerului.
- `backend/app/core/config.py` — variabilele de configurare încărcate din mediu.
- `backend/app/core/database.py` — engine SQLAlchemy, sesiuni și baza declarativă.
- `backend/app/core/security.py` — creare și verificare tokenuri/hashuri.
- `backend/app/core/dependencies.py` — extrage utilizatorul din JWT și aplică rolurile USER/ADMIN.
- `backend/app/core/types.py` — tipuri comune, inclusiv UUID stocat binar.
- `backend/app/core/rate_limit.py` — limitarea cererilor sensibile.

### Modele, validare și rute

- `backend/app/models/` — tabelele SQLAlchemy: utilizatori, relații, locații, festivaluri, scene, program, restaurante, anunțuri și profiluri.
- `backend/app/schemas/` — scheme Pydantic pentru validarea requesturilor și serializarea răspunsurilor.
- `backend/app/routers/` — endpointuri REST: `auth.py`, `friends.py`, `locations.py`, `restaurants.py`, `lineup.py`, `notifications.py`, `social.py`, `features.py` și rutele admin.
- `backend/app/routers/friends.py` — cereri de prietenie, endpointul snapshot pentru locațiile autorizate și WebSocket ticket/socket.

### Servicii

- `backend/app/services/friend_service.py` — tranziții tranzacționale ale relațiilor de prietenie.
- `backend/app/services/live_location_service.py` — coordonate GPS temporare în RAM, opt-in, expirare după 90 s și limitarea frecvenței update-urilor.
- `backend/app/services/auth_service.py` — fluxuri de autentificare și creare cont.
- `backend/app/services/lineup_service.py` — reguli de business pentru festivaluri și program.
- `backend/app/services/notification_service.py` și `notification_scheduler.py` — notificări persistate și procesare programată.
- `backend/app/services/restaurant_service.py`, `marker_type_service.py`, `avatar_storage.py` — logică pentru restaurante, tipuri de marker și stocarea avatarurilor.

### WebSockets și schema bazei de date

- `backend/app/websockets/manager.py` — manager WebSocket în proces, cu conexiuni asociate utilizatorilor.
- `backend/alembic/versions/` — migrații versionate; schimbările schemei trebuie făcute doar prin Alembic.
- Live GPS nu salvează coordonate în MySQL. Migrarea provizorie pentru zone scenice a fost eliminată; baza de date nu a fost modificată pentru GPS.

## Frontend participant

- `frontend/api.js` — URL API, atașarea tokenului, refresh sesiune și metodele `get/post/put/delete`.
- `frontend/live.js` — deschide socketul autentificat cu ticket, gestionează ping/reconnect și distribuie evenimente către module.
- `frontend/index.html`, `script.js`, `style.css` — shell-ul aplicației și navigația principală.
- `frontend/auth/` — paginile și logica de login/înregistrare.
- `frontend/modules/map/map.html` — pagina hărții; încarcă o singură instanță MapLibre și modulele acesteia.
- `frontend/modules/map/map.js` — instanța MapLibre, marker-ele festivalului, selecția locațiilor și API-ul public `RevFestivalMap`.
- `frontend/modules/map/map-data.js` — încărcarea și adaptarea datelor hărții.
- `frontend/modules/map/map-live-friends.js` — Live GPS: Geolocation API după acord, marker-ele prietenilor, dialogul compact și legătura la websocket.
- `frontend/modules/map/map-heatmap.js` — layerul heatmap; rămâne separat de marker-ele de prieteni.
- `frontend/modules/map/map-compact.js` — toolbar compact pentru Live Friends și crowd heatmap.
- `frontend/modules/friends/` — Friends Hub: căutare, cereri, relații și profiluri publice.
- `frontend/modules/lineup/`, `profile/` — program/artiști și profil participant.
- `frontend/admin/` — dashboard administrativ și module de participanți, hărți, schedule, restaurante, anunțuri și setări.

## Flux Live GPS actual

1. Utilizatorul apasă „Enable Live Location”; browserul cere permisiunea GPS.
2. Frontendul obține coordonatele reale cu `navigator.geolocation` și trimite `location.share.start` și `location.update` prin socketul cu ticket one-use.
3. Backendul derivă utilizatorul din ticket, validează latitude/longitude/accuracy și pune punctul în memoria procesului.
4. Evenimentele `friend.location.update` merg numai către prietenii cu relație ACCEPTED.
5. Snapshoturile `GET /api/v1/friends/locations` și `friends.locations.request` aplică aceeași verificare server-side.
6. `location.share.stop` șterge punctul; deconectarea ultimei sesiuni îl șterge și emite `friend.location.offline`.

## Ce mai trebuie adăugat sau verificat

### Prioritate mare

- Adaugă heartbeat periodic în clientul Live GPS. `frontend/live.js` trimite ping, dar `map-live-friends.js` nu are momentan propriul heartbeat; pe hartă nu este garantat că `live.js` e încărcat în toate modurile/ordinea de inițializare.
- Adaugă test automat dedicat pentru deconectarea ultimei sesiuni și reconectarea cu partajarea activă.
- Verifică cu test browser real permisiunea GPS, marker-ele MapLibre și deplasarea continuă; testele automate backend nu pot confirma aceste interacțiuni.
- Verifică expirarea prin expirarea markerului în timp real (fără a aștepta următorul refresh periodic al snapshotului).
- Decide arhitectura pentru mai multe instanțe backend: memoria actuală este locală procesului și se golește la restart. Dacă deploymentul Railway folosește mai multe replici, este necesar un broker/cache comun temporar.

### Experiență și mentenanță

- Avatarurile Live Friends afișează inițiale; integrarea avatarurilor reale din profil trebuie făcută cu respectarea setărilor de vizibilitate.
- Listele actuale afișează prietenii care partajează, dar nu separă complet prietenii online fără sharing și offline; serverul nu expune încă prezență online persistentă.
- Stilurile Live Friends sunt în prezent injectate de modulul JS. Pot fi mutate într-un fișier CSS dedicat la următoarea intervenție de UI, fără redesign.
- Unele fișiere legacy `map-friends*.js/css` și `map-ghost*.js/css` încă există pe disc, deși nu sunt încărcate de pagina hărții; se pot șterge după verificarea că nu sunt importate de altundeva.
- Actualizează `docs/INTEGRATION.md` și instrucțiunile Railway după confirmarea numărului de instanțe și a configurării reale de deployment.

## Teste și pornire

Backend:

```powershell
cd backend
python -m pytest -q tests
python -m uvicorn app.main:app --reload
```

Frontend test:

```powershell
node --test tests/frontend-api.test.cjs
```

Pentru fluxul GPS real, rulează frontendul prin HTTPS (sau localhost pentru dezvoltare), conectează două conturi USER cu relație ACCEPTED și verifică: acordul GPS, apariția/mișcarea markerului, oprirea partajării, accesul respins pentru un al treilea cont și reconectarea socketului.

## Limitări cunoscute

- Nu a fost verificat manual într-un browser/dispozitiv GPS în această documentație.
- Stocarea RAM permite doar o singură instanță backend pentru schimbul Live GPS.
- Backendul nu poate confirma că coordonatele au provenit de la senzorul real; identitatea și drepturile sunt verificate server-side, însă clientul autentificat poate trimite coordonate false. Dacă este necesară protecție împotriva falsificării, trebuie definită o politică separată (de exemplu limite de precizie/ritm și raportare), fără logarea coordonatelor.
