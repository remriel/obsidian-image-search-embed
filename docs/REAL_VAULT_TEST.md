# Disposable-vault verification

Run from C:\Drive\obsidian-daily-plugins\day-03-image-search-embed in PowerShell outside the sandbox with Node 26. The sole test vault is C:\Drive\obsidian-test-vaults\image-search-embed-test. Leave every real vault and any live Obsidian process alone.

## Create the notes and install

- Search Test.md is the editing target. Its last line receives the embed and attribution.
- other/mountain.jpg is a valid JPEG outside attachments. Live results can use provider-specific filenames, so the pick eval also creates an exact basename duplicate in other/ when needed and reports the path Obsidian resolves.
- attachments/duplicate-name-test/ is reserved for additional collision checks.

~~~powershell
$ErrorActionPreference = 'Stop'
$vault = 'C:\Drive\obsidian-test-vaults\image-search-embed-test'
if (Test-Path -LiteralPath $vault) { throw 'Disposable vault already exists. Review it before reusing it.' }
$config = Join-Path $vault '.obsidian'
$plugin = Join-Path $config 'plugins\image-search-embed'
$other = Join-Path $vault 'other'
New-Item -ItemType Directory -Path $plugin, $other, (Join-Path $vault 'attachments\duplicate-name-test') | Out-Null
$note = Join-Path $vault 'Search Test.md'
[IO.File]::WriteAllLines($note, @('# Search Test', '', 'Keep this line above the inserted image.', 'Add the image below.', ''))

Add-Type -AssemblyName System.Drawing
$bitmap = [System.Drawing.Bitmap]::new(2, 2)
try {
    $bitmap.SetPixel(0, 0, [System.Drawing.Color]::Blue)
    $bitmap.Save((Join-Path $other 'mountain.jpg'), [System.Drawing.Imaging.ImageFormat]::Jpeg)
} finally {
    $bitmap.Dispose()
}

Get-Item -LiteralPath .\main.js | Select-Object Name, Length, LastWriteTime
if ((Get-Item -LiteralPath .\main.js).Length -ne 17426) { throw 'Unexpected bundle size. Confirm build provenance before installing.' }
Copy-Item -LiteralPath .\manifest.json, .\main.js, .\styles.css -Destination $plugin
$pluginList = Join-Path $config 'community-plugins.json'
$enabled = @()
if (Test-Path -LiteralPath $pluginList) {
    $enabled = @(Get-Content -LiteralPath $pluginList -Raw | ConvertFrom-Json)
}
if ($enabled -notcontains 'image-search-embed') { $enabled += 'image-search-embed' }
[IO.File]::WriteAllText($pluginList, (ConvertTo-Json -InputObject $enabled -Compress))
[IO.File]::WriteAllText((Join-Path $config 'app.json'), '{"attachmentFolderPath":"attachments"}')
~~~

If Obsidian prompts to trust the vault, enable community plugins in this disposable vault. Confirm it uses attachments for new attachments under **Settings > Files and links**. Leave the plugin settings at their defaults for the evals.

## Launch Obsidian and check the debug target

~~~powershell
$exe = 'C:\Users\Remy\AppData\Local\Programs\Obsidian\Obsidian.exe'
Get-Item -LiteralPath $exe
tasklist /FI "IMAGENAME eq Obsidian.exe"
~~~

If the executable is elsewhere, check the Obsidian shortcut target or per-machine installation. Reuse an existing disposable-vault instance with port 9333. If an existing instance belongs to a real or unidentified vault, use a separate Windows sign-in or test environment to prevent Electron from reusing it. Run the following block only with no existing Obsidian instance in the test environment.

~~~powershell
$cmdLine = '"{0}" --remote-debugging-port=9333 --remote-allow-origins=* --no-sandbox --disable-gpu --disable-dev-shm-usage "{1}"' -f $exe, $vault
$launch = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $cmdLine }
if ($launch.ReturnValue -ne 0) { throw "Obsidian launch failed with code $^($launch.ReturnValue^)" }
$testPid = $launch.ProcessId
"Disposable Obsidian PID $testPid"
~~~

After launching or reusing a test instance, poll for its page target.

~~~powershell
$deadline = (Get-Date).AddSeconds(60)
$page = $null
do {
    try {
        $pages = Invoke-RestMethod -Uri 'http://127.0.0.1:9333/json' -TimeoutSec 2
        $page = $pages | Where-Object { $_.type -eq 'page' -and $_.url -like 'app://obsidian.md/*' -and
            $_.title -like '*image-search-embed-test*' } | Select-Object -First 1
    } catch {
        $page = $null
    }
    if (-not $page) { Start-Sleep -Milliseconds 500 }
} until ($page -or (Get-Date) -ge $deadline)
if (-not $page) { throw 'No disposable vault page on port 9333 within 60 seconds' }
$page | Select-Object type, title, url
~~~

If the copied plugin needs reloading, disable and re-enable it in the disposable vault settings. Keep the debug port local. After the run, stop only the exact test PID that you launched, after confirming it still belongs to that Obsidian process.

## Run the evals and record each exit

Run in order. Exit 0 means the JSON assertions passed. Exit 1 means an assertion, an eval, or the runner failed.

~~~powershell
node tools/cdp-eval.cjs tools/eval-plugin-loaded.js
$LASTEXITCODE
node tools/cdp-eval.cjs tools/eval-search.js
$LASTEXITCODE
node tools/cdp-eval.cjs tools/eval-pick.js
$LASTEXITCODE
node tools/cdp-eval.cjs tools/eval-keyboard.js
$LASTEXITCODE
node tools/cdp-eval.cjs tools/eval-error.js
$LASTEXITCODE
~~~

| Eval | Expected evidence |
| --- | --- |
| eval-plugin-loaded.js | Enabled, instance present, command image-search-embed:search-and-embed registered, and defaults empty folder override, 20, attribution on, all licenses. |
| eval-search.js | Search for mountain returns at least three cards, their first three titles and non-empty thumbnail sources, and no loading or error state at completion. |
| eval-pick.js | A new non-empty file in attachments, an embed and credit line in the editor, and the zero-based cursor on the credit line. collision.resolvedAfter should equal downloadedFile. |
| eval-keyboard.js | First Down focuses card 0. Second Down moves to the next row or the last card. Enter embeds and closes the modal. Escape closes a fresh modal and preserves the note. |
| eval-error.js | No images found for 'zxqvkjwplm'. Try different words. A synthetic result then triggers That image could not be downloaded. Try another one. The modal stays open with Retry visible and the note stays unchanged. |

Manually check actual thumbnail and embed rendering, small-window scrolling, native Escape, and persistence after reopening the note. The keyboard eval uses synthetic events. With the duplicate in place, confirm which attachment Reading view renders. If an original download fails, record the source error and try another result to distinguish a host failure from a general download failure. If search fails, capture the renderer's error and try Retry. If the duplicate resolves to other/, use the new attachment's vault-relative path for ambiguous embeds and rerun the build, smoke test, and disposable checks.

## Observed results
