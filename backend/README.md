# HACKSTAGE Backend

Fundația API-ului HACKSTAGE este construită cu FastAPI și SQLAlchemy 2.0. MySQL 8.0+ este baza de date vizată, accesată sincron prin PyMySQL. Endpoint-urile health nu depind de baza de date; aplicația poate porni când MySQL este oprit.

## Tehnologii

- Python 3.11+
- FastAPI și Uvicorn
- SQLAlchemy 2.0 și PyMySQL pentru MySQL 8.0+
- Pydantic v2 și Pydantic Settings
- PyJWT, `pwdlib[argon2]` pentru JWT și Argon2id
- Alembic pentru migrații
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

Înlocuiește utilizatorul și parola demonstrative cu propriile credențiale locale. Codul nu verifică MySQL la pornirea API-ului și nu creează automat tabele. Tabelele viitoare vor folosi InnoDB și UTF8MB4 prin opțiunile bazei declarative și toate schimbările de schemă vor fi gestionate prin Alembic.

## Pornirea API-ului

Din directorul `backend`, cu mediul virtual activ:

```powershell
uvicorn app.main:app --reload
```

În development, Swagger este disponibil la `http://127.0.0.1:8000/docs`, iar OpenAPI la `http://127.0.0.1:8000/openapi.json`.

Endpoint-uri disponibile:

- `GET http://127.0.0.1:8000/health`
- `GET http://127.0.0.1:8000/api/v1/health`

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

`alembic current`, `upgrade` și `downgrade` au nevoie de un server MySQL accesibil. Migrațiile curente creează autentificarea, locațiile, restaurantele, meniurile și tabelele de tip marker (`stages`, `bars`, `toilets`, `medical_points`, `entrances`, `parking_areas`, `info_points`, `other_locations`). Verifică manual orice migrație autogenerată înainte de aplicare.

## Autentificare și utilizatori

Nu există endpoint public de înregistrare. Conturile sunt provisionate printr-un proces intern; administratorii se creează prin CLI-ul de mai jos. Parolele sunt hash-uite cu Argon2id. Access token-urile sunt JWT semnate și expiră implicit în 30 de minute. Refresh token-urile sunt valori aleatoare opace; în tabela `refresh_sessions` se păstrează doar hash-ul SHA-256.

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

Testele de autentificare folosesc o bază SQLite temporară și nu ating baza MySQL de development. Migrația este verificată prin generarea SQL-ului MySQL offline în Alembic; aplicarea ei necesită o bază MySQL accesibilă.
