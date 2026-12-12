# AGENTS.md – HACKSTAGE

## 1. DESCRIEREA PROIECTULUI

HACKSTAGE este o aplicație web destinată festivalurilor, construită pentru a oferi participanților o experiență interactivă și pentru a permite administratorilor să gestioneze activitățile festivalului.

Aplicația va include:

- Hartă interactivă personalizată a festivalului.
- Locații și puncte de interes.
- Scene și programul artiștilor.
- Restaurante, baruri și meniuri.
- Sistem de recenzii pentru locații.
- Friends Hub și partajarea voluntară a locației în timp real.
- Crowd Heatmap pentru vizualizarea aglomerației.
- Sistem de anunțuri și notificări.
- Dashboard administrativ.

Backend-ul trebuie construit modular, securizat, scalabil și ușor de întreținut.

---

## 2. TEHNOLOGII OBLIGATORII

### Backend

- Python 3.11+
- FastAPI
- Uvicorn
- SQLAlchemy 2.0
- Pydantic v2
- Pydantic Settings
- Alembic

### Baza de date

- MySQL 8.0+
- PyMySQL – driver Python pentru MySQL
- InnoDB – engine pentru tabele
- UTF8MB4 – encoding pentru caractere Unicode

### Testare

- Pytest
- HTTPX
- FastAPI TestClient

### Frontend

- HTML
- CSS
- JavaScript Vanilla
- Leaflet pentru harta interactivă

Nu introduce React, Next.js, Vue sau Angular fără aprobarea explicită a utilizatorului.

---

## 3. REGULA PRINCIPALĂ: API CONTRACT

Fișierul `docs/API.md` reprezintă sursa oficială de adevăr pentru comunicarea dintre frontend și backend.

Înainte de orice implementare:

1. Citește `AGENTS.md`.
2. Citește `docs/API.md`.
3. Analizează codul existent.
4. Verifică dacă implementarea respectă contractul API.

Nu modifica arbitrar:

- Endpoint-uri.
- HTTP methods.
- Denumiri de câmpuri.
- Structuri JSON.
- Coduri de răspuns.
- Permisiuni.
- Relații dintre entități.

Dacă este necesară modificarea contractului API, explică motivul și solicită aprobarea înainte de schimbare.

Frontend-ul și backend-ul trebuie să poată fi dezvoltate independent, respectând același contract.

---

## 4. ARHITECTURA BACKEND

Backend-ul trebuie organizat modular.

Structura recomandată:

```text
backend/
│
├── app/
│   ├── main.py
│   │
│   ├── core/
│   │   ├── config.py
│   │   ├── database.py
│   │   ├── security.py
│   │   └── dependencies.py
│   │
│   ├── models/
│   ├── schemas/
│   ├── routers/
│   ├── services/
│   ├── repositories/
│   └── websockets/
│
├── alembic/
├── tests/
├── .env
├── .env.example
├── .gitignore
├── alembic.ini
└── requirements.txt
```

### Responsabilitățile directoarelor

