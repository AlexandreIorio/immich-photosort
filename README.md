<p align="center">
  <img src="src/frontend/public/immish-192.png" width="112" alt="immish-photosort">
</p>

<h1 align="center">immish-photosort</h1>

<p align="center">
  <strong>Sort your Immich albums together.</strong><br>
  A self-hosted companion for comparing photos and choosing what to keep as a family.
</p>

<p align="center">
  <a href="https://github.com/AlexandreIorio/immich-photosort/stargazers"><img alt="Star on GitHub" src="https://img.shields.io/badge/Star_on_GitHub-181717?style=flat-square&amp;logo=github"></a>
  <a href="docs/development.md#docker-releases"><img alt="Docker images on GHCR" src="https://img.shields.io/badge/Docker-GHCR-2496ED?style=flat-square&amp;logo=docker&amp;logoColor=white"></a>
  <a href="docs/verification.md"><img alt="Tested with Immich v4.0.1" src="https://img.shields.io/badge/Immich-v4.0.1-4250AF?style=flat-square&amp;logo=immich&amp;logoColor=white"></a>
  <a href="https://github.com/AlexandreIorio/immich-photosort/releases/latest"><img alt="Latest release" src="https://img.shields.io/badge/Release-latest-168555?style=flat-square"></a>
</p>

| Swipe to sort | Compare side by side |
| :---: | :---: |
| [![Swipe up to keep one photo, down to reject the next, then review both decisions in the grid](docs/media/swipe.gif)](docs/media/swipe.gif) | [![Select two photos, open Compare and zoom and pan both views together](docs/media/compare.gif)](docs/media/compare.gif) |

## Get started

You’ll need **Docker Compose v2** and an Immich account with a password. Choose one installation method.

### Run with Docker Compose

Create an empty folder and save these two files in it.

**1. `.env`** — Fill in `POSTGRES_PASSWORD` with a strong, unique password, such as the output of `openssl rand -hex 24`. Use your Immich server address without `/api`. The default below works when Immich runs on the Docker host on port 2283.

```dotenv
IMMICH_URL=http://host.docker.internal:2283
POSTGRES_PASSWORD=

# Optional settings
PORT=8090
ALLOW_TRASH=false
# PUBLIC_ORIGIN=https://sort.example.org
# DATABASE=Host=postgres;Username=photosort;Database=photosort;Password=...
# IMMICH_CUSTOM_HEADERS='{"CF-Access-Client-Id":"example","CF-Access-Client-Secret":"example"}'
# IMMICH_CUSTOM_HEADERS_FILE=/run/secrets/immich_headers
LOG_LEVEL=Information
AUDIT_LEVEL=minimal
RETENTION_DAYS=30
```

[See all environment variables, defaults and examples](docs/environment-variables.md)

**2. `docker-compose.yml`** — PhotoSort and its own PostgreSQL database.

```yaml
services:
  app:
    image: ghcr.io/alexandreiorio/immich-photosort:latest
    restart: unless-stopped
    ports:
      - "${PORT:-8090}:8080"
    extra_hosts:
      - "host.docker.internal:host-gateway"
    environment:
      IMMICH_URL: ${IMMICH_URL:?Set IMMICH_URL in .env}
      DATABASE: "${DATABASE:-Host=db;Username=photosort;Password=${POSTGRES_PASSWORD:?Set POSTGRES_PASSWORD in .env};Database=photosort}"
      KEY_DIR: /keys
      ALLOW_TRASH: ${ALLOW_TRASH:-false}
      PUBLIC_ORIGIN: ${PUBLIC_ORIGIN:-}
      IMMICH_CUSTOM_HEADERS: ${IMMICH_CUSTOM_HEADERS:-}
      IMMICH_CUSTOM_HEADERS_FILE: ${IMMICH_CUSTOM_HEADERS_FILE:-}
      LOG_LEVEL: ${LOG_LEVEL:-Information}
      AUDIT_LEVEL: ${AUDIT_LEVEL:-minimal}
      RETENTION_DAYS: ${RETENTION_DAYS:-30}
    volumes:
      - keys:/keys
    depends_on:
      db:
        condition: service_healthy

  db:
    image: postgres:17-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: photosort
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?Set POSTGRES_PASSWORD in .env}
    volumes:
      - data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U photosort"]
      interval: 3s
      timeout: 5s
      retries: 20

volumes:
  data:
  keys:
```

Run this command in the same folder.

```sh
docker compose up -d
```

<details>
<summary><strong>Alternative · Build from source</strong></summary>

With Git installed, clone the repository and use the included Compose file.

```sh
git clone https://github.com/AlexandreIorio/immich-photosort.git
cd immich-photosort
cp .env.example .env
```

In `.env`, set `IMMICH_URL` and uncomment `POSTGRES_PASSWORD` to set a strong, unique password. Then build and start the app.

```sh
docker compose up -d --build
```

</details>

### Start sorting

Open **[localhost:8090](http://localhost:8090)** and sign in with your Immich account. Choose **Not now** when prompted for an API key. You can sort without one.

Open an album. Select two photos to **Compare** them, or choose **Sort** to go through them one at a time.

| Action | Keyboard | Touch |
| --- | :---: | --- |
| ✅ Keep | ↑ | Swipe up |
| ❌ Reject | ↓ | Swipe down |
| Skip | ← → | Swipe sideways |

> [!NOTE]
> **Trashing is off by default.** You can sort and review without moving any photos. If you [enable trashing](docs/operations.md#trash-and-permissions), confirmed removals affect **every album** containing that photo.

[Sorting guide](docs/sorting.md) · [Setup and backups](docs/operations.md) · [Cloudflare Access](docs/cloudflare-access.md) · [Release notes](https://github.com/AlexandreIorio/immich-photosort/releases)
