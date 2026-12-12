# HACKSTAGE Frontend

Frontend-ul folosește HTML, CSS și JavaScript Vanilla. Pagina admin și aplicația participantului folosesc același client API din `auth/auth.js`, același API FastAPI și aceleași date MySQL. Hartă MapLibre existentă este reutilizată în ambele interfețe.

## Configurare

Editează `frontend/config.js` pentru URL-ul backend-ului. `API_BASE_URL` este origin-ul backend-ului, fără sufixul `/api/v1`:

```js
window.HACKSTAGE_CONFIG = Object.freeze({
  API_BASE_URL: "http://localhost:8000",
  API_V1_PREFIX: "/api/v1",
  REQUEST_TIMEOUT_MS: 15000
});
```

Nu pune aici parole MySQL, secrete JWT sau alte credențiale. Frontend-ul nu are Demo Mode și nu folosește LocalStorage ca sursă principală pentru datele API. Browser storage este folosit doar pentru importul explicit al unor locații vechi și pentru comportamente locale necritice.

## Pornire locală

1. Pornește backend-ul și MySQL conform [backend/README.md](../backend/README.md).
2. Din directorul proiectului servește frontend-ul pe portul permis de CORS:

```powershell
py -m http.server 5500 --directory frontend
```

3. Deschide `http://localhost:5500/auth/login.html`.

Pagina admin este `http://localhost:5500/admin/index.html`; aplicația participantului este `http://localhost:5500/app/dashboard.html`. Ambele verifică sesiunea și rolul prin API înainte să afișeze conținutul protejat. Conturile trebuie provisionate în backend; înregistrarea publică nu este activă.

## Module conectate

- Festival Map/MapLibre: locations și restaurante din API; operațiile admin salvează în backend.
- Restaurants/Menu: produse, prețuri, disponibilitate, monedă și câmpurile opționale de categorie/imagine sunt salvate prin API.
- Artists, stages și performances: liste și modificări prin rutele API admin/public.
- Announcements: CRUD admin, notificări utilizator și confirmări de citire.
- Participants și badges: profilurile și awards sunt gestionate în backend cu verificare de rol.
- Community feed și Festival Wall: moderare, likes și setări persistate prin API.
- Admin overview/activity: statistici calculate în backend și evenimente salvate după confirmarea operației.
- Participant app: hartă, program, artiști, anunțuri, badge-uri și profil.

## Verificări

Sintaxa JavaScript se poate verifica din directorul proiectului:

```powershell
Get-ChildItem frontend -Recurse -Filter *.js | ForEach-Object { node --check $_.FullName }
```

API contractul și permisiunile sunt documentate în [docs/api.md](../docs/api.md).

Status verificări Phase 2:

- **TESTED — Browser:** login invalid este respins; fără sesiune, paginile ADMIN și USER redirecționează la login; consola browserului nu a raportat erori pentru aceste verificări.
- **TESTED — API/MySQL:** metodele și căile statice folosite de frontend au fost comparate cu OpenAPI; toate cele 54 de apeluri identificate au o rută și o metodă existente.
- **PARTIALLY TESTED — Browser:** nu s-au rulat fluxuri cu login reușit sau formulare CRUD, fiindcă nu au fost furnizate credențiale valide pentru conturi existente. Nu au fost inventate credențiale pentru aplicația locală.
- **NOT IMPLEMENTED:** înregistrarea publică, Friends/live location, jocurile, comentariile, upload-ul media și WebSockets. Formularele de autentificare nu creează conturi; utilizatorii sunt provisionați de organizatori.

Validarea API/MySQL CRUD a folosit o schemă temporară separată, aplicată cu Alembic și eliminată după verificare. Baza locală `hackstage` nu a primit date de test. Testele automate backend folosesc SQLite temporară; REST/MySQL a fost verificat separat.

REST este disponibil; notificările WebSocket și serviciul de upload pentru media nu sunt implementate.
