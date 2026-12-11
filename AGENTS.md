# AGENTS.md

Guidance for every AI agent working in this repository (Codex reads this file directly; Claude Code loads it through `CLAUDE.md`). It is the one copy
of the conventions. Do not duplicate them elsewhere, and do not add task history or release narrative to it: those belong in `ROADMAP.md`, the task's
epic and the PR body.

This repository follows the conventions of [`sovereignfs/sovereign`](https://github.com/sovereignfs/sovereign) (its `AGENTS.md`,
`docs/building-an-app.md` and `docs/development-workflow.md`) and of [`sovereignfs/tusk`](https://github.com/sovereignfs/tusk) (its `AGENTS.md`, the
closest model: an app of its own built from a roadmap, whose sync, personal key and git backup Wallet builds on), and takes the mail outbox and
notices from `sovereignfs/tally`. Where this file is silent, do what Tusk does; where they differ, this file says which.

## What this is

**Wallet**, an app of the Sovereign suite exactly as Tusk, Fjord, Ledger, Tally and Roam are: the private things a person carries — cards with
scannable codes, identity documents, and (phase 2) health data, a journal and printable medical summaries; (phase 3) a business card, phone wallet
passes, NFC tags and one-off share links. **Everything is encrypted in the browser** under the suite's keys (the account's app key, from core when hosted and from the app's own vault when alone,
`docs/rfcs/0001-wallet-on-the-suites-encryption.md`; not yet audited): the server stores ciphertext and never holds a key that opens an entry. **Offline first**, with each entry living on this device only, synced, or online only, and a
fully offline mode. A Sovereign instance can host it, and **it runs fully on its own, with every feature, needing no instance**. It replaces the
legacy plugin `sovereignfs/sovereign-plugin-wallet`, none of whose code, data or interface is carried over (its finance track is Ledger's). It is a
full PWA on Next.js, with its own database (sqld, a SQLite file or PostgreSQL) and files under `/data`, signing people in with its own accounts when it runs
alone and through a Sovereign core when it is hosted (one way per instance, never both), from one image. Four phases: cards and documents (the MVP), health, out into the world, sharing and native.

**What is built is a cut of phase 1** (`ROADMAP.md`, "The 0.1.0 cut"): the foundation, sign-in locally and through Sovereign, the encryption (on the suite's
keys: the keyring, unlocking, the `synced` tier's sync) and QR cards. `DESIGN.md` is the design of the whole, `ROADMAP.md` the order and where it stands, and
what is not built yet is marked ⏭ there.

## Source of truth

Read the relevant document before a task. Where two disagree, the earlier one wins and the later one is stale and should be fixed:

1. **The contracts Sovereign publishes**, in the `sovereign` repository: `contracts/app-manifest.md`, `contracts/env.md`, `docs/using-the-sdk.md` and
   `docs/specs/sdk.md`, `docs/specs/design-system.md` and `docs/design-system.md`, `docs/connecting-an-app.md`. A gap is raised in `sovereign`, not
   patched here.
2. **`DESIGN.md`**: what Wallet is and how it is built, with numbered sections that tasks cite.
3. **`docs/specs/`** (the vault's and sync's formats, written by tasks 3.15 and 4.2; the backup's comes with 8.1): standalone specifications with test
   vectors. The code follows them; changing a format changes its spec, its version byte and its vectors in the same PR.
4. **`ROADMAP.md`**: the order of work, one row per task, canonical for status.
5. **`docs/epics/`**: each task's detail (goal, "Accepts when", and once done, how it was done and what was left out).

Directories are created when they are needed. Research (`docs/research/`), RFCs (`docs/rfcs/`), ADRs (`docs/adrs/`) and workstreams
(`docs/workstreams/`) are used as Sovereign and Tusk use them. A documented "not now" is a valid outcome.

## Planning workflow

- **The developer assigns the task** at the start of a session. There is no "next task" pointer in any file; read `ROADMAP.md` for the queue and ask
  which to pick up.
- **Task IDs are permanent** (`4.3`): use them in cross-references and dependency lists, never in branch names, commit messages or PR titles.
- **A finished task is marked done in its roadmap row and written up in its epic** (Done as: what, where, what was left out), in the same change as
  the work.
- **Copying from Tusk or Tally is said, not hidden:** a task that copies a file names it in its Done as, and changes in behaviour are stated.
- **Epic 21 is work in `sovereign`;** a Wallet task that depends on it waits for the published release. Where Tally or Roam needs the same part, one
  build serves all.
- **Phase 4 (epics 18, 19) is an outline;** its tasks are detailed when phase 3 is released.
- **`DESIGN.md` §33 lists what still waits on an input** (the medical review, Apple and Google accounts, PRF on real devices, the independent review);
  the task it blocks says so.

<!-- sovereign:shared:begin -->

## Working conventions (shared by every app of the suite)

- **Two branches.** Work lands on `develop`, committed directly or through a feature branch (`feat/`, `fix/`, `docs/`, `chore/` and a
  slug) cut from an up-to-date `develop` and merged into it by draft pull request with rebase and merge. `main` is what is released: it
  is protected and changes only by a promotion pull request from `develop`, merged with a merge commit (`CONTRIBUTING.md`).
- **Never commit or push without being asked.** Prepare changes in the working tree and stop. **Never merge a pull request
  automatically.**
- **Commits explain why, not just what:** `type(scope): summary` (`feat`, `fix`, `docs`, `chore`) under 72 characters, a body wrapped at
  100, a `Verified:` line naming what was run, one logical change each. An agent's commits end with its own model-agnostic trailer:
  `Co-Authored-By: Claude Code <noreply@anthropic.com>` or `Co-Authored-By: Codex <noreply@openai.com>`, never one naming a model (the
  promotion check refuses it).
- **Pull requests into `develop` are drafts,** marked ready only on instruction; the body says what changed and why and ends with the
  agent's footer.
- **A version is set with its changelog section,** in the same change: `version` in `package.json` (or, in a repository of several
  components, the file `sovereign.json` names for it) and `## [X.Y.Z] - date` in its changelog, in plain words for someone upgrading. A
  promotion titled `Release` with that version's tag publishes it on merge (`RELEASING.md`).
- **The version follows the change, by semver:** a `fix/` is a patch, a `feat/` a minor, a breaking change a major with a note for whoever
  upgrades; `chore/` and `docs/` change no version unless they change what the app offers. Its tag is `vX.Y.Z`, with the `tagPrefix`
  `package.json` names in front, made on the promotion's merge commit, never by hand.
- **One task, one branch, one pull request,** reviewed before the next begins. `develop` and `main` are never rewritten: fix a commit
  message before it reaches `develop`.
- **CI runs only for `main`:** on pull requests into it that are not drafts, before a release and by hand; never for `develop` or a
  feature branch, which the pre-push hook (`pnpm run verify`) checks locally.
- **Verify before claiming done,** and show the output. A regression test is trusted only after it has been seen to fail against the code
  it guards.
- **Docs are part of the change:** a statement a change makes false is fixed in the same change.
- **Flag Docker-config impact immediately:** a new or renamed environment variable, port, on-disk path or native dependency may need the
  `Dockerfile`, `.dockerignore` or `compose.yml` changed. Those are shared files, the same in every app: change them in the template, or
  list the one this app must keep as its own under `sovereign.unmanaged` and change it here, in the same change.
- **Shared files are written, not edited:** the files `npm create @sovereignfs app sync` writes (this section among them) are changed
  in the template, in sovereignfs/sovereign, and taken with the next sync; a file this app keeps as its own is listed in `package.json`
  under `sovereign.unmanaged`.
- **Commands are this app's package manager's:** `pnpm install`, `pnpm run dev`, `pnpm run build`, `pnpm run verify`. Never add a second
  lockfile.

## Rules every app of the suite keeps

- **Naming:** user-facing text says "app"; "client" is the protocol term, for code and the settings that register one. Every environment
  variable carries the app's prefix (`WALLET_`), and every one the code reads is declared in `.env.example`, a secret also as
  `NAME_FILE`.
- **No secret has a default:** a required setting the app cannot start without stops it at start-up, saying which; it is never filled in.
- **Every server action and route decides for itself:** it asks who is calling (the session) before it reads or changes anything, and
  one that changes something checks the request came from the app's own origin. A page's guard protects nothing, since a `'use server'`
  function is a public endpoint.
- **A person's data is theirs alone:** every statement that reads, changes or deletes it names the owner, from the session, never from
  the request; their data and files are deleted with the notice that they deleted their account.
- **People's files go only through `@sovereignfs/storage`,** in the app's own folder; a type is judged by the bytes, and only an image is
  shown inline.
- **Tokens and keys are compared in constant time,** never logged, and the refresh token is the SDK's to send; nothing from a request is
  put into a shell command.
- **Every outbound `fetch` has a timeout,** and a server render never waits on another service without one.
- **The data layer is async and migrations only move forward:** a migration in `migrations/` is applied once, in name order, at start;
  one that has been released is never edited, and a change is a new file.
- **Configuration is read at run time:** never `NEXT_PUBLIC_*` for a value that differs between instances, since it is fixed at build;
  the image bakes in no environment and no `.env` file.
- **The interface is `@sovereignfs/ui`'s:** its components, and its semantic `--sv-*` tokens for colour; no hard-coded colour, no
  Tailwind, no CSS-in-JS. The content security policy is a nonce, never `'unsafe-inline'` for scripts.
- **Read the Next.js docs that come with the installed version** (`node_modules/next/dist/docs/`) before writing Next.js code; it
  changes faster than anything remembered.

<!-- sovereign:shared:end -->

## Rules of an app

Tusk's rules, as they apply here, and Wallet's own. They describe the app as `DESIGN.md` designs it.

- **Every feature works with no Sovereign instance.** In a suite, core is the way in (never beside Wallet's own accounts, `DESIGN.md` §25.1) and adds a bell,
  email and activity; a feature that only works with core is not done.
  A call to core that fails, is refused or is not supported changes nothing but that call (`DESIGN.md` §25.4). **Files and backups are always Wallet's
  own.**
- **The server never reads an entry.** Every entry's shape, body and files are sealed in the browser through `src/core/vault/` (`DESIGN.md` §8) before
  they leave memory, and opened only in the browser. **No server code imports `src/core/vault/`'s opening functions for entries**, and no route
  accepts an entry field in plain text. The server's own key (`src/crypto/`) seals only the server's secrets (§8.7), never an entry.
- **The kind of an entry is in its sealed shape,** never a column. The server sees only `DESIGN.md` §8.5's list; a new column on `entry` is a design
  change.
- **Keys stay in memory, non-extractable, and go at lock.** The suite's app key is the SDK's and Wallet never stores it; the keyring root and entry keys
  are `CryptoKey`s with `extractable: false` once loaded, the root's bytes exist only while the device vault is made or read and are overwritten (**the vault holds the root as base64url text, which cannot be overwritten, so it is held only between the vault's opening and its shutting: `src/keyring/device-vault.ts` shuts it straight after every read**); locking clears them,
  the in-memory index, decrypted object URLs and screen state (§9.1). **A reload may open the wallet again only as §9.2 says** (the suite's key, the same tab,
  inside the lock times, `src/keyring/resume.ts`): never from a key Wallet stored, and never after a lock.
- **The device's store holds ciphertext only:** IndexedDB, Cache Storage and the service worker cache never hold a plaintext entry, and **never
  anything of an Online only entry** (§10.2). The raw-dump test (3.6) guards this and is extended with every new kind.
- **Tier and mode rules are in the statement:** a body only for `synced` and `server` entries, a `device` tier change only from its holder, no body in
  fully offline mode (§5.2).
- **The format has one implementation and a specification:** what Wallet adds to the suite's cipher (§8), sync (§11) and backup (§23) live in `src/core/` and in
  `docs/specs/` with test vectors; a change updates both and bumps the version it names. **Never invent a format beside them.**
- **`src/core/` is portable:** no React, Next.js, `src/server/` or DOM beyond WebCrypto, `TextEncoder`/`TextDecoder` and `fetch` (a lint rule), so a
  native app can take it (§31.2).
- **A pure figure has one implementation,** in `src/core/`: Due, BMI, units, the test catalogue and conversions, trends, flags, journal aggregates,
  vCard, search, merge. The browser runs them; the tests run them in Node.
- **Entries are written only through the one path:** `writeEntry` validates, seals, writes the store and the outbox in one transaction; `/api/sync`
  applies it in one short transaction that increments the account's `seq`. A replayed mutation writes nothing. **Conflicts are merged on the device**
  (§11.5). Nothing anyone typed is thrown away: a refused change goes to Couldn't sync.
- **The keyring root's first record, the suite's key records, devices, the backup connection, publishing and share links are online operations,** decided by
  the server at once.
- **A person's rows carry `account_id`; the permission is in the statement.** A refusal reads as not found. A route, operation or mutation finds the
  session first, checks `Origin` on a write, is listed in `src/access/routes.ts`, and has a test calling it as a second person. Phase 3's `/c/<slug>`
  and `/s/<id>` are the only routes without a session.
- **Everything of an account is removed by `People.deletePerson`** (`src/sovereign/people.ts`), files under `/data/blobs` included, safe to run twice.
  **A new table is handled there in the same change,** with a test that seeds one of each.
- **Images are processed in the browser before encryption,** every piece of metadata removed (§11.6); the server never sees a file's name, type or
  dimensions.
- **What leaves the encryption is the person's explicit choice, said in a sentence first:** passes, public cards, Google Wallet, the readable export
  (§19.3, §20, §23.4). Pass routes store and log nothing of what they sign.
- **A share link's key is only ever in the URL fragment;** the server never receives it, logs it or puts it in a redirect.
- **Health is records, not advice:** flags only against the report's own range; no built-in ranges but the adult BMI bands; the "not medical advice"
  line on health screens (§16.9).
- **A job claims its work in the database** and is safe to run twice and from two processes.
- **Logs hold no entry content (the server has none), no names, emails, addresses or file names:** an id and a kind of failure. Credentials and share
  keys never appear in an error, a log, a URL or the browser.
- **The browser talks only to its own server.** No third-party load or request; WebAssembly modules, the pdf.js worker and fonts are served by Wallet.
  The only navigation elsewhere is the person opening a Google Wallet link (§20.2). What people write is rendered as text, never HTML.
- **The database has three forms and two dialects:** a schema and migrations per dialect, generated with `pnpm db:generate`, never written by hand or
  `push`ed (a change of data only, which no diff of the schema makes, is a `--custom` one, whose statements are written once); standard SQL, values bound; no `LISTEN/NOTIFY`, trigger, extension or foreign key; every deletion names what it deletes, in a transaction;
  short transactions, nothing held across a call to core, SMTP or GitHub. A data-layer test runs on sqld, a `file:` database and PostgreSQL. **Tests
  read `WALLET_TEST_*` and never the app's variables, and never reach the internet.**
- **A released migration is never edited:** a fix is a new migration.
- **The manifest is the one copy** (`sovereign.manifest.json`) of what an instance reads. `pnpm manifest:check` passes, and the image is built with
  `pnpm exec sovereign-manifest docker-args`. The port is 3006 everywhere.
- **Environment variables carry the prefix `WALLET_`,** declared once through `@sovereignfs/config`; every one is in `.env.example`; the server
  refuses to start on a wrong setting; no secret has a default; never `NEXT_PUBLIC_*` for a value that varies at run time.
- **The design system is imported from `@sovereignfs/ui` directly,** pinned exactly; style with `--sv-*` tokens only (codes are drawn black on white
  by design); Hanken Grotesk served by the app. **Reusable UI is built in `@sovereignfs/ui` in `sovereign`, released, then used** (epic 21), never
  forked here.
- **Never fork a navigation decision by viewport;** fork only what is rendered. Every chart has a list of the same.
- **User-facing words are "wallet", "entry", "card", "document", "family member", "Me", "recovery kit", "lock", "unlock", "This device
  only", "Synced", "Online only", "Fully offline", "Due", "backup file", "app"** (`DESIGN.md` §4), never "vault", "tier", "stub", "blob", "DEK",
  "plugin", "tenant", "client", "E2EE" or "dependant".
- **Next.js tracks the latest stable release.** Read the guide bundled with the installed version (`node_modules/next/dist/docs/`) before writing Next
  code.
- **TypeScript is strict.** No `any` without a comment; prefix an intentionally unused identifier with `_`; never disable a lint rule inline without a
  comment.

## pnpm

As Tusk's: `pnpm install --frozen-lockfile` for every routine install; `pnpm-workspace.yaml` carries pnpm's settings and the Dockerfile copies it;
pnpm refuses a release less than a day old and an install script nobody decided on (each in `allowBuilds` is decided in its task); an exception in
`minimumReleaseAgeExclude` only for a package of ours, exact-pinned. Never accept pnpm's offer to add one. **Cryptographic dependencies**
(`@sovereignfs/sdk`, whose cipher is the suite's, and `@sovereignfs/pwa`, whose device vault keeps the root on the device) are pinned exactly and updated only in a PR of their own that reruns the format's test vectors.

## Commands

| Command                                                         | What                                                                                                                                 |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm install --frozen-lockfile`                                | Install, from the lockfile                                                                                                           |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` | Format, lint (including the two import rules), types, unit and data-layer tests (a file; `WALLET_TEST_*` select sqld and PostgreSQL) |
| `pnpm build`                                                    | The standalone build (it copies the scanner's `.wasm` into `public/zxing/` first)                                                    |
| `pnpm build:tools`                                              | The operator tool, `tools/wallet-admin.mjs`, as one file (the Dockerfile runs it after `pnpm build`)                                 |
| `pnpm e2e`                                                      | Playwright, against a build: Chromium, a phone, WebKit, and Chromium with a fake camera and authenticator                            |
| `pnpm boot-check`                                               | A built server against the database the environment names                                                                            |
| `pnpm db:generate <name>`, `pnpm db:dev`                        | Generate a migration for both dialects and both stores; start sqld or PostgreSQL in Docker                                           |
| `pnpm manifest:check`                                           | `sovereign.manifest.json` is valid                                                                                                   |
| `pnpm seed`, `pnpm seed -- --reset`, `--remove`                 | A development wallet with its recovery kit in `seed/` (never in production)                                                          |
| `scripts/deploy-check.sh`                                       | Bring the image up in every documented setup                                                                                         |

## Layout

`app/` routes (one signed-in page for every address of the area, `app/(app)/[...path]`, which the browser turns into a screen from the address), `src/core/`
(portable: `vault/`, `entries/`, `sync/`; no React, Next.js, Node, DOM or `@sovereignfs/*`), `src/keys/` (the suite's key in the page, over both modes, and the SDK's
cipher), `src/keyring/` (keys in memory, locking, unlocking through the device vault), `src/local/` (the device's store, the wallet, the sync loop), `src/server/` (entries and the wrapped
keyring root: stores ciphertext, never imports `src/core/vault`), `src/barcode/` (drawing and
scanning codes), `src/screens/` and `src/ui/` (the screens), `src/db/`, `src/auth/`, `src/crypto/` (the server's own key), `src/sovereign/` (core's notices and
`People.deletePerson`), `src/admin/` (the operator's tool, bundled into `tools/`), `src/config/`, `src/security/`, `src/sw/`, `src/jobs/`, `src/limits/`, `src/access/` (the table of routes), `docs/specs/` (the
formats), `docs/research/`, `docs/epics/`, `migrations/`, `deploy/`, `e2e/`, `scripts/`.
