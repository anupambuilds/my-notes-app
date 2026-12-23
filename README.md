# My notes

A small, private notes app with live Markdown formatting. It runs on GitHub Pages, works offline, and keeps notes in a private GitHub repository you own.

This repository holds only the app. **No notes are ever stored here.**

## Set up a device

1. Create a private repository for your notes, for example `my-notes-data`.
2. Create a fine-grained personal access token for that repository only, with **Contents: Read and write**.
3. Open the app, click the sync status at the bottom of the notes list, and paste the token. It stays in that browser.

## How notes are stored

- One Markdown file per note, in the `notes` folder of the private repository.
- Every save is a commit, so older versions stay in the history.
- A comment at the end of each file, hidden when GitHub displays it, keeps the exact note and its sync history. Edits from two devices are merged.
- Files can be edited on GitHub too. The app shows up to 1,000 notes.

## Branches

- `main` is the live app.
- `v1` is the first version.

## Developing

No build step: the files here are what is served. After changing any of them run `node dev/stamp.mjs`, so that devices pick up the new version. Tests are in `dev`, and are run from this folder, for example `node dev/test-github.mjs`. They need Playwright. The editor bundle, `editor-lib.js`, is rebuilt with `npm run build` in `dev`.

The Inter typeface is included under the SIL Open Font License, see `fonts/LICENSE.txt`.
