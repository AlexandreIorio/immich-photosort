# Deployment and operations

[Documentation](README.md) · [Get started](../README.md#get-started)

Run commands from the folder containing `docker-compose.yml`. Start with a disposable Immich instance.

## Configuration

See [Cloudflare Access](cloudflare-access.md) for mobile sign-in and service tokens for remote Immich servers.

The default URL is http://host.docker.internal:2283. For a different host set e.g. `IMMICH_URL=https://photos.example.org` without /api. Complete any required password change in Immich first. Configure a strong POSTGRES_PASSWORD before creating the database. The bundled database has no published port. Do not expose plain HTTP outside a trusted local environment.

## Trash and permissions

**Actual trash dispatch is off by default.** Sorting, comparison, collaboration and validation work in this mode. A validated rejection will remain pending. Only enable `ALLOW_TRASH=true` on a disposable verified v4.0.1 instance for testing. Recreate the app after changing environment variables. Old blocked rows need another explicit validation. A pending collective vote covers later changes until processing starts. A rejected item moves out of **every** album when trashed. Restore through Immich only.

In Settings the owner may delegate deletion to editors by generating a dedicated asset.delete key or importing one. This permission can delete across the entire library, including permanent deletion if abused outside immish-photosort. The application sends a single ID with force false. Imported keys are never revoked on local removal. Replacing a key does not revoke its predecessor. Revoke unused keys in Immich. The admin trash guard requires enabled trash with positive retention by default. **Disabling it can cause permanent data loss even with force false.** The separate version and dispatch gates still apply.

## Operations

- `GET /health` checks immish-photosort and PostgreSQL. `GET /api/status` probes Immich. Check `docker compose ps` and `docker compose logs app`. The services restart after failures. Use one application replica.
- For an external PostgreSQL database create an empty database and an account with schema creation rights. Set DATABASE to an Npgsql connection string and run `docker compose up --build --no-deps app`. Use TLS when crossing networks.
- Serve at the root of a dedicated origin. Set PUBLIC_ORIGIN to the exact external origin, e.g. https://sort.example.org. Preserve Host, terminate HTTPS, allow WebSocket upgrades on /updates and disable buffering for streaming. No forwarded headers are trusted. Use HTTPS for Android installation. The service worker never caches API data or media. Only localhost supports development installation over HTTP.
- Custom outbound headers are configured through IMMICH_CUSTOM_HEADERS (JSON object) or IMMICH_CUSTOM_HEADERS_FILE (takes precedence). Mount the latter as a read-only Docker secret at /run/secrets/headers via a Compose override with services.app.secrets and a top-level secrets.headers.file. The HTTP clients reject reserved headers and never follow redirects. Keep proxy cookies, request bodies and credentials out of logs.
- LOG_LEVEL controls Serilog. AUDIT_LEVEL is minimal, standard (album and user), or full (also media IDs and operation details). RETENTION_DAYS defaults to 30. Journal pruning runs on audited writes. Configure Docker and reverse proxy log rotation separately.
- On first start the app applies the idempotent migration in src/backend/Infrastructure/001.sql. The household JSONB document and a PostgreSQL row lock serialize changes. This is a deliberate Npgsql implementation for a small household. Each sync reads and updates that document. Scale testing is outstanding.

## Backup and restore

Back up the database **and** the separate keys volume. The Data Protection key ring is sensitive plaintext on disk. Restrict and encrypt backups. Stop app writes before snapshots. Example for bundled PostgreSQL, with backup files outside the checkout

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

Before upgrades drain pending jobs and back up both stores. For the published image, run `docker compose pull app` followed by `docker compose up -d`. For a source build, pull reviewed changes and run `docker compose up -d --build`. Check both probes. After disaster recovery keep dispatch off while reconciling with Immich. A stale backup can predate remote operations. Losing the key ring requires new logins and key authorization.
