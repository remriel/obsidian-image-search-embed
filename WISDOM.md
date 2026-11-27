# Wisdom

## Iteration 1

1. **What are you least confident about right now? What would you do differently?** Whether Openverse is reachable from the Windows context that will run the plugin. I would repeat the same request there and check the HTTP status and response fields.
2. **What's the biggest thing I'm missing about the situation right now? What don't I realize? What would you do differently?** The operator's earlier successful probe and this run's proxy failure can coexist. The proxy failure tells us where this request stopped. I would check from the intended Obsidian test environment before drawing conclusions about the service.
3. **What assumption did you make that, if wrong, would change your answer the most? What would you do differently?** I treated successful verification from this machine as a prerequisite. If the earlier operator probe is meant to satisfy that gate when sandbox networking is blocked, I would build against the supplied response shape and leave live verification open.

## Iteration 2

1. **What are you least confident about right now? What would you do differently?** Real Obsidian's modal focus and live requests from its renderer. In the disposable vault, I would test the full keyboard path from opening the command through insertion and closing the modal.
2. **What's the biggest thing I'm missing about the situation right now? What don't I realize? What would you do differently?** Search results and thumbnails can work while the original image host refuses a download. I would test a known-good original and a failing original, then use Retry and verify the saved bytes in the successful case.
3. **What assumption did you make that, if wrong, would change your answer the most? What would you do differently?** I assumed Obsidian will resolve the requested basename embed to the newly saved attachment. I would add a duplicate basename elsewhere in the disposable vault. If Obsidian resolves the other file, I would use a vault-relative embed for that case.

## Iteration 3

1. **What am I least confident about, and what would I do differently?** Live search from Obsidian's renderer. I'd test it first and capture the renderer error if it fails. That evidence would determine whether to add a requestUrl fallback.
2. **What's the biggest thing you might be missing, and what would I do differently?** Search, thumbnail display, and original download can fail independently. I'd log each outcome and try a second provider if the first original fails.
3. **What assumption would change my answer the most, and what would I do differently?** The basename embed may resolve to the copy in other/ once both files exist. If Obsidian opens the wrong file, I'd qualify ambiguous embeds with the saved attachment's vault-relative path and repeat the check.
