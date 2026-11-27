
# Image Search and Embed - project state

## RESUME HERE

The operator already verified native install, typecheck, build, and smoke tests for v1.0.0. Use the operator-built workspace bundle main.js (17,426 bytes, Nov 26, 2026 at 5:08 PM local). Iteration 3 changed CSS only in the release files and prepared tools/cdp-eval.cjs plus five evals. The next step is the operator's disposable-vault run in REAL_VAULT_TEST.md. Capture its observed results before making a release decision.

## Goal, ownership, and instructions

- Image Search and Embed v1.0.0, ID image-search-embed, author remriel, minimum Obsidian 1.5.0. Local install with anonymous Openverse search and optional image credits. Codex owns implementation, static review, and verification artifacts. The operator owns the live test and release decision.
- Use only C:/Drive/obsidian-test-vaults/image-search-embed-test for live tests. Leave real vaults and the live Obsidian process alone. No subagents, GitHub operations, or Obsidian community submission.
- Miyo folder discovery was blocked by the approval policy, so no folder search could be scoped or read. Avernus was intentionally excluded by the real-vault restriction. The archive save is pending.

## Architecture and review decisions

- main.ts is the CommonJS plugin entry point. ImageSearchEmbedPlugin registers the command and settings tab and manages one modal. The modal uses anonymous renderer fetch, an AbortController with a 15-second timeout, and a stale-response guard. Search rejection and bad payloads give Retry. HTTP 429 gets dedicated text. There is no requestUrl fallback for search. The operator's HTTP 200 probe establishes API reachability in their shell. Defer a renderer transport change until the live eval shows it is needed.
- buildSearchUrl omits the license when All is selected and sends the configured license code otherwise. resultLimit clamps integer values to 1-20 and defaults invalid values to 20. parseResults keeps the original and thumbnail URLs and credit metadata.
- pick checks the active Markdown editor, uses requestUrl to get image bytes, and rejects failed status, empty or missing bytes, and obvious text/JSON/XML responses. Attachment location honors the override or vault setting. saveImage handles same-folder collisions with a numeric suffix. The embed currently uses image.name and remains sensitive to differently located same-name attachments. The live pick eval reports how Obsidian resolves a real downloaded basename with a duplicate present. Qualify ambiguous links with the saved path if the check resolves a different file.
- The active editor is checked again before insertion. A save completing just as the note or modal closes can leave an attachment without an embed. External image hosts can reject individual originals even if search and previews work.
- styles.css adds a viewport-relative height limit and vertical scrolling to the results grid. Visual verification of focus, scrolling, and rendering requires Obsidian.
- tests/smoke.cjs runs against main.js using mock DOM, fetch, Obsidian APIs, and vault storage. It covers URL and filename helpers, retries, selection, settings, collisions within a folder, attachment bytes, insertion, and closing during download. Runtime source, build, package files and smoke tests were kept intact in Iteration 3.
- tools/cdp-eval.cjs uses Node built-ins and the global WebSocket. It selects a localhost Obsidian target by URL and vault title and verifies the runtime adapter path before executing any eval. Each eval returns JSON. Escape is synthetic and also needs a native key check.

## Environment and prior attempts

- The Iteration 1 proxy failure did not produce a response from Openverse. The operator verified HTTP 200 and result_count 240 on Nov 26, 2026.
- Iteration 2 originally used the Day 2 esbuild executable and mocked V8. The operator subsequently exited 0 for npm install, npm run typecheck, npm run build, and npm test. The esbuild install-script notice was the only installer warning.
- Iteration 3 npm startup hit Windows 0xC0000142 again. Stop after this failure. Do not recreate main.js manually. PowerShell startup and tasklist also failed with that code. Direct disposable-vault creation was denied because the target is outside this writable workspace. The executable and fallbacks could not be confirmed. A bounded loopback check timed out, so no debug target was verified. No Obsidian launch was attempted.
- Direct patch file writes failed in this sandbox. Workspace writes through cmd builtins worked. All six eval/runner files compiled in V8. Mock discovery and WebSocket checks verified the runner's ID matching, unrelated-target rejection, runtime path guard, and plugin settings response.
