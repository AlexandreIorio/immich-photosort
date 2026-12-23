# Sorting photos together

[Documentation](README.md) · [Get started](../README.md#get-started)

Albums open in the mosaic with All selected. Choose Unsorted to reserve the current photo during collaborative sorting. Select an image for details or switch to sorting. Date formats default to the browser locale and can be changed in Settings. Favorite indicators have been removed because Immich masks other accounts' favorites.

## Shortcuts

Use ↑ to keep, ↓ to reject, ← and → to skip, Ctrl+Z to undo, I for details, F for fullscreen and space for video. On touch swipe vertically to decide, horizontally to navigate and double tap to zoom. Use the grid for selection and comparison. Closing a tab does not count as agreement. Participants who have edited must finish explicitly. A viewer cannot reserve or submit changes.

## Selecting and comparing photos

- In the grid, enable **Show details** for owners and decision authors. Green checks mean keep, red crosses mean reject. Unprocessed items have no decision marker or author.
- Ctrl-click (or Cmd-click) toggles one item. Shift-click selects a range in the current sort order. Hold Ctrl with Shift to extend an existing selection. On touchscreens, hold a thumbnail to start selecting and tap more thumbnails. Use Escape or **Clear selection** to leave selection mode.
- Choose **Compare**, enable **Sync zoom and pan**, then tap or click a photo to enlarge it. Drag or scroll any enlarged pane to move all linked photos horizontally and vertically. Turn synchronization off for independent inspection.
- **Details** shows available file and camera metadata, ownership, lock status and albums visible to the signed-in account. A padlock can indicate another device's reservation, an operation in progress or a restriction on trash dispatch. A missing owner key still allows marking an item for later validation.

Use **Select** to toggle selection mode without modifier keys. Selected tiles have a violet outline. Hover over, focus or tap the padlock to see its reason. Press Escape to dismiss the tooltip.

## Presence and the Hourglasses album

The **Users** list below the albums shows connected PhotoSort users and disconnected members of your accessible albums. Each person appears once across tabs and devices. Choose the **!** button on an Immich album cover to see its owner, editors and viewers without joining the sorting session.

The summary shows a green dot while a participant is in the sorting session. Leaving the album, signing out or losing the last connected tab changes it to gray. The browser displays the remaining grace period from the server and requests a new status at zero. Only the server can mark the grace period expired. Waiting never grants consent or dispatches a trash request. Returning to the album resumes participation.

A gold hourglass identifies a rejection whose last author left the original sorting session without finishing. Open **Albums → Hourglasses** and filter by **Mine** or **Others**. These filters refer to the last decision author, regardless of file ownership. Each media ID appears once. Selecting a thumbnail opens the rejection in an album you can currently access. Opening the virtual album alone does not reserve media or rejoin a cycle.
