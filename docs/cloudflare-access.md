# Cloudflare Access on mobile and between servers

PhotoSort can sit behind Cloudflare Access, connect to a remote Immich behind Access, or do both. Configure each connection independently.

| Connection | Where to configure it | Credential |
| --- | --- | --- |
| Phone → `sort.example.com` | [PhotoSort Access application](#mobile-access-to-photosort) | The user's Cloudflare session |
| PhotoSort server → `immich.example.com` | [PhotoSort backend](#connecting-the-backend-to-immich) | A service token scoped to Immich |

## Mobile access to PhotoSort

If you protect PhotoSort with [Cloudflare’s email PIN login](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/), restrict access to the email addresses you authorize.

1. Open the installed PWA or visit `https://sort.example.com` in your phone’s browser.
2. If Cloudflare prompts you, enter your authorized email address and the one-time code sent to your inbox.
3. Once PhotoSort loads, sign in with your Immich account.

Cloudflare may prompt you again when your Access session expires. Keep service tokens on the server, out of the PWA and browser storage.

## Connecting the backend to Immich

When PhotoSort and Immich run on different servers, set `IMMICH_URL` to the address reachable from the **PhotoSort container**. If that route goes through Cloudflare Access, configure the headers below. A direct connection over a trusted private network that does not pass through Access needs no Cloudflare token.

PhotoSort sends a service token with each request to Immich, including thumbnails and videos. Users still sign in with their Immich accounts.

### 1. Create a service token

1. In Cloudflare Zero Trust, open **Access controls → Service credentials → Service Tokens → Create Service Token**.
2. Name it `immish-photosort`, choose an expiration date and save the **Client ID** and **Client Secret** in a password manager. Copy the secret before closing the page.
3. Under **Access controls → Applications**, edit the application protecting your Immich hostname. Add a policy with the **Service Auth** action and an **Include → Service Token** rule selecting only this token. Keep your existing browser login policy.
4. Save the policy and make sure it applies to the Immich API under `/api/*`.

See [Cloudflare’s service token guide](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/) for token management and rotation.

### 2. Configure PhotoSort

From the folder containing `docker-compose.yml`, edit the `.env` file created during [setup](../README.md#get-started). Choose one option below. Use the exact HTTPS address of your Immich server without `/api`. PhotoSort sends the credentials to this address and does not follow redirects.

#### Option A · Use the environment file

Replace the example values below. Keep the JSON on one line, including the outer single quotes. Leave `IMMICH_CUSTOM_HEADERS_FILE` unset.

```dotenv
IMMICH_URL=https://immich.example.com
IMMICH_CUSTOM_HEADERS='{"CF-Access-Client-Id":"YOUR_CLIENT_ID.access","CF-Access-Client-Secret":"YOUR_CLIENT_SECRET"}'
```

Copy the complete Client ID exactly as issued, including `.access` only once. Keep `.env` private. Anyone who can inspect the container environment can read these credentials.

#### Option B · Mount a Docker Compose secret

This keeps the token out of the container environment. Remove `IMMICH_CUSTOM_HEADERS` from `.env` and set the following values.

```dotenv
IMMICH_URL=https://immich.example.com
IMMICH_CUSTOM_HEADERS_FILE=/run/secrets/immich_headers
```

Create a private directory outside the Compose folder with `mkdir -m 700 ../photosort-secrets`. Save the following JSON as `../photosort-secrets/immich-headers.json` with your own credentials.

```json
{
  "CF-Access-Client-Id": "YOUR_CLIENT_ID.access",
  "CF-Access-Client-Secret": "YOUR_CLIENT_SECRET"
}
```

Create or merge the following into `docker-compose.override.yml` next to `docker-compose.yml`. Compose loads this override automatically when you run the commands below.

```yaml
services:
  app:
    secrets:
      - immich_headers

secrets:
  immich_headers:
    file: ../photosort-secrets/immich-headers.json
```

The app runs as a non-root user. Ensure it can read the mounted file. The file setting takes precedence over inline JSON.

### 3. Apply and verify

For a first installation, run `docker compose up -d` with the published image or `docker compose up -d --build` from source. For an existing installation with PostgreSQL running, recreate just the app after changing or rotating the token.

```sh
docker compose up -d --no-deps --force-recreate app
curl -fsS http://localhost:8090/api/status
```

Adjust the port if you changed `PORT`. Once the app starts, look for the Immich version in the response, then sign in and open an album to verify thumbnails. A response with `"enabled":false` can still indicate a successful connection. This flag controls trash dispatch. The separate `/health` endpoint checks PhotoSort and PostgreSQL only.

| Symptom | What to check |
| --- | --- |
| Access login page or denied request | Check the hostname, token expiration, both credentials and the **Service Auth** policy for the API path. |
| PhotoSort reports an unavailable server | Check that the container can reach the HTTPS address directly. Verify the JSON syntax and any mounted file permissions. |
| Status works but sign-in fails | Check that Immich password login is enabled and that the account can sign in directly to Immich. |

Keep secrets out of screenshots, issues and logs. If a token leaks, revoke it in Cloudflare, replace the credentials and recreate the app.
