# HACKSTAGE Backend

Backend-ul HACKSTAGE folosește FastAPI și SQLAlchemy 2.0 cu MySQL 8.0+ prin PyMySQL. Endpoint-urile health nu depind de baza de date; rutele de date necesită MySQL.

## Tehnologii

- Python 3.11+
- FastAPI și Uvicorn
- SQLAlchemy 2.0 și PyMySQL pentru MySQL 8.0+
- Pydantic v2 și Pydantic Settings
- PyJWT, `pwdlib[argon2]` pentru JWT și Argon2id
- Alembic pentru migrații
- `tzdata` pentru timezone-uri IANA pe Windows și în medii fără bază de zone
- Pytest, HTTPX și FastAPI TestClient

## Structură

```text
backend/
├── app/
│   ├── core/       # configurare și sesiuni SQLAlchemy
│   ├── models/     # modele SQLAlchemy
│   ├── routers/    # rute FastAPI
│   ├── schemas/    # scheme Pydantic
│   ├── services/   # logică de business
│   └── main.py
├── alembic/        # configurare și versiuni de migrații
├── tests/
├── .env.example
├── alembic.ini
└── requirements.txt
```

## Instalare pe Windows (PowerShell)

Folosește Python 3.11 sau o versiune mai nouă:

```powershell
cd backend
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
Copy-Item .env.example .env
```

Editează `backend\.env` și înlocuiește datele demonstrative cu valorile locale. Fișierul `.env` nu trebuie comis în Git.

## MySQL

Instalează și pornește MySQL Server 8.0 sau mai nou. Creează baza de date cu un client MySQL:

```sql
CREATE DATABASE hackstage
CHARACTER SET utf8mb4
COLLATE utf8mb4_unicode_ci;
```

Setează `DATABASE_URL` în `.env`, folosind driverul PyMySQL și charset-ul UTF8MB4:

```env
DATABASE_URL=mysql+pymysql://root:password@localhost:3306/hackstage?charset=utf8mb4
```

Înlocuiește utilizatorul și parola demonstrative cu propriile credențiale locale. Codul nu creează automat tabele. Modelele folosesc InnoDB și UTF8MB4; toate schimbările de schemă sunt gestionate prin Alembic.

## Pornirea API-ului

Din directorul `backend`, cu mediul virtual activ:

```powershell
uvicorn app.main:app --reload
```

În development, Swagger este disponibil la `http://127.0.0.1:8000/docs`, iar OpenAPI la `http://127.0.0.1:8000/openapi.json`.

Endpoint-uri disponibile:

- `GET http://127.0.0.1:8000/health`
- `GET http://127.0.0.1:8000/api/v1/health`
- Autentificare USER/ADMIN și sesiuni refresh.
- Locații, markere tipizate, restaurante și meniuri cu prețuri DECIMAL.
- Artiști, festivaluri, scene, lineup, program și liste de favorite.
- Cereri de prietenie, relații canonice, căutare participant și evenimente WebSocket prin ticket temporar.
- Anunțuri, profiluri participante cu vizibilitate și avatar validat, și badge-uri.
- Feed social, moderare, setări, statistici și activitate dashboard.

## Anunțuri și notificări inteligente

Anunțurile administrative folosesc modelele existente `Announcement` și `AnnouncementRead`. Audiența și livrarea sunt persistate în `announcement_recipients`; anunțurile cu audiență `ALL` păstrează o listă de destinatari la momentul publicării, iar publicarea către ID-uri explicite este limitată la 500 de conturi active cu rol USER. Grupurile nu sunt disponibile în modelul actual de conturi.

După commit-ul anunțului și al destinatarilor, API-ul trimite `announcement.published` prin socketul Friends autentificat. Modificările și arhivarea emit `announcement.updated` și `announcement.deactivated`. Dacă utilizatorul este offline, `GET /api/v1/notifications/me` și `GET /api/v1/notifications/me/history` recuperează livrările persistate. Citirea este înregistrată per utilizator; administratorii pot consulta statisticile cu `/api/v1/admin/notifications/{id}/stats`.

Notificările automate sunt separate în modelele `Notification` și `UserNotification`, cu cheie de eveniment unică și status de citire per utilizator. Schedulerul API verifică anunțurile programate, concertele artiștilor favoriți și actul curent de pe Main Stage. Starea din MySQL permite reluarea verificărilor la restart și previne livrările duplicate. Preferințele se păstrează în `participant_profiles.preferences.notifications`; implicit, reminderele de artist sunt trimise cu 30 de minute înainte, configurabil între 5 și 120 de minute.

Schedulerul pornește automat cu aplicația. Pentru testare sau execuții controlate se poate opri din `.env`:

```env
NOTIFICATION_SCHEDULER_ENABLED=true
NOTIFICATION_SCHEDULER_INTERVAL_SECONDS=10
```

Migrarea `20261212_11` adaugă audiențele și livrările persistente. Genereaz-o/verific-o înainte de aplicare și nu o aplica pe baza principală fără să verifici ținta Alembic. Managerul WebSocket este local procesului; pentru mai multe instanțe, livrările rămân persistente/idempotente, dar broadcast-ul necesită ulterior un broker comun pentru a ajunge la conexiunile celorlalte procese.

