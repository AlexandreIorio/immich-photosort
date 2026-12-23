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

You’ll need **Docker Compose v2**, Git and an Immich account with a password. Start with a test library.

### 1. Get the app

```sh
git clone https://github.com/AlexandreIorio/immich-photosort.git
cd immich-photosort
cp .env.example .env
```

### 2. Connect to Immich

In `.env`, set `IMMICH_URL` to your server address **without** `/api`. If Immich runs on the same machine on port 2283, keep the default. Uncomment `POSTGRES_PASSWORD` and give the bundled database a strong, unique password.

### 3. Start sorting

```sh
docker compose up -d --build
```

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
