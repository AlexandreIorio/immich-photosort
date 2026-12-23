# Environment variables

[Get started](../README.md#get-started) · [Deployment and backups](operations.md) · [Cloudflare Access](cloudflare-access.md)

Save `.env` next to `docker-compose.yml`. For a first installation, set **`IMMICH_URL`** and **`POSTGRES_PASSWORD`**. Keep the file private and out of Git.

## Connection and storage

| Variable | Default | What to set |
| --- | --- | --- |
| `IMMICH_URL` | Required in the README example | Immich server address reachable from the PhotoSort container, without `/api`. Use `https://immich.example.com` for a remote server. The source build defaults to `http://host.docker.internal:2283` for Immich on the Docker host. |
| `POSTGRES_PASSWORD` | Required in the README example | A unique password for PhotoSort’s PostgreSQL database. Generate one with `openssl rand -hex 24`. Override the source build’s `photosort-local` fallback before first startup. |
| `PORT` | `8090` | Host port for PhotoSort. Set `PORT=9090` to open `http://localhost:9090`. The container still listens on port 8080. |
| `PUBLIC_ORIGIN` | Request scheme and host | The browser-facing origin of **PhotoSort**. Behind an HTTPS proxy, use a value such as `https://sort.example.com`, including any nonstandard port and no path. PhotoSort checks this value on API and WebSocket requests. |

Changing `POSTGRES_PASSWORD` in `.env` does not update the password in an existing database. Coordinate any password change with PostgreSQL to avoid losing access.

## Trash and proxy headers

| Variable | Default | What it controls |
| --- | --- | --- |
| `ALLOW_TRASH` | `false` | Users can still sort and review. Setting this to `true` allows confirmed items to move to Immich’s trash when the other checks pass. This affects **every album** containing the item. Read [Trash and permissions](operations.md#trash-and-permissions) first. |
| `IMMICH_CUSTOM_HEADERS` | Empty | A JSON object of header names and string values sent by the backend to Immich. For example, `IMMICH_CUSTOM_HEADERS='{"X-Example":"value"}'`. |
| `IMMICH_CUSTOM_HEADERS_FILE` | Empty | Path **inside the app container** to a mounted JSON file containing the headers. Takes precedence over inline JSON. See the [Cloudflare service token and Docker secret examples](cloudflare-access.md#connecting-the-backend-to-immich). |

## Advanced settings

The [source Compose file](../docker-compose.yml) reads the following four variables from `.env`. The shorter README example builds its own database connection string and uses the default logging settings. To customize logging in that example, add the following entries under `services.app.environment` and set the desired values in `.env`.

```yaml
LOG_LEVEL: ${LOG_LEVEL:-Information}
AUDIT_LEVEL: ${AUDIT_LEVEL:-minimal}
RETENTION_DAYS: ${RETENTION_DAYS:-30}
```

| Variable | Default | What it controls |
| --- | --- | --- |
| `LOG_LEVEL` | `Information` | Minimum application log level. Use `Verbose`, `Debug`, `Information`, `Warning`, `Error` or `Fatal` with the capitalization shown. |
| `AUDIT_LEVEL` | `minimal` | Database journal detail. `minimal` records the operation, `standard` includes album and user IDs when available, and `full` retains all supplied details, potentially including media IDs. |
| `RETENTION_DAYS` | `30` | Number of days to keep database journal entries. Old entries are pruned on audited writes. Docker logs and Immich trash have separate retention settings. |
| `DATABASE` | Bundled PostgreSQL | Npgsql connection string for an [external database](operations.md#operations). In the README example, replace the existing `DATABASE` entry with `DATABASE: ${DATABASE:?Set DATABASE in .env}` to read it from `.env`. |

Both Compose files set **`KEY_DIR`** to `/keys` and mount the `keys` volume there. They also set **`POSTGRES_USER`** to `photosort`, which is also the default database name. Changing either in `.env` alone has no effect. Keep the key volume and [back it up with the database](operations.md#backup-and-restore).

## Apply changes

Run these commands in the Compose folder after editing `.env`. The first validates the configuration without printing resolved secrets. The second recreates the app with the new settings while keeping its data volumes.

```sh
docker compose config --quiet
docker compose up -d --force-recreate app
```