Contractul, toate rutele și permisiunile sunt documentate în [docs/api.md](../docs/api.md). OpenAPI este disponibil la `/openapi.json` în development.

Avatarurile acceptă imagini JPEG, PNG sau WebP de cel mult 5 MB. Fișierele sunt decodate și re-encodate în procesul API, apoi stocate în `UPLOAD_DIR/avatars` (implicit `backend/uploads/avatars`); baza de date păstrează doar URL-ul avatarului. Configurează un director persistent, fără permisiune de execuție pentru fișiere, în deployment.

## Teste

Din directorul `backend`:

```powershell
pytest
```

Testele API folosesc TestClient; cele de autentificare rulează pe o bază SQLite temporară și nu ating baza MySQL de development.

## Alembic

Comenzile se rulează din `backend`, cu `.env` configurat:

```powershell
alembic history
alembic current
alembic revision --autogenerate -m "descriere"
alembic upgrade head
alembic downgrade -1
```

`alembic current`, `upgrade` și `downgrade` au nevoie de un server MySQL accesibil. Migrațiile `20261212_01`–`20261212_12` creează autentificarea, locațiile/restaurantele/meniurile, marker-ele, artiștii, festivalurile și programul, anunțurile, profilurile participante, badge-urile, feed-ul social, setările și activitatea admin, prieteniile, lineup-ul asociat festivalurilor, livrările de notificări și tabela istorică `friend_presences`. Migrarea `20261212_10` seed-uiește festivalul implicit și leagă de el scenele și performances deja existente. Migrațiile sunt aditive; verifică ținta și revizia curentă înainte de aplicarea pe o bază existentă. Verifică manual SQL-ul înainte de aplicare.

Migrarea lineup generează SQL MySQL offline și a fost verificată cu upgrade/downgrade pe SQLite temporar. Nu a fost aplicată pe `hackstage`; serverul este la revizia `20261212_07`, iar schemele de test HACKSTAGE nu sunt configurate.

## Autentificare și utilizatori

`POST /api/v1/auth/register` creează un cont USER cu email, username și parolă și autentifică participantul. Administratorii se creează prin CLI-ul de mai jos. Parolele sunt hash-uite cu Argon2id. Access token-urile sunt JWT semnate și expiră implicit în 30 de minute. Refresh token-urile sunt valori aleatoare opace. În tabela `refresh_sessions` se păstrează doar hash-ul SHA-256.

Configurează valorile JWT în `.env` înainte de emiterea token-urilor:

```env
JWT_SECRET_KEY=<secret-aleator-de-cel-putin-32-caractere>
JWT_ALGORITHM=HS256
ACCESS_TOKEN_EXPIRE_MINUTES=30
REFRESH_TOKEN_EXPIRE_DAYS=7
LOGIN_RATE_LIMIT_PER_MINUTE=5
```

Generează un secret local în PowerShell și copiază rezultatul în `.env`:

```powershell
[Convert]::ToBase64String([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(48))
```

Aplică migrația de autentificare din directorul `backend`:

```powershell
alembic upgrade head
```

Creează un administrator printr-un prompt interactiv. Parola nu este afișată în terminal și trebuie să aibă 12–128 de caractere:

```powershell
python -m app.cli create-admin
```

Rutele de autentificare sunt disponibile la `/api/v1/auth/login`, `/api/v1/auth/me`, `/api/v1/auth/refresh`, `/api/v1/auth/logout` și căile corespunzătoare `/api/v1/admin/auth/...`. Swagger la `http://127.0.0.1:8000/docs` afișează schemele request și response.

Logout revocă sesiunea refresh transmisă și răspunde cu HTTP 204. JWT-urile de access deja emise nu sunt revocate imediat și rămân valabile până la expirarea lor; fiecare request verifică totuși că utilizatorul este activ și citește rolul din MySQL. Limitarea login permite cinci încercări per IP în fiecare minut, în procesul API curent. Este locală procesului; pentru mai mulți workeri sau instanțe, configurează o limită comună la reverse proxy ori adaugă un mecanism comun înainte de scalare. Folosește HTTPS în producție și configurează tratarea proxy-urilor de încredere la nivelul deployment-ului.

Testele API folosesc o bază SQLite temporară și nu ating baza MySQL de development. Migrația profilului `20261212_09` generează SQL MySQL offline; aplicarea și verificarea persistenței pe o schemă temporară necesită permisiuni CREATE/USE pentru scheme noi, care lipsesc din contul configurat.

Verificări MySQL de integrare (12 decembrie 2026): MySQL 8.0.46 a fost testat pe scheme temporare separate, cu migrații până la `20261212_08`. Verificările au inclus autentificare, roluri, CRUD, prietenii, ticket WebSocket de unică folosință și tranzacții. Schemele și conturile de test au fost eliminate; baza `hackstage` nu a fost modificată cu date de test.
