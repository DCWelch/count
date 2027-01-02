# Count

> "Strength does not come from physical capacity. It comes from counting."
>
> — Mahatma Gandhi

**https://dcwelch.io/count/**

***

A small, mobile-first counting app for **https://dcwelch.io/count/**. Vanilla HTML, CSS and JavaScript, Google sign-in, Cloud Firestore, and an offline PWA. No production build step, custom backend, or frontend framework.

The interface uses **Lobster Two** from Google Fonts, bundled locally in `fonts/` with its OFL license for offline use. The main brand color is **#6959FF**, including the app icons, buttons, menu tab, and undo popup; the floating **+1** remains green. Main card rows use the supplied `assets/icecream.png`, `assets/coffee.png`, `assets/soda.png`, `assets/tea.png`, and `assets/hotcocoa.png` backgrounds with a light readability overlay; subcategory panels stay plain. These images and both font weights are included in the service-worker cache.

## Firebase setup (required before use)

The supplied public web configuration for **count-1d0a8** is already in `config.js`. Firebase web API keys identify a project; they are not administrative secrets. Security comes from Authentication and the deployed database rules. Never add service-account keys to this repository.

1. In Firebase Console → Authentication → Sign-in method, enable **Google**, select a support email, and save. Complete any Google consent-screen setup requested by the console.
2. In Authentication → Settings → Authorized domains, add **dcwelch.io**. Add **localhost** and **127.0.0.1** only if using live Google sign-in for local development. Keep `count-1d0a8.firebaseapp.com` as the configured auth domain. The OAuth handler is `https://count-1d0a8.firebaseapp.com/__/auth/handler`.
3. Open Firestore Database → the **(default)** database → Rules. Replace the rules with the complete contents of [`firestore.rules`](firestore.rules), then **Publish**. Do not leave the database in open test mode. No composite indexes are needed. The existing Standard database in `us-east1` works as-is.
4. Alternatively deploy rules with the optional development tools: `npm ci`, `npx firebase login`, then `npx firebase deploy --only firestore:rules --project count-1d0a8`. This changes live access rules; review the file first.
5. After publishing the website, sign in while online and wait for the five count buttons to become enabled. Add a count, then open the navigation menu and wait for any pending-change message to disappear before testing offline reopening. Offline-install failures appear below the counters; there is no routine success banner or notification dot.

