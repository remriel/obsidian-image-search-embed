# Image Search and Embed

Search Openverse for images and save a copy to your Obsidian vault. Image Search and Embed inserts a wiki embed at the cursor and can add the photographer's credit below it. Version 1.0.0 requires Obsidian 1.5.0 or later.

## Install locally

1. In the vault, create .obsidian/plugins/image-search-embed/ and copy main.js, manifest.json, and styles.css into it.
2. Reload Obsidian. In Settings > Community plugins, enable Image Search and Embed.
3. Open a Markdown note in editing mode and place the cursor where the image should go.

This version is distributed as a local install and has not been submitted to the Obsidian community directory.

## Search and embed

Run **Image Search and Embed: Search and embed an image** from the command palette. Enter a search and press Enter or click **Search**. Click a result to embed it, or press Down from the search field to focus the grid. Use the arrow keys to move through results, Enter to pick one, and Esc to close. If search or download fails, use **Retry** in the modal. A selected result downloads the original image to the attachments folder. If the name is taken in that folder, the downloaded copy gets a numbered suffix.

## Settings

| Setting | Default | Behavior |
| --- | --- | --- |
| Attachments folder | Vault default | Leave blank to use Obsidian's setting. If it is unset, the plugin uses attachments. Set a vault-relative path to override it. Missing folders are created on download. |
| Maximum results | 20 | Choose 1 to 20 images per search, within Openverse's anonymous page limit. |
| Include attribution | On | Add an italic credit line immediately below the embed. |
| License filter | All | Choose All, CC BY, CC BY-SA, CC BY-NC, CC BY-ND, CC0, or Public Domain Mark. |

The credit has the form *Photo by Kamil Porembinski, CC BY-SA 2.0, via Openverse*. If Openverse supplies no photographer, it says *Unknown photographer*. The credit is concise and uses the catalog metadata. Check the original source and license for reuse requirements if you plan to distribute the image.

## Privacy and network use

The plugin runs locally in Obsidian. It has no account, API key, LLM, or plugin telemetry. It sends the search terms to Openverse, requests previews from the thumbnail URLs in the results, and downloads the selected original from its listed image host. Anonymous Openverse requests are rate-limited. Plugin settings and downloads stay in the vault. The plugin only edits the active note to insert the embed and optional credit, with no vault-wide scan.

## Build from source

Run npm install, npm run typecheck, npm run build, and npm test. The smoke tests use mock search responses, an in-memory vault, and a fake Obsidian modal.

## Tested in a disposable vault

The disposable-vault test is prepared and awaits execution. Search Test.md is the editing target. A JPEG in other/ and an exact basename duplicate of the downloaded file exercise Obsidian's link resolution with same-name files outside attachments.

The CDP checks cover plugin loading and defaults, live Openverse search, thumbnail sources, downloaded bytes, insertion and credit at the cursor, duplicate-name resolution, keyboard events, an empty search, and download error feedback. Check actual image rendering, small-window scrolling, native keyboard behavior, and note persistence in the Obsidian UI. Setup and expected results are in [Disposable-vault verification](docs/REAL_VAULT_TEST.md).
