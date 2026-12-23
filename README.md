# immish-photosort

A self-hosted, online-only family sorting PWA for **Immich v4.0.1**. Angular 21, Tailwind 4 and DaisyUI run on the same origin as the ASP.NET Core 10 API and SignalR hub. PostgreSQL stores application data separately from Immich.

## Quick start

Use a disposable Immich installation during evaluation. Docker Compose v2+ is required.

```sh
cp .env.example .env
# Set IMMICH_URL to the server root as reachable from the app container.
docker compose up --build
```

Open http://localhost:8090 and sign in with an Immich password account. The default URL is http://host.docker.internal:2283. For a different host set e.g. `IMMICH_URL=https://photos.example.org` without /api. Complete any required password change in Immich first. Configure a strong POSTGRES_PASSWORD before creating the database. The bundled database has no published port. Do not expose plain HTTP outside a trusted local environment.

**Actual trash dispatch is off by default.** Sorting, comparison, collaboration and validation work in this mode. A validated rejection will remain pending. Only enable `ALLOW_TRASH=true` on a disposable verified v4.0.1 instance for testing. Recreate the app after changing environment variables. Old blocked rows need another explicit validation. A pending collective vote covers later changes until processing starts. A rejected item moves out of **every** album when trashed. Restore through Immich only.

In Settings the owner may delegate deletion to editors by generating a dedicated asset.delete key or importing one. This permission can delete across the entire library, including permanent deletion if abused outside immish-photosort. The application sends a single ID with force false. Imported keys are never revoked on local removal. Replacing a key does not revoke its predecessor. Revoke unused keys in Immich. The admin trash guard requires enabled trash with positive retention by default. **Disabling it can cause permanent data loss even with force false.** The separate version and dispatch gates still apply.

Use ↑ to keep, ↓ to reject, ← and → to skip, Ctrl+Z to undo, I for details, F for fullscreen and space for video. On touch swipe vertically to decide, horizontally to navigate and double tap to zoom. Use the grid for selection and comparison. Closing a tab does not count as agreement. Participants who have edited must finish explicitly. A viewer cannot reserve or submit changes.

## Docker releases

Push a stable Git tag in the form `vMAJOR.MINOR.PATCH` on a commit that includes the release workflow. For example, `v1.0.0` builds one image from the root Dockerfile and publishes both tags to GitHub Container Registry using the workflow token.

```sh
docker pull ghcr.io/alexandreiorio/immich-photosort:1.0.0
docker pull ghcr.io/alexandreiorio/immich-photosort:latest
```

After publication, the workflow creates a GitHub release with the pull commands and automatically generated change notes. Branch pushes and prerelease tags such as `v1.0.0-rc.1` do not trigger it. Each matching tag updates `latest`, even when publishing an older version.

## Operations

- `GET /health` checks immish-photosort and PostgreSQL. `GET /api/status` probes Immich. Check `docker compose ps` and `docker compose logs app`. The services restart after failures. Use one application replica.
- For an external PostgreSQL database create an empty database and an account with schema creation rights. Set DATABASE to an Npgsql connection string and run `docker compose up --build --no-deps app`. Use TLS when crossing networks.
- Serve at the root of a dedicated origin. Set PUBLIC_ORIGIN to the exact external origin, e.g. https://sort.example.org. Preserve Host, terminate HTTPS, allow WebSocket upgrades on /updates and disable buffering for streaming. No forwarded headers are trusted. Use HTTPS for Android installation. The service worker never caches API data or media. Only localhost supports development installation over HTTP.
- Custom outbound headers are configured through IMMICH_CUSTOM_HEADERS (JSON object) or IMMICH_CUSTOM_HEADERS_FILE (takes precedence). Mount the latter as a read-only Docker secret at /run/secrets/headers via a Compose override with services.app.secrets and a top-level secrets.headers.file. The HTTP clients reject reserved headers and never follow redirects. Keep proxy cookies, request bodies and credentials out of logs.
- LOG_LEVEL controls Serilog. AUDIT_LEVEL is minimal, standard (album and user), or full (also media IDs and operation details). RETENTION_DAYS defaults to 30. Journal pruning runs on audited writes. Configure Docker and reverse proxy log rotation separately.
- On first start the app applies the idempotent migration in src/backend/Infrastructure/001.sql. The household JSONB document and a PostgreSQL row lock serialize changes. This is a deliberate Npgsql implementation for a small household. Each sync reads and updates that document. Scale testing is outstanding.
- Back up the database **and** the separate keys volume. The Data Protection key ring is sensitive plaintext on disk. Restrict and encrypt backups. Stop app writes before snapshots. Example for bundled PostgreSQL, with backup files outside the checkout

```sh
umask 077
docker compose stop app
docker compose exec -T db pg_dump -U photosort -Fc photosort > ../photosort.dump
docker compose run --rm -T --no-deps --entrypoint tar app -C /keys -cf - . > ../photosort-keys.tar
docker compose start app
```

Restore into fresh volumes using the same settings and Immich instance. Never point an existing database or key ring at another library.

```sh
docker compose up -d --wait db
docker compose exec -T db pg_restore -U photosort -d photosort --no-owner < ../photosort.dump
docker compose run --rm -T --no-deps --entrypoint tar app -C /keys -xf - < ../photosort-keys.tar
docker compose up -d app
```