**core/**
- Configurație.
- Conexiune la baza de date.
- Securitate.
- Dependențe comune.

**models/**
- Modele SQLAlchemy.
- Definirea tabelelor și relațiilor.

**schemas/**
- Scheme Pydantic.
- Validarea request-urilor și response-urilor.

**routers/**
- Endpoint-urile FastAPI.
- Definirea rutelor HTTP.

**services/**
- Logica de business.
- Validări complexe.
- Operații între mai multe entități.

**repositories/**
- Accesul la date.
- Interogări SQLAlchemy reutilizabile.

**websockets/**
- Conexiuni WebSocket.
- Gestionarea evenimentelor în timp real.

Nu introduce logica de business direct în routere atunci când aceasta poate fi separată într-un service.

---

## 5. REGULI MYSQL

MySQL este baza de date oficială a proiectului.

Toate modelele și interogările trebuie să fie compatibile cu MySQL 8.0+.

### Configurarea conexiunii

Folosește SQLAlchemy 2.0 cu driverul PyMySQL.

Formatul URL-ului:

```env
DATABASE_URL=mysql+pymysql://root:password@localhost:3306/hackstage?charset=utf8mb4
```

Nu introduce datele de conectare direct în cod.

### Reguli obligatorii

1. Folosește InnoDB pentru tabele.
2. Folosește UTF8MB4 pentru suport Unicode.
3. Definește Foreign Keys pentru relațiile dintre tabele.
4. Folosește constrângeri UNIQUE unde sunt necesare.
5. Definește indexuri pentru coloanele folosite frecvent în filtre și căutări.
6. Folosește tranzacții pentru operații care modifică mai multe tabele.
7. Folosește Alembic pentru toate modificările schemei bazei de date.
8. Nu utiliza `Base.metadata.create_all()` în producție.
9. Nu crea tabele manual în afara sistemului de migrații.
10. Nu șterge date prin cascade fără să verifici consecințele.

### Tipuri de date

Folosește tipurile SQL potrivite:

| Date | Tip recomandat |
|---|---|
| ID numeric | BIGINT |
| Email | VARCHAR |
| Parolă hash | VARCHAR |
| Text scurt | VARCHAR |
| Text lung | TEXT |
| Prețuri | DECIMAL |
| Coordonate | DECIMAL sau DOUBLE, în funcție de precizia necesară |
| Boolean | BOOLEAN |
| Date calendaristice | DATETIME |
| Date structurate | JSON |

Pentru prețuri folosește `DECIMAL`, niciodată `FLOAT` sau `DOUBLE`.

În Python utilizează `Decimal` pentru valorile monetare.

### Relații

- Folosește Foreign Keys.
- Definește explicit cardinalitatea relațiilor.
- Evită relațiile circulare inutile.
- Folosește `relationship()` SQLAlchemy când este necesar.
- Verifică integritatea referențială.

### Performanță

- Evită interogările N+1.
- Folosește eager loading când este justificat.
- Adaugă indexuri pentru filtre frecvente.
- Folosește paginare pentru liste mari.
- Nu încărca toate înregistrările fără limită.

---

## 6. REGULI SQLALCHEMY 2.0

Folosește stilul modern SQLAlchemy 2.0.

Preferă:

- `DeclarativeBase`.
- `Mapped`.
- `mapped_column`.
- `select()`.
- `Session.execute()`.
- `Session.scalars()`.

Evită API-urile vechi SQLAlchemy 1.x.

Modelele trebuie să aibă:

- Tipuri explicite.
- Primary Keys.
- Foreign Keys.
- Constrângeri.
- Indexuri.
- Relații corecte.

Nu amesteca implementări asincrone și sincrone fără un motiv arhitectural clar.

Pentru proiect folosim inițial SQLAlchemy sincron cu PyMySQL.

---

## 7. MIGRAȚII ALEMBIC

Alembic este singurul mecanism oficial pentru modificarea structurii bazei de date.

Reguli:

- Fiecare modificare de schemă trebuie să aibă migrație.
- Migrațiile trebuie să fie versionate în Git.
- Nu modifica migrații deja aplicate fără o justificare serioasă.
- Verifică atât `upgrade()`, cât și `downgrade()`.
- Verifică migrațiile generate automat.
- Nu presupune că autogenerate produce întotdeauna migrații corecte.

Comenzile principale:

```bash
alembic revision --autogenerate -m "description"
alembic upgrade head
alembic downgrade -1
alembic history
alembic current
```

---

## 8. AUTENTIFICARE ȘI SECURITATE

Sistemul trebuie să utilizeze JWT pentru autentificare.

Rolurile principale:

- USER
- ADMIN

Reguli:

- Parolele trebuie stocate folosind hashing securizat.
- Nu stoca parole în format text.
- Verifică token-urile pe backend.
- Aplică verificări de permisiuni la fiecare endpoint protejat.
- Nu considera datele trimise de frontend ca fiind de încredere.
- Nu permite utilizatorilor să își atribuie singuri roluri administrative.
- Nu expune informații sensibile în răspunsurile API.
- Nu include parole sau token-uri în loguri.

Pentru operațiile care depind de utilizatorul autentificat, identifică utilizatorul din contextul de autentificare, nu dintr-un `user_id` trimis arbitrar de client.

### WebSocket Security

Browser WebSocket API nu permite setarea liberă a headerelor Authorization.

Pentru autentificarea WebSocket folosește sistemul cu ticket temporar:

1. Clientul solicită un WebSocket ticket.
2. Backend-ul verifică utilizatorul.
3. Backend-ul generează un ticket temporar, cu utilizare unică.
4. Clientul folosește ticket-ul pentru conexiunea WebSocket.
5. Backend-ul validează ticket-ul înainte de acceptarea conexiunii.

Nu transmite JWT-uri de lungă durată în URL.

---

## 9. REGULI WEBSOCKETS

WebSockets vor fi utilizate pentru funcționalități în timp real:

- Friends Live Location.
- Crowd Heatmap.
- Anunțuri live.
- Actualizări relevante pentru utilizatori.

Reguli:

- Gestionează conexiunile într-un mod centralizat.
- Gestionează deconectările.
- Verifică autentificarea.
- Verifică permisiunile.
- Validează mesajele primite.
- Gestionează erorile.
- Nu trimite date către utilizatori neautorizați.

Nu folosi WebSockets pentru operații CRUD obișnuite care pot fi realizate prin REST API.

REST rămâne mecanismul principal pentru operațiile standard.

---

## 10. CONFIDENȚIALITATEA LOCAȚIEI

Partajarea locației între prieteni trebuie să fie voluntară.

Reguli:

- Utilizatorul trebuie să poată activa și dezactiva partajarea.
- Locația nu trebuie expusă fără permisiune.
- Doar prietenii autorizați pot vedea locația partajată.
- Nu expune coordonatele individuale prin Crowd Heatmap.
- Crowd Heatmap trebuie să utilizeze date agregate pe zone.
- Nu păstra istoricul locațiilor mai mult decât este necesar pentru funcționalitate.

Securitatea și confidențialitatea au prioritate față de actualizările în timp real.

---

## 11. REGULI API

Toate endpoint-urile trebuie să respecte `docs/API.md`.

Prefix standard:

```text
/api/v1
```

Reguli:

- Folosește metodele HTTP corecte.
- Returnează coduri HTTP adecvate.
- Validează request-urile cu Pydantic.
- Utilizează structuri JSON consistente.
- Gestionează erorile centralizat.
- Folosește paginare pentru liste.

Structura standard de paginare:

```json
{
  "items": [],
  "total": 0,
  "page": 1,
  "limit": 20,
  "total_pages": 0
}
```

Nu returna entități SQLAlchemy direct fără serializare prin schemele Pydantic.

---

## 12. FRONTEND – DARK MATTER DESIGN

Direcția vizuală oficială a HACKSTAGE este Dark Matter.

Principii vizuale:

- Fundal dark navy.
- Accente neon purple.
- Accente cyan.
- Interfețe moderne.
- Iconițe personalizate.
- Animații discrete.
- Carduri și popup-uri moderne.
- Contrast bun și lizibilitate.

Culorile și componentele trebuie să fie consistente în toate paginile.

Nu introduce schimbări majore de design fără aprobarea utilizatorului.

Frontend-ul inițial folosește HTML, CSS și JavaScript Vanilla.

---

## 13. DASHBOARD ADMINISTRATIV

Dashboard-ul administrativ trebuie să permită gestionarea festivalului.

Administratorul poate gestiona:

- Utilizatori.
- Locații.
- Scene.
- Artiști.
- Programul artiștilor.
- Restaurante.
- Meniuri.
- Recenzii.
- Anunțuri.
- Statistici.

Reguli:

- Toate operațiile administrative trebuie protejate pe backend.
- Nu este suficient să ascunzi butoanele din frontend.
- Verifică rolul ADMIN la fiecare operație.
- Nu permite accesul utilizatorilor obișnuiți la endpoint-uri administrative.

---

## 14. TESTARE

Fiecare modul nou trebuie să includă teste.

Testează:

- Răspunsurile API.
- Validările.
- Permisiunile.
- Autentificarea.
- Relațiile dintre modele.
- Operațiile CRUD.
- Cazurile de eroare.
- Integritatea datelor.

Pentru testele care necesită MySQL folosește o bază de date de test separată.

Nu executa teste distructive pe baza de date de development sau producție.

Nu declara o funcționalitate finalizată dacă nu ai verificat-o.

---

## 15. REGULI DE COLABORARE GITHUB

Proiectul este dezvoltat de două persoane:

- Un developer lucrează la backend.
- Un developer lucrează la frontend.

Reguli:

1. Respectați API Contract.
2. Nu modificați arbitrar contractul fără comunicare.
3. Faceți commit-uri mici și descriptive.
4. Nu încărcați fișierul `.env` în Git.
5. Nu încărcați parole, token-uri sau secrete.
6. Testați înainte de push.
7. Comunicați modificările de endpoint-uri.
8. Păstrați documentația actualizată.

Exemple de commit-uri:

```text
feat: add authentication endpoints
feat: implement locations module
fix: correct restaurant validation
refactor: separate location service
test: add authentication tests
docs: update API contract
```

---

## 16. REGULI PENTRU CODEX

Înainte de orice sarcină:

1. Citește acest fișier.
2. Citește documentația API relevantă.
3. Analizează fișierele existente.
4. Identifică dependențele.
5. Explică pe scurt planul de implementare.
6. Implementează incremental.
7. Rulează testele relevante.
8. Prezintă raportul final.

Nu face următoarele:

- Nu rescrie proiectul fără motiv.
- Nu șterge cod existent fără aprobare.
- Nu crea duplicate.
- Nu inventa endpoint-uri.
- Nu modifica arbitrar schema bazei de date.
- Nu schimba tehnologiile stabilite.
- Nu implementa funcționalități care nu au fost solicitate.
- Nu pretinde că ai testat ceva ce nu ai testat.

Dacă întâmpini o problemă arhitecturală, explică problema și propune o soluție înainte de a face modificări majore.

---

## 17. ORDINEA DE DEZVOLTARE

Dezvoltarea backend-ului trebuie realizată incremental:

1. Backend Foundation.
2. Authentication & Users.
3. Locations Module.
4. Artists Module.
5. Performances Module.
6. Restaurants & Menu Module.
7. Reviews Module.
8. Friends System.
9. Live Location & WebSockets.
10. Crowd Heatmap.
11. Announcements Module.
12. Admin Dashboard API.
13. Integration Testing.
14. Final Security Review.

Nu începe un modul nou până când modulul anterior nu este implementat și verificat.

---

## 18. FORMATUL RAPORTULUI FINAL

La finalul fiecărei sarcini, prezintă:

### 1. Rezumat
Ce ai implementat.

### 2. Fișiere create
Lista fișierelor noi.

### 3. Fișiere modificate
Lista fișierelor existente modificate.

### 4. Dependențe
Ce pachete noi au fost adăugate.

### 5. Baza de date
Ce modele, tabele, relații sau migrații au fost create.

### 6. Testare
Ce teste au fost executate și rezultatele lor.

### 7. Comenzi
Cum poate fi pornită și verificată implementarea.

### 8. Probleme
Ce probleme au rămas nerezolvate.

### 9. API Contract
Precizează dacă au existat modificări și justifică-le.

---

# REGULA FINALĂ

HACKSTAGE trebuie construit ca un proiect software modular, sigur și ușor de extins.

Prioritățile sunt:

1. Corectitudinea arhitecturii.
2. Respectarea API Contract.
3. Integritatea bazei de date MySQL.
4. Securitatea.
5. Codul curat și modular.
6. Testarea.
7. Performanța.
8. Experiența utilizatorului.

Nu sacrifica arhitectura și securitatea pentru a implementa rapid funcționalități.