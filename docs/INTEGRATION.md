# HACKSTAGE · Integrarea frontendului cu FastAPI

12 decembrie 2026 · [Contractul API](api.md) · [Instrucțiunile backendului](../backend/README.md)

## A. Rezumat

**Backendul și interfața au comunicat în Edge cu FastAPI și o bază temporară SQLite migrată la `20261212_11`. MySQL principal este încă la `20261212_07`.** Statusurile de integrare descriu fluxurile existente pe schema actuală a codului. Nu atestă funcționarea pe baza principală.

| Modul | Backend | Frontend | Integrare | Testare | Probleme |
|---|---|---|---|---|---|
| Autentificare și roluri | JWT, refresh, me, logout | Login, pagini protejate | FULLY INTEGRATED | API, Edge, Node | Fără înscriere publică |
| Friends | Relații, căutare, WebSocket | Liste, acțiuni, profil public | FULLY INTEGRATED | Două sesiuni Edge, API | Prezența online lipsește separat |
| Profil | Date, vizibilitate, avatar, favorite, realizări | Profil și editor | FULLY INTEGRATED | Edge, API | Avatarul privat este ascuns și proprietarului prin URL-ul public |
| Lineup | Festival, scene, program, proiecții, favorite | Filtre, live, Main Stage, program personal | FULLY INTEGRATED | Edge, API, WebSocket | Modificările fără eveniment depind de recitirea REST |
| Anunțuri | Publicare, programare, destinatari, citire | Editor, pop-up și preferințe | FULLY INTEGRATED | Edge, API, WebSocket | Schedulerul trebuie să ruleze |
| Notificări automate | Favorite și Main Stage | Pop-up cu artist, scenă, oră și imagine dacă există | PARTIALLY INTEGRATED | Ambele tipuri primite în Edge | Imaginea artistului nu a fost verificată vizual în popup |
| Hartă și meniuri | Locații, scene, restaurante | MapLibre GL JS și CARTO Dark Matter | PARTIALLY INTEGRATED | Markere, detalii și prețuri în Edge | Barurile nu au fost conectate. Resursele externe necesită acces la internet |
| Administrare artiști, scene, program | CRUD, arhivare, anulare | Editoare existente | FULLY INTEGRATED | Edge și API | Arhivarea păstrează istoricul |
| Administrare participanți, badge-uri | Statut, bilet, badge-uri, atribuire | Tabele și formulare | FULLY INTEGRATED | Edge și API | Crearea și ștergerea participanților lipsesc din API-ul administrativ |
| Administrare feed, setări, statistici | Moderare, configurare, rezumat | Dashboard existent | PARTIALLY INTEGRATED | Edge, API | Graficul detaliat și aplicarea setărilor private pe pagina publică nu au API public |
| Feed participant, administrare festivaluri și rapoarte sociale | Rute disponibile | Lipsesc ecranele dedicate | FRONTEND MISSING | NOT TESTED în UI | Nu s-au construit module noi |
| Locație prieteni, prezență, Ghost Mode, aglomerație, evaluări, jocuri și AI | Lipsesc rutele necesare | Demonstrații sau mesaje de indisponibilitate | BACKEND MISSING | NOT TESTED cu date reale | Interfața demonstrativă de pe hartă este marcată |
| MySQL principal | Schema 07 | Codul așteaptă 11 | BLOCKED | Inspecție în citire | Lipsesc patru migrări |

## B. Probleme și soluții