Sign-in uses a popup to avoid the cross-domain redirect-storage problem on GitHub Pages. Allow popups. If an installed app or embedded browser refuses sign-in, open the site in Safari/Chrome and sign in there; an installed app may have separate storage and require its own initial sign-in. First sign-in requires internet. See [Firebase Google sign-in](https://firebase.google.com/docs/auth/web/google-signin) and [redirect restrictions](https://firebase.google.com/docs/auth/web/redirect-best-practices).

## GitHub Pages

Use this as the **count** project repository. In repository Settings → Pages, select **Deploy from a branch**, the branch containing these files (typically `main`), and **/ (root)**. Ensure the account's main Pages site already serves **dcwelch.io**; the project site then inherits that domain at `/count/`. Do not set this project's custom domain to `dcwelch.io` or add a project `CNAME` just to obtain the subpath. If your existing domain uses a different hosting arrangement, make sure it serves these files under `/count/`.

The manifest uses `/count/` for its ID, start URL and scope. Asset URLs are relative; the service worker lives at `/count/sw.js` and controls only `/count/`. `.nojekyll` allows the static files to be served directly. HTTPS is required outside localhost.

Nothing has been deployed automatically by this implementation.

## Using Count

- The landing page contains only a centered **Sign In to Count** button, which uses Google sign-in.
- The counting screen shows **Ice Cream**, **Coffee**, **Soda**, **Tea**, and **Hot Cocoa**, in that order. Tap **+** to count once. Totals are all-time; there is no period selector or past-entry form. **Edit** in the menu opens a frosted-background category picker. Use minus to hide an existing category and plus to restore it; active categories have green borders; hidden categories have gray borders and appear faded and grayscale. These choices save immediately, work offline after setup, and sync across devices. Counts and subcategories are preserved. Concurrent changes to the same category use Firestore's last-write-wins behavior.
- Tap a card anywhere outside its plus button to expand/collapse its subcategories. Use **Add subcategory** to create a named child. Subcategories persist in Firestore, synchronize across devices, and can be added and counted offline after the parent categories have been initialized. Their plus buttons add one event carrying both parent and child IDs, so both totals increase. A parent's plus button counts directly without opening/collapsing the card. Expanded state and unfinished drafts are retained during live updates; cards start collapsed when reopening the app.
- Click anywhere in a subcategory row outside its plus button to rename it (or focus its name and press Enter/Space). Clicking inside an existing editor preserves the draft. Clicking away or pressing Enter saves a valid changed name; unchanged/blank edits cancel. Escape cancels explicitly. There are no Save/Cancel buttons in the rename row. A small X appears beside the field; it archives the subcategory only when its locally known active count is zero. Deleting discards any name draft first. Historical events and category IDs are retained.
- Rename validation rejects duplicates within the parent and does not write an untouched draft over a name received from another device. A changed draft is rejected if a conflicting rename has already arrived. Truly simultaneous offline renames still follow Firestore's last-write-wins behavior. The zero-count deletion check is a UI safeguard, not a server-enforced global invariant: another offline device can later synchronize a count. That entry and its parent total remain intact because deletion is archival and rules accept delayed entries.
- The centered trapezoid tab slides down to reveal Counts, History, Edit, Stats, Sign Out, and your centered email with the refresh icon beside it. Counts returns to the counters; Stats shows a coming-soon message. Escape, clicking outside, or moving keyboard focus outside closes the menu. Pending-change text and offline status appear only inside this menu. Reduced-motion preferences disable the slide animation.
- The navigation menu has a circular-arrow **Check for updates** icon beside the centered email. Update messages disappear after five seconds without a change. New releases are checked at startup, on foreground/reconnection, and periodically while visible. A downloaded update reloads automatically only when there are no open editors, pending writes, visible error/undo messages, or recent interactions. The update button lets you request the same safe reload manually.
- History timestamps show only date and time in the entry's recorded zone. The timezone and pending-state suffixes are omitted from the history display; full event metadata remains stored in Firestore.
- Each count plays a short pop and shows a green, fluttering **+1** for 500ms. Reduced-motion preferences replace the movement with a fade. The local `sounds/count-pop.wav` sound effect was generated with Sound and is cached for offline use. Playback follows browser/device audio restrictions; unavailable sound never blocks counting. Its original continuation file is retained locally and excluded from Git.
- Use **Undo** in the brief confirmation after counting. In **History**, select one of the 30 most recent active entries to view details, then **Edit** to change it or use the red **Delete** button. Deletion is permanent for that entry and adjusts both subcategory and parent totals.
- Fixed category documents use stable IDs (`count-ice-cream`, `count-coffee`, `count-soda`, `count-tea`, `count-hot-cocoa`). They are created once in an online transaction, which safely handles two devices setting up the same account at the same time. **Open this update online once before using it offline.** Existing Firestore rules support this; no rule redeployment is needed for this UI update.
- Existing categories and events are never deleted or rewritten. Older root categories with matching names (ignoring case and surrounding spaces) contribute to the matching fixed card, including their subcategory counts. Other historical categories remain in the recent-entry list, subject to its 30-entry limit, and in Firestore. New entries go directly to the fixed categories.
- iOS: open in Safari → Share → **Add to Home Screen**. Android: Chrome's menu → **Install app** / **Add to Home screen** (wording varies). There is no custom installation prompt.

## Data and conflict handling

All data is under the signed-in user's ID:

```text
users/{uid}/categories/{categoryId}
  name: string (1–60 characters)
  parentId: null | root category ID
  order: nonnegative integer
  archived: boolean
  createdAt: server timestamp

users/{uid}/entries/{eventId}
  categoryId: root category ID
  subcategoryId: null | child category ID
  quantity: positive integer
  occurredAt: timestamp (the actual occurrence, from the device clock)
  createdAt: server timestamp (set when the server accepts the write)
  localDate: YYYY-MM-DD at occurrence in the selected device zone
  timeZone: IANA zone name
  utcOffsetMinutes: signed offset east of UTC at occurrence
  voided: boolean
  revision: integer (added on first edit; absent means 0)
  updatedAt: server timestamp (added on first edit)
```

Every intentional count gets a random UUID. Firestore retries the same document write, so reconnection does not create extra events. Different devices append independent events instead of competing to update a total. Totals are derived from non-voided events. Retrospective quantity can represent several occurrences at the supplied timestamp.

Undo only changes `voided` to `true`. Repeated or concurrent undo is idempotent. Rules allow validated, versioned event edits but prohibit unvoiding, hard deletion, edits to deleted events, category reparenting, and category deletion. Categories can be renamed/archived without touching event history. Rules enforce ownership, field shapes, valid parent references, positive quantities, and creation timestamps. Offline entries for a category archived on another device are intentionally accepted. Device clocks should be accurate: server rules reject occurrence timestamps more than five minutes ahead of server time. Local-date/zone consistency is constructed by the client; security rules do not perform IANA time-zone calculations.

Renaming/archiving the same category concurrently uses Firestore's last-write-wins behavior. Legacy ordering uses sibling ranks with ID-based tie-breaking for a stable display. This affects presentation, never counts. New counts have no transaction or shared increment; only one-time fixed-category setup uses a transaction. The UI exposes rename/archive for subcategories and hide/show controls for all main categories. Custom main categories are created using the plus button at the bottom of Edit.

## Offline behavior and limits

- Firebase SDK **12.7.0** modular browser files are checked into `vendor/`, so runtime startup does not depend on a CDN. The service worker caches the entire essential shell atomically, including icons and SDK files.
- Firestore uses persistent IndexedDB storage with multi-tab synchronization and an unlimited SDK cache size. Authentication uses local persistence. Listeners render local writes immediately and show pending-document counts until server acknowledgement. The indicator counts pending documents, not individual network operations.
- If persistent storage fails, counting is not enabled. Errors from rejected writes are shown explicitly; Firestore rolls back rejected writes. Correct configuration before retrying. The app blocks its sign-out action while offline, disconnected, or awaiting writes.
- After initial online sign-in, category preparation, sync, and service-worker installation, the app can close and reopen offline. Normal close/reopen preserves committed IndexedDB writes. Abrupt browser/OS termination before a disk transaction commits is not a guaranteed durable save; no browser app can promise zero loss in that case.
- Browser storage can be evicted or cleared, private browsing may not persist it, and free disk space matters. A best-effort persistent-storage request follows sign-in. **Unsynced changes exist only on that device**: do not clear site data or uninstall before syncing. Sync resumes while the app is open and connected; there is no promised background sync when it is closed.
- The cache remains on a trusted device after sign-out; the UI clears, but sign-out is not secure erasure of browser storage. Clear site data only after confirming all writes have synced if you need to remove local data. User-scoped paths prevent the app from showing one account's records to another.
- A device can only show data it has downloaded. The initial complete online sync loads the user's categories and entire event ledger. This deliberately simple version is appropriate for modest personal usage; very large histories increase initial reads, memory and cache usage. Monitor Firebase's free-tier usage; pagination/aggregation can be added later without changing event IDs. Offline state does not imply the device has the latest data from other devices.

Reference: [Firebase offline persistence and conflict behavior](https://firebase.google.com/docs/firestore/manage-data/enable-offline).

## Local preview and development checks

For a preview with the real configured Firebase project, run `node tests/server.mjs`, then open **http://127.0.0.1:4173/count/**. Node is only a development convenience; deployment needs the static files alone. Do not open `index.html` with `file://`.

Optional test dependencies require Node and Java 21+ for Firebase's emulator. They are development-only:

```sh
npm ci
npm test
npx playwright install chromium
npm run test:rules
npx firebase emulators:exec --only firestore,auth --project demo-count "npx playwright test"
```

The tests use **demo-count**, not the live project. The browser test server substitutes emulator configuration and automatic anonymous test login only in its served responses when `COUNT_EMULATORS=1`. The production files have no emulator switch or anonymous login. `npm run test:browser` assumes both emulators are already running with the demo project.

Tests cover totals/year boundaries/validation, user isolation and rule validation, browser offline reload/reconnection, a complete browser close/reopen with pending writes, two-device convergence, undo, custom subcategory persistence and parent totals, draft preservation during live updates, offline sound decoding, animation cleanup, centered plus icons, navigation-menu behavior, and the centered sign-in screen. Model tests also cover inclusion of matching legacy categories. Mobile screenshots are written to ignored `test-results/`.

The compatible Firebase CLI 15 development dependency currently has upstream transitive dependency audit findings. It is not loaded by the app or needed for hosting; `npm audit --omit=dev` reports no production npm dependencies with advisories. Reassess the optional CLI dependencies when upgrading the test environment. The vendored browser SDK is separate from npm's audit coverage.

Before launch also manually check real Google sign-in, a second physical device, iOS/Android installation, offline close/reopen, and sign-out after sync. Emulators cannot verify your actual authorized domains, published rules, popup restrictions, or mobile browser storage policies.

## Updating

**Increment `CACHE` in `sw.js` on every release that changes a shell file**, including CSS, JavaScript, configuration, or SDK files. Editing only app files without changing the worker leaves existing installations on the previous cached shell. Keep the asset list synchronized when adding runtime files. No build step is required.

The worker downloads the complete new shell using fresh HTTP requests, then activates without waiting for every installed window to close. `updates.mjs` checks for updates when the PWA resumes (a phone often resumes rather than navigates), and defers the page reload until writes sync, editors close, and the user is idle. A failed install keeps the existing offline shell usable. The immediately previous shell is retained for in-flight requests. Neither cache cleanup nor app updates clear Firebase IndexedDB or authentication.

**One-time upgrade from v7 or earlier:** after deploying v8, open the installed app online, allow its new worker to download, then fully close and reopen the app once. The old page did not contain a controller-change handler, so it cannot automatically reload itself. Future releases use the new update flow; the navigation menu offers **Check for updates**. Do not uninstall or clear site data to force an update while counts are pending.

Browser tests in `tests/updates.spec.js` simulate a legacy v7 upgrade, activation while counts are pending and a draft is open, and an incomplete release download. Test-only deployment controls in `tests/server.mjs` are enabled exclusively with `COUNT_EMULATORS=1`; they are not part of the deployed static app.

Pinned Firebase files came from `https://www.gstatic.com/firebasejs/12.7.0/` (`firebase-app.js`, `firebase-auth.js`, `firebase-firestore.js`). The imports of `firebase-app.js` inside Auth and Firestore are rewritten to `./firebase-app.js` so they stay offline. The older `*-compat.js` files are retained only for upgrade regression tests. Keep them on the same version when upgrading, retain their license notices, and rerun offline tests. `vendor/LICENSE.firebase` contains the upstream Apache 2.0 license.


### Editing History

Open **History** from the menu, then click an entry to see its details, then the pencil icon to change its category, subcategory, date, or time. Quantity is not editable; each new tap records one count, and any existing quantities are preserved. **Save** queues the change immediately, including offline. **Cancel**, the top-right X, Escape, or clicking the backdrop discards unsaved form changes. The red **Delete** button appears only in edit mode, asks for confirmation, and marks the entry voided; its stored record remains. The brief undo toast after adding a count is unchanged.

**Before deploying this release, publish the updated `firestore.rules` to your default Firestore database.** Existing rules allow undo but will reject entry edits. No data migration is needed. Entry IDs and creation timestamps stay unchanged; edits add an incrementing `revision` and server `updatedAt`. Security rules reject stale revisions and edits to deleted entries, including delayed offline writes. If a queued edit is rejected, the app shows an error and Firestore restores the server version; reopen the entry and reapply the edit after syncing.

The date/time editor uses the device's current time zone. Changing the time records that zone, local date, and offset. Changing only category or subcategory preserves the original occurrence timestamp, time zone, local date, and offset exactly. Archived categories and subcategories remain selectable for historical corrections.


### Custom categories and History

Use **Edit** in the menu, then the **+** below the category list to add a named main category (up to 60 characters). Custom categories have a plain background, support subcategories, and can be hidden or restored without losing counts. Names already present in the local category cache, including hidden categories, are rejected; simultaneous offline additions on different devices can still have the same name and remain separate categories with unique IDs. Built-in categories remain first, followed by custom categories in saved order. Existing Firestore rules already support these additions.

**History** now opens a frosted-glass modal from the menu and is no longer shown below the counters. It retains the 30 most recent active entries. Closing entry details returns to History; closing History returns to the counters. Open modals block automatic app-update reloads.


### Rename or delete custom categories

In **Edit**, click a custom category card outside its plus/minus button to rename it. Enter or clicking away saves a changed name; Escape or leaving the name blank cancels. Duplicate names are rejected. The small red X shown during editing deletes a category only when its locally known active total (including subcategory events) is zero. The five built-in categories cannot be renamed or deleted through this UI.

**Publish the updated `firestore.rules` before deploying this release.** Custom-category deletion sets `deleted: true` and `archived: true`, permanently removing the category from both main and Edit lists. Its document and children remain to preserve historical references and accept delayed offline events; any such events still appear in History. No existing quantities or entry documents are removed. Offline/concurrent changes mean the zero-count check is a UI safeguard, not a server-wide assertion. Deleted categories are not offered as new destinations when editing an entry, but an entry already attached to one keeps its reference. A new category may reuse a deleted category's name with a new ID.


### Offline startup on Android

Firebase Auth is initialized with durable IndexedDB/localStorage persistence and no startup popup/redirect resolver. Google sign-in support is passed explicitly only when Sign In is tapped. This avoids loading an online Auth iframe when restoring an existing mobile session. The app uses the same Firebase SDK version (12.7.0), default app name, Auth storage keys, and Firestore cache, preserving installed users' sessions and queued entries. All runtime SDK modules are local and precached; deployment still requires no build step.

After deploying, open the installed app online once, use the refresh icon, and allow it to load the update and sync. Then close it, turn off service, reopen it, and count. Pending events persist through closing and reopening and synchronize automatically when connected again. First-time Google sign-in and initial category setup require internet. Do not uninstall or clear site data to fix an update while counts are unsynced. Browser storage removal/eviction can remove the offline shell and saved data; this cannot be repaired offline. Startup now displays a delayed loading/recovery message if initialization stalls instead of remaining blank.

Regression checks include an Android user agent with touch/mobile settings, a complete browser close/reopen offline, absence of external sign-in startup requests, offline write/reload/reconnect, and migration of a legacy compat session with queued writes.


The first counter view is withheld until Authentication, the saved categories, and the saved entries are ready together. The first render uses a matching pair of cache snapshots or server snapshots, so missing data is not temporarily rendered as zero counts or default category visibility. Cached data can be shown offline without waiting for a server; later cross-device changes still appear normally when synchronized.
