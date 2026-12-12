# HACKSTAGE frontend

The frontend is static HTML, CSS and JavaScript. Serve the `frontend` folder from a local web server (for example `python -m http.server 5500`) and open `/index.html`.

Set `window.HACKSTAGE_API_BASE_URL` in [config.js](config.js) to the FastAPI origin for the target environment. The default development URL is `http://localhost:8000`. Configure the backend CORS allowlist for the frontend origin.

Sign in at `/auth/login.html`. The backend role controls routing: `ADMIN` opens `/admin/index.html`; `USER` opens `/app/dashboard.html`. The user page and admin editor reuse the single MapLibre map module and CARTO Dark Matter style. The backend is the source of truth for locations, restaurants and menus. Existing browser locations are offered for controlled import and are retained in LocalStorage after import.

Start the backend from `backend` with `uvicorn app.main:app --reload`; apply migrations with `alembic upgrade head`. Create accounts through the controlled backend CLI workflow documented in `backend/README.md`. Run backend tests from that folder with `python -m pytest`.