- Pagina de autentificare trimitea către o adresă inexistentă și existau legături de înregistrare publică. Loginul folosește ruta comună, iar serverul verifică rolul și sesiunea. Vechea adresă de înregistrare conduce la explicația din login.
- Paginile foloseau identități demonstrative și colecții locale incompatibile. Datele persistente vin din API. Tokenul de acces rămâne în memorie, iar tokenul de refresh se păstrează în `sessionStorage`, conform contractului. Cererile concurente cu răspuns 401 împart reînnoirea și încearcă o singură dată din nou.
- Identificatorul unei cereri de prietenie diferă de identificatorul participantului. Interfața folosește cheia cererii la acceptare, refuz și anulare. Profilul altui participant folosește doar proiecția publică. Vizibilitatea restrânsă se aplică înaintea editării, iar extinderea vizibilității după validare. Cele două operații REST nu sunt atomice.
- Răspunsurile paginilor, listele simple și răspunsurile fără corp sunt tratate separat. Salvarea unei colecții ignoră înregistrările neschimbate. Formularele blochează trimiterile concurente, iar căutările și reîncărcările întârziate nu pot înlocui date mai recente.
- Conversia orelor exclusiv în UTC producea un offset respins la salvarea concertelor. Editorul folosește fusul IANA al festivalului pentru data concertului. Anunțurile folosesc instanți UTC. Programul public folosește proiecțiile serverului pentru starea live.
- Harta utiliza coordonate demonstrative și muta automat date locale. Geometria HALO a fost păstrată. Coordonatele markerelor provin din API. Meniurile sunt cerute cu ID-ul restaurantului, iar markerul folosește ID-ul locației. Afișarea respectă moneda produsului.
- Dashboardul încărca de două ori scriptul de anunțuri. Navigarea modulelor este centralizată. Au fost reutilizate adaptoarele REST compatibile din istoricul proiectului și păstrate modificările locale ale hărții. Niciun fișier șters anterior din proiect nu a fost restaurat.

## C. Fișiere

Căile din tabel sunt relative la rădăcina proiectului. Pentru fiecare pereche HTML și JS s-au modificat atât pagina, cât și logica ei.

| Fișier | Operație și scop |
|---|---|
| `frontend/api.js` | Creat pentru Fetch, sesiuni, paginare, scrieri, proiecții de hartă și lineup |
| `frontend/live.js`, `frontend/live.css` | Create pentru protecția paginilor, conexiune, notificări și controalele integrate |
| `tests/frontend-api.test.cjs` | Creat pentru regresiile clientului API |
| `docs/INTEGRATION.md` | Creat pentru acest raport |
| `frontend/index.html`, `frontend/script.js` | Navigare, festival activ, acces și ieșire din cont |
| `frontend/auth/login.html`, `frontend/auth/register.html`, `frontend/auth/auth.js` | Login real, tratarea expirării, eliminarea înscrierii publice |
| `frontend/modules/friends/friends.html`, `friends.js` | Căutare, liste, relații, evenimente și profil public |
| `frontend/modules/profile/profile.html`, `profile.js` | Date, avatar, vizibilitate, favorite, realizări |
| `frontend/modules/lineup/lineup.html`, `lineup.js` | Program, stări live, filtre și selecții personale |
| `frontend/modules/map/map.html`, `map.js`, `map-data.js`, `map-popups.js` | Locații, program, meniuri, actualizare și detalii |
| `frontend/modules/map/map-compact.js`, `map-friends.js`, `map-heatmap.js` | Marcarea demonstrațiilor și separarea lor de datele persistente |
| `frontend/admin/index.html`, `frontend/admin/script.js` | Autorizare, navigare, statistici, activitate |
| `frontend/admin/modules/festival-map/map.js` | Marcaje, scene, schimbare Main Stage și restaurante |
| `frontend/admin/modules/restaurants/restaurants.js` | Încărcare și înlocuire tranzacțională a meniurilor |
| `frontend/admin/modules/artists/artists.js`, `frontend/admin/modules/schedule/schedule.js` | Artiști și program pe festival |
| `frontend/admin/modules/announcements/announcements.js` | Editor, categorie, prioritate, publicare, audiență și arhivare |
| `frontend/admin/modules/badges/badges.js`, `frontend/admin/modules/participants/participants.js` | Administrare badge-uri, atribuire, statut și tip de bilet |
| `frontend/admin/modules/feed/feed.js`, `frontend/admin/modules/settings/settings.js` | Moderare și configurare prin API |

Nu am adăugat pachete, modele, tabele, migrări sau rute în această etapă. Modificările backend și cele din `docs/api.md` existau la începutul integrării. Nu am făcut commit sau push.

## D. Integrarea HTTP

Au fost comparate contractul, routerele și rezultatul `app.openapi()`. După normalizarea parametrilor de cale, a prefixului și a metodelor grupate, cele 127 de combinații distincte metodă–rută documentate sub `/api/v1` există. OpenAPI include suplimentar `GET /health`. WebSocket este verificat în router, separat de OpenAPI. Comparația rutelor nu reprezintă executarea tuturor operațiilor.

Toate căile de mai jos au prefixul `/api/v1`.

| Funcție | Apeluri folosite |
|---|---|
| Acces | `POST /auth/login`, `POST /auth/refresh`, `GET /auth/me`, `POST /auth/logout` și variantele `/admin/auth` pentru reînnoire, verificare și logout ADMIN |
| Friends | `GET /friends`, `GET /friends/search?q=…`, `GET /friends/requests/incoming`, `GET /friends/requests/outgoing`, `POST /friends/requests/{user_id}`, `POST /friends/requests/{request_id}/accept` sau `/reject`, `DELETE /friends/requests/{request_id}`, `DELETE /friends/{user_id}` |
| Profil | `GET/PATCH /participants/me`, `PATCH /participants/me/visibility`, `POST /participants/me/avatar` multipart cu câmpul `file`, `GET /participants/{id}/public-profile`, URL-ul avatarului primit de la API, `GET /participants/me/achievements` |
| Lineup | GET pe `/festivals/active`, `/artists`, `/stages`, `/schedule`, `/performances/current`, `/performances/upcoming`, `/main-stage`, `/participants/me/favorite-artists`, `/participants/me/schedule`. POST și DELETE pe `/artists/{id}/favorite` și `/participants/me/schedule/{id}` |
| Notificări | `GET /notifications/me`, `GET /notifications/me/unread`, `PATCH /notifications/{id}/read`, `GET/PATCH /notifications/preferences` |
| Hartă | GET și POST pe `/locations`, `/restaurants`, `/admin/stages`. PATCH și DELETE pe resursa cu ID. GET și PUT pe `/restaurants/{restaurant_id}/menu` |
| Administrare | GET și POST pe `/admin/artists`, `/admin/schedule/events`, `/admin/notifications`, `/admin/badges`. PATCH și DELETE pe resursa cu ID. Publicarea folosește câmpul `status` permis la creare sau editare |
| Participanți | `GET /participants`, `PATCH /admin/participants/{id}`, `POST /admin/badges/{id}/award` |
| Dashboard | `GET /admin/dashboard`, `GET/POST /admin/activity`, `GET /admin/settings`, `PUT /admin/settings/{key}`, `GET /admin/social/posts`, `POST /admin/social/posts/{id}/moderate?status=…` |

## E. WebSocket

O conexiune pentru fiecare pagină de participant autentificată. `POST /api/v1/friends/ws-ticket` emite un ticket de unică folosință. Clientul deschide `/api/v1/friends/ws?ticket=…`, trimite `ping` la 25 s și urmărește `pong`. La pierderea conexiunii, timpul dintre încercări crește până la aproximativ 30 s. Fiecare încercare cere un ticket nou. Logoutul și ieșirea din pagină opresc conexiunea și temporizatoarele.

