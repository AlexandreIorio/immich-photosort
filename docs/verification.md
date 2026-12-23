# Verification and remaining limits

## Executed locally

| Component | Version | Result |
| --- | --- | --- |
| Immich server | 4.0.1, feature level 5 | Disposable Docker instance, password login, version, configuration and features confirmed |
| PostgreSQL | 17 Alpine | Compose health, migration, updates, restarts, separate empty database via DATABASE with --no-deps |
| ASP.NET Core | .NET 10 SDK 10.0.115 locally | Build and four NUnit state tests passed |
| Angular | 21, Node 24 | Strict TypeScript build and production bundle passed |
| Playwright | Chromium, Linux | French mobile viewport and English desktop contexts passed |

The fixture has three editors including the album owner, one viewer, three overlapping shared albums, a private album and synthetic JPEG gradients. The shared timeline returned the expected IDs from the tested monthly bucket without stacking. A second contributor added their own image using their session. The owner's favorite was true for the owner and false for other users. immish-photosort omits favorite status for all owners. Opening a shared image as an editor did not reveal the private album.

Playwright verified viewer controls, a keep decision and undo, distinct reservations and live propagation to another user. The HTTP suite verified direct viewer denial (403), revision conflict (409), foreign key refusal, a warning for extra permissions, generation and rotation, a missing key remaining blocked until manual confirmation, real trash dispatch with only asset.delete, owner confirmation, revocation and restoration. NUnit covers direct cross-album dependencies, stale undo and individual validation, replacement of keys during a vote, and changing a collective result before dispatch.

## Authority and recovery

- Origin album, asset owner and latest author are distinct fields on the mark. Immich album membership and asset details are read at edit time. A vote refreshes the validation album's timeline and checks the caller's role and token. The job stores that album and signer. Only direct common rejections participate in cross-album coordination. Changes to Immich after a vote may be invisible without another authorized read.
- The first edit joins a cycle. Browsing and leases alone do not join. A 30-second lease is separate from the durable participant record. A client heartbeat runs every eight seconds. SignalR broadcasts an empty refresh hint. Clients retrieve data through authenticated album requests. Other signed-in clients can infer activity timing. This implementation targets one trusted household and one server process.
- The worker persists an in-flight flag before sending. It uses a dedicated key-only HTTP client. A successful DELETE alone is insufficient evidence. The owner subsequently received 200 with isTrashed true, whereas another editor received 400. Owner session reads can reconcile uncertain results without granting read rights to the key. With no active owner session, a lost response, an access denial, a permanent disappearance, or restoration before confirmation, the application can retain an uncertain mark indefinitely. It never assumes that 400/403/404 means deleted. It does not retry an ambiguous send. The confirmation count is cumulative per validation album.
- Every key change invalidates outstanding authorizations for affected rejections. A queued job compares the key generation again before dispatch. Removing a key cannot withdraw a request already sent. No remote action is triggered by adding a key.

## Outstanding verification and scope

This is an evaluation build. Do not rely on it for an irreplaceable collection.

- Live Photos, stacks, offline and external assets are excluded from dispatch when the asset response identifies them. Immich may omit metadata. Their lifecycle, video Range playback, GIF, RAW, HEIC and panorama rendering still need device tests.
- The grid mounts a window of tiles but the server reads all time buckets for the album on open. Album counts on the home page depend on the last known membership. Large albums, multiple time buckets, memory use and latency have not been benchmarked. Refresh the album after external changes.
- Suggestions use Immich timeline file creation timestamps interpreted as UTC, not verified original EXIF dates. EXIF date is shown when available in details. Exact GPS and temporal boundaries still need fixture coverage. Zoom uses double tap and buttons with native scrolling. Pinch handling, preview prefetch and countdown precision need further work.
- Real Android installation, HTTPS reverse proxies, header forwarding, transport fallback, network interruptions, long-running session expiry, disabled trash, partial failures, crash injection, parallel dispatch, all combinations of cancellation and mixed votes, detailed journal retention and backup restoration have not been fully exercised. The external database smoke test used a separate database on the same PostgreSQL server.
- The API adapter and generated route methods target the pinned v4.0.1 contract only. Other versions are unverified and trash dispatch is gated. Existing marks and keys belong to one configured Immich instance.

## PR feedback verification

A second disposable Immich v4.0.1 instance was used to verify the first-login consent dialog, owner key generation, a rejection in a private album, absence of any trash operation before confirmation, actual trash after approval, owner confirmation, restoration in Immich and key revocation. Run the opt-in trash browser test on a fresh immish-photosort database before other browser tests. Three further Chromium scenarios cover the default grid, keep indicator and undo, locale preferences after reload, the separate processing log, viewer permissions and live reservations. The demo previously set ALLOW_TRASH to false. Only the dedicated demo and isolated test overrides enable dispatch automatically.

Comparison and selection checks use desktop Chromium and Chromium touch emulation. They cover Ctrl toggles, Shift ranges, touch long press, owner and author captions after undo, metadata visibility, private album filtering, padlocks and synchronized movement in both axes from either pane. The domain suite checks reservation enforcement across albums and tabs, including expiry. Physical Android devices still need verification.

## Presence and pending rejections

An explicit departure starts a server-timed 30-second grace period. If there is no departure signal, the server treats a heartbeat as live for 13 seconds to allow for the eight-second heartbeat interval. It then reports the time remaining until 30 seconds after the last contact. Connected tabs for the same user and album share one participation record. Each vote remains independent of connection state. The browser uses a monotonic clock to render the countdown and obtains the expired state from the server.

NUnit tests exercise the last tab, timeout boundary, missed heartbeats, reconnection and approval invariants. The browser test exercises logout, a second tab, an actual countdown to suspension, hourglass filtering and return to the rejected photo. An additional disposable-server check marked a private-only photo and a photo shared from the same private album. A second account saw only the shared item and a visible album name. The hourglass view queries Immich membership for each candidate, with up to four requests in parallel. Large backlogs have not been benchmarked.
