# Build a Windows x64 portable ZIP from a verified Node installation and the npm lockfile.
[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][string]$OutFile,
    [switch]$Offline
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$target = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutFile)
if ([IO.Path]::GetExtension($target) -ne '.zip' -or (Test-Path -LiteralPath $target)) {
    throw 'Choose a new .zip path. Existing files are not replaced.'
}
$node = node -p 'process.execPath'
if ($LASTEXITCODE -ne 0 -or -not $node) { throw 'Node.js installation not found' }
$license = Join-Path (Split-Path -Parent $node) 'LICENSE'
if (-not (Test-Path -LiteralPath $license -PathType Leaf)) { throw 'Missing Node.js LICENSE' }
function Check-Node([string]$Exe) {
    $sig = Get-AuthenticodeSignature -LiteralPath $Exe
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '(^|, )CN=OpenJS Foundation(,|$)') {
        throw 'Expected a valid OpenJS Foundation signature'
    }
    & $Exe -e "const [a,b]=process.versions.node.split('.').map(Number); if (process.platform!=='win32'||process.arch!=='x64'||a<22||(a===22&&b<19)) process.exit(1)"
    if ($LASTEXITCODE -ne 0) { throw 'Requires Node.js 22.19+ for Windows x64' }
}
Check-Node $node
$work = Join-Path ([IO.Path]::GetTempPath()) ('llm-fast-' + [guid]::NewGuid().ToString('N'))
$stage = Join-Path $work 'llm-fast'
$deps = Join-Path $work 'deps'
$zip = Join-Path $work 'result.zip'
try {
    foreach ($folder in @($stage, $deps, "$stage/runtime", "$stage/node_modules/undici")) {
        [void][IO.Directory]::CreateDirectory($folder)
    }
    foreach ($file in @('package.json','package-lock.json')) {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $deps
    }
    $flags = @('ci','--prefix',$deps,'--omit=dev','--ignore-scripts','--no-audit','--no-fund')
    if ($Offline) { $flags += '--offline' }
    & npm.cmd @flags
    if ($LASTEXITCODE -ne 0) { throw 'npm ci failed' }
    foreach ($file in @('index.mjs','connect.mjs','relay.mjs','start-relay.mjs','bench.mjs',
                         'start.cmd','speedtest.cmd','quickstart.txt','package.json','package-lock.json')) {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $stage
    }
    # Only runtime files from the clean npm installation, including embedded license files.
    foreach ($file in @('index.js','index-fetch.js','lib','LICENSE','package.json')) {
        Copy-Item -LiteralPath "$deps/node_modules/undici/$file" -Destination "$stage/node_modules/undici" -Recurse
    }
    Copy-Item -LiteralPath $node, $license -Destination "$stage/runtime"
    Check-Node "$stage/runtime/node.exe"
    Push-Location -LiteralPath $stage
    try {
        & "$stage/runtime/node.exe" --input-type=module -e "import {startRelay} from './relay.mjs'; const r=await startRelay({baseURL:'http://127.0.0.1:1/v1'}); await r.close()"
        if ($LASTEXITCODE -ne 0) { throw 'Portable import/loopback check failed' }
    } finally { Pop-Location }
    $out = [IO.Compression.ZipFile]::Open($zip, 'Create')
    try {
        foreach ($file in Get-ChildItem -LiteralPath $stage -File -Recurse -Force | Sort-Object FullName) {
            $name = $file.FullName.Substring($work.Length + 1).Replace('\', '/')
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($out, $file.FullName, $name, 'Optimal')
        }
    } finally { $out.Dispose() }
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target))
    [IO.File]::Copy($zip, $target, $false)
    Get-FileHash -LiteralPath $target -Algorithm SHA256 | Format-List Path, Hash
} finally {
    if (Test-Path -LiteralPath $work) { Remove-Item -LiteralPath $work -Recurse -Force }
}