- Evenimentele `friends.request_received`, `friends.request_accepted`, `friends.request_rejected`, `friends.request_cancelled` și `friends.friend_removed` declanșează recitirea relațiilor.
- `lineup.performance_created`, `lineup.performance_updated`, `lineup.performance_cancelled` și `lineup.main_stage_changed` actualizează programul și harta.
- `announcement.published`, `announcement.updated`, `announcement.deactivated`, `notification.created`, `notification.read`, `artist.performance_approaching` și `main_stage.artist_changed` declanșează verificarea listei persistente de notificări necitite. Clientul elimină duplicatele după ID, verifică actualitatea concertelor, afișează automat mesajul și salvează citirea la închidere. Se verifică din nou datele prin REST după reconectare.
- Managerul existent distribuie evenimente doar în procesul curent. Testele au rulat cu un singur proces Uvicorn.

## F. Baza de date

Verificările `alembic current`, `heads`, `history` și inspecția SQLAlchemy au arătat un singur cap de migrare la `20261212_11`. MySQL 8.0.46, schema `hackstage`, are reviziile 01–07. Nu am găsit o bază MySQL HACKSTAGE de test dedicată și autorizată. Nu am modificat date reale, nu am resetat baza și nu am aplicat migrări pe MySQL.

| Revizie lipsă | Diferențe relevante față de modele |
|---|---|
| `20261212_08` | `friendships`, `websocket_tickets`, relațiile cu utilizatorii și unicitatea perechii de prieteni |
| `20261212_09` | `participant_profiles.display_name`, `bio`, `avatar_url`, `visibility` |
| `20261212_10` | `festivals`, `stages.festival_id`, `performances.festival_id`, cheile externe ale festivalului, unicitatea perechii festival–locație și referința compusă festival–scenă |
| `20261212_11` | `announcements.target_scope`, `published_at`, `announcement_recipients`, `notifications`, `user_notifications`, relațiile de livrare și deduplicare |

Nu au apărut alte chei externe sau constrângeri unice lipsă la comparația tabelelor existente cu modelele. Compatibilitatea completă pe MySQL după upgrade rămâne neverificată.

## G. Testare

| Verificare | Trecute | Eșuate la final | Neexecutate |
|---|---:|---:|---:|
| Pytest backend, inclusiv API și WebSocket | 47 | 0 | 0 |
| Node, regresii client API | 7 | 0 | 0 |
| Edge, grupuri de verificări de mai jos | 16 | 0 | Vezi limitările |
| MySQL, inspecție în citire | 1 | 0 | 1 flux integral de scriere pe MySQL migrat |

**54 de teste automate** în suitele proiectului. Testele API și WebSocket din Pytest sunt incluse în cele 47. Un avertisment Starlette semnalează deprecierea integrării TestClient cu HTTPX. Nu s-au schimbat dependențele. Testele Node folosesc răspunsuri controlate numai în procesul de testare.

Verificările de browser au folosit Edge prin Playwright, FastAPI local, SQLite temporar, trei conturi temporare și contexte de browser separate. Numerele de mai jos grupează verificările efectuate în mai multe rulări. Nu reprezintă o suită Playwright livrată în proiect.

1. Login USER și ADMIN, redirecționare, refresh la schimbarea paginii, logout pentru ambele roluri.
2. Acces direct neautentificat, acces administrativ refuzat cu 403, rol modificat în browser și sesiune invalidă respinse cu 401.
3. Editare profil, încărcare avatar, reîncărcare și persistența profilului la autentificarea următoare.
4. Bio ascuns, profil privat cu 404, revenire la profil public și controlul câmpurilor returnate.
5. Căutare, cerere trimisă și primită, anulare, respingere, acceptare, profil de prieten și eliminare cu sincronizare între două sesiuni.
6. Creare, modificare și arhivare artist.
7. Creare, editare, ascundere și reactivare scenă, schimbare Main Stage observată în cealaltă sesiune.
8. Creare concert, modificare, anulare, draft ascuns și publicare. Programul a reacționat fără reîncărcarea paginii.
9. Adăugare la favorite și în programul personal, apoi verificarea persistenței după refresh.
10. Ambele notificări automate primite cu numele artistului, scena și ora.
11. Anunț selectiv și general, editare, dezactivare, citire, verificarea destinatarului exclus și a deduplicării.
12. Închidere forțată a socketului, reconectare, publicare cât timp clientul era offline și recuperare după revenire.
13. Anunț programat prin API și afișat la momentul corect, dispariție la expirare și la arhivare, persistența preferinței pentru minutele de notificare.
14. Stil CARTO încărcat, două markere afișate, deschidere detalii, creare, editare și ascundere punct de informare. Creare și actualizare restaurant, produs și preț, eliminare meniu și ascundere restaurant.
15. Creare, editare, atribuire și dezactivare badge, afișarea realizării în profil, VIP, suspendare și reactivare participant.
16. Setări persistente, moderarea unei postări de test prin aprobare, ascundere și eliminare, verificări la lățimi de 390 și 1350 px. La 390 px nu s-a detectat depășirea lățimii documentului pe paginile verificate.

