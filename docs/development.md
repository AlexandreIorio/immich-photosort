# Development and testing

[Documentation](README.md) · [Specification](specification/PhotoSort-Specification-Agent.md)

A self-hosted, online-only family sorting PWA for **Immich v4.0.1**. Angular 21, Tailwind 4 and DaisyUI run on the same origin as the ASP.NET Core 10 API and SignalR hub. PostgreSQL stores application data separately from Immich.

## Verification

See [test matrix and limits](verification.md). Regenerate the C# request methods with `node generate.mjs` from [the pinned schema](immich.json). The generator selects operation IDs, paths and verbs. The infrastructure adapter handles JSON payloads. Run `dotnet test tests` for domain tests.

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

## Docker releases

Push a stable Git tag in the form `vMAJOR.MINOR.PATCH` on a commit that includes the release workflow. For example, `v1.0.0` builds one image from the root Dockerfile and publishes both tags to GitHub Container Registry using the workflow token.

```sh
docker pull ghcr.io/alexandreiorio/immich-photosort:1.0.0
docker pull ghcr.io/alexandreiorio/immich-photosort:latest
```

After publication, the workflow creates a GitHub release with the pull commands and automatically generated change notes. Branch pushes and prerelease tags such as `v1.0.0-rc.1` do not trigger it. Each matching tag updates `latest`, even when publishing an older version.

## Visual identity

The app icon adapts the [Immich flower](https://github.com/immich-app/immich/blob/v4.0.1/design/immich-logo.svg) with keep and reject symbols. This is an independent sorting tool. The existing Data Protection purpose remains unchanged so previously stored user keys and sessions continue to work after the rename.