Before upgrades drain pending jobs and back up both stores. Pull reviewed changes, run `docker compose up -d --build` and check both probes. After disaster recovery keep dispatch off while reconciling with Immich. A stale backup can predate remote operations. Losing the key ring requires new logins and key authorization.

## Verification

See [test matrix and limits](docs/verification.md). Regenerate the C# request methods with `node generate.mjs` from [the pinned schema](docs/immich.json). The generator selects operation IDs, paths and verbs. The infrastructure adapter handles JSON payloads. Run `dotnet test tests` for domain tests.

For integration tests use an **empty disposable project**. These scripts use loopback ports 32883 and 32890, synthetic accounts and actual trash/restore calls. They require Python requests, ImageMagick 7, Node 24 and Docker. Keep those ports free and use no custom headers. Run from the repository root.

```sh
docker compose -p ps-synthetic -f tests/immich.yml up -d
# Wait for http://127.0.0.1:32883/api/server/version to respond.
python3 tests/seed.py
PORT=127.0.0.1:32890 docker compose -p ps-app-test -f docker-compose.yml -f tests/app.yml up -d --build --wait
(cd src/frontend && npm ci && npx playwright install chromium && TEST_TRASH=yes npx playwright test trash.spec && npx playwright test sort.spec presence.spec --workers=1)
python3 tests/integration.py
```

Remove only the disposable projects with the same project names and file options using `down -v`. This deletes the test volumes.

## Local interactive demo

The dedicated demo runs Immich on http://127.0.0.1:32883 and immish-photosort on http://127.0.0.1:32890. It uses separate volumes. Stop the other integration stack before using these ports. This demo allows real trash operations **only on its synthetic instance**. Keep the ports on loopback. The demo uses deliberately short credentials. Do not use personal media.

For a fresh demo create a local database password file once. Keep it alongside the demo volumes. Run the seed script with Python requests and Pillow installed.

```sh
if [ ! -f tests/demo.env ]; then
  (umask 077; pw=$(openssl rand -hex 24) && printf 'POSTGRES_PASSWORD=%s\nPGPASSWORD=%s\n' "$pw" "$pw" > tests/demo.env)
fi
docker compose -f tests/demo.yml up -d --build --wait
python3 tests/demo.py
```

Sign in as admin@example.org, usera@example.org, userb@example.org or userc@example.org. Use the part before @ as the demo password. Each account can generate its own key at first login or later in Settings. Generate the key for the **owner** of a rejected image. Reopen the summary and explicitly confirm again after a key change. The processing log is accessible from the album header. Photos without a confirmed outcome remain pending until a read by the owner can verify the result.

Albums open in the mosaic with All selected. Choose Unsorted to reserve the current photo during collaborative sorting. Select an image for details or switch to sorting. Date formats default to the browser locale and can be changed in Settings. Favorite indicators have been removed because Immich masks other accounts' favorites.

### Selecting and comparing photos

- In the grid, enable **Show details** for owners and decision authors. Green checks mean keep, red crosses mean reject. Unprocessed items have no decision marker or author.
- Ctrl-click (or Cmd-click) toggles one item. Shift-click selects a range in the current sort order. Hold Ctrl with Shift to extend an existing selection. On touchscreens, hold a thumbnail to start selecting and tap more thumbnails. Use Escape or **Clear selection** to leave selection mode.
- Choose **Compare**, enable **Sync zoom and pan**, then tap or click a photo to enlarge it. Drag or scroll any enlarged pane to move all linked photos horizontally and vertically. Turn synchronization off for independent inspection.
- **Details** shows available file and camera metadata, ownership, lock status and albums visible to the signed-in account. A padlock can indicate another device's reservation, an operation in progress or a restriction on trash dispatch. A missing owner key still allows marking an item for later validation.

## Visual identity

The app icon adapts the [Immich flower](https://github.com/immich-app/immich/blob/v4.0.1/design/immich-logo.svg) with keep and reject symbols. This is an independent sorting tool. The existing Data Protection purpose remains unchanged so previously stored user keys and sessions continue to work after the rename.

Use **Select** to toggle selection mode without modifier keys. Selected tiles have a violet outline. Hover over, focus or tap the padlock to see its reason. Press Escape to dismiss the tooltip.

### Presence and the Hourglasses album

The **Users** list below the albums shows connected PhotoSort users and disconnected members of your accessible albums. Each person appears once across tabs and devices. Choose **Details** on an Immich album cover to see its owner, editors and viewers without joining the sorting session.

The summary shows a green dot while a participant is in the sorting session. Leaving the album, signing out or losing the last connected tab changes it to gray. The browser displays the remaining grace period from the server and requests a new status at zero. Only the server can mark the grace period expired. Waiting never grants consent or dispatches a trash request. Returning to the album resumes participation.

A gold hourglass identifies a rejection whose last author left the original sorting session without finishing. Open **Albums → Hourglasses** and filter by **Mine** or **Others**. These filters refer to the last decision author, regardless of file ownership. Each media ID appears once. Selecting a thumbnail opens the rejection in an album you can currently access. Opening the virtual album alone does not reserve media or rejoin a cycle.