Verificările statice au inclus sintaxa scripturilor JavaScript, structura paginilor, apelurile API, încărcarea modulelor și `git diff --check -- frontend`. În primele rulări au existat erori de sintaxă, selecții ambigue în test, clicuri pe un marker în afara cadrului și depășiri de timp la navigare. Verificările respective au fost reluate cu succes. La întreruperea conexiunilor serverul temporar Windows a înregistrat și `ConnectionResetError 10054`. Serverul a fost oprit.

## H. Ce rămâne

- Aplicarea celor patru revizii pe MySQL necesită aprobare explicită. Pentru verificări de scriere este necesară o bază MySQL de test separată. Nu au fost folosite conturile reale.
- Nu s-au verificat în browser fiecare categorie de marker, tragerea unui marker, poza artistului în notificare, fiecare formular de export, toate combinațiile de filtre sau toate rezoluțiile. Nu au fost executate teste de încărcare ori multi-proces.
- Modificările de hartă și catalog fără eveniment se văd la recitirea REST. Retragerea unui concert publicat în starea `DRAFT` nu emite eveniment în backendul existent. Programul se resincronizează periodic și la reconectare. Anularea emite eveniment imediat.
- Preferințele administrative nu sunt expuse participanților prin `/admin/settings`. Nu au fost adăugate rute pentru configurarea publică, prezență, locație partajată, aglomerație, evaluări sau funcțiile fără ecrane existente.
- Integrarea dedicată barurilor și consumului de alcool a rămas în afara implementării. Restaurantele și meniurile alimentare au fost verificate separat.

## I. Pornire și verificare locală

Din rădăcina proiectului, în PowerShell, cu mediul virtual existent și `backend/.env` configurat pentru baza dorită, verifică mai întâi revizia.

```powershell
Set-Location .\backend
.\.venv\Scripts\python.exe -m alembic current
.\.venv\Scripts\python.exe -m alembic heads
.\.venv\Scripts\python.exe -m alembic history
```

**Numai după aprobarea explicită a migrării bazei vizate**, din `backend`, comanda necesară pentru 08–11 este următoarea. Nu a fost executată pe MySQL.

```powershell
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m alembic current
```

Pentru backend, din `backend`, folosește un singur proces. Opțiunea de mai jos evită înregistrarea ticketelor temporare din URL în jurnalul de acces Uvicorn.

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --no-access-log
```

Pentru frontend, din rădăcina proiectului într-un al doilea terminal, servește doar directorul public.

```powershell
.\backend\.venv\Scripts\python.exe -m http.server 5500 --bind 127.0.0.1 --directory frontend
```

Deschide [aplicația locală](http://127.0.0.1:5500/) sau [loginul](http://127.0.0.1:5500/auth/login.html). Originea locală este permisă de CORS. Pentru altă destinație, `window.HACKSTAGE_API_BASE_URL` poate fi definit înaintea încărcării `api.js`.

Testele se execută din rădăcina proiectului cu Node și mediul virtual existent.

```powershell
node --test tests/frontend-api.test.cjs
Set-Location .\backend
.\.venv\Scripts\python.exe -m pytest -q
```
