# Run after npm run check. Add intentionally shipped files to release-files.txt.
[CmdletBinding()]
param(
  [string]$OutputDirectory = 'release',
  [switch]$VerifyOnly
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
$version = (Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $root 'package.json') | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Use a numeric release version.' }
if ($OutputDirectory -notmatch '^(release|\.tmp)([/\\][A-Za-z0-9_-]+)*$') {
  throw 'Choose a release or .tmp subdirectory in this checkout.'
}
$folder = $root
foreach ($segment in $OutputDirectory.Split([char[]]'/\')) {
  $folder = Join-Path $folder $segment
  if ([IO.Directory]::Exists($folder) -and (([IO.File]::GetAttributes($folder) -band [IO.FileAttributes]::ReparsePoint) -ne 0)) {
    throw 'Choose an output location without links.'
  }
}
$basename = "featfolk-$version.zip"
$file = Join-Path $folder $basename
$receipt = "$file.sha256"

function Assert-ReleasePath([string]$Name) {
  if ($Name -notmatch '^[\w. -]+(/[\w. -]+)*$' -or $Name -match '(^|/)\.\.?(/|$)' -or
    $Name -match '(^|/)(node_modules|data|release|coverage|test-results|\.git|\.tmp)(/|$)' -or
    $Name -match '\.(db|sql|sqlite.*|key|pem|crt|p12|log|zip|map)$' -or
    ($Name -match '(^|/)\.env' -and $Name -notin @('.env.example','.env.production.example'))) {
    throw "Unshippable name $Name"
  }
  $entry = $root
  foreach ($part in $Name.Split('/')) {
    $entry = Join-Path $entry $part
    if (([IO.File]::GetAttributes($entry) -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
      throw "Refusing linked release input $Name"
    }
  }
  if (-not [IO.File]::Exists($entry)) { throw "Missing release input $Name" }
}

$inputs = [Collections.Generic.SortedSet[string]]::new([StringComparer]::Ordinal)
$listing = Get-Content -Encoding UTF8 -LiteralPath (Join-Path $PSScriptRoot 'release-files.txt')
foreach ($name in $listing) {
  Assert-ReleasePath $name
  if (-not $inputs.Add($name)) { throw "Duplicate release input $name" }
}
foreach ($name in @('index.html','third-party-licenses.md','favicon.svg')) {
  Assert-ReleasePath "dist/$name"
  [void]$inputs.Add("dist/$name")
}
foreach ($image in ($listing | Where-Object { $_ -match '^web/public/media/[a-z]+\.webp$' })) {
  $name = $image.Replace('web/public/','dist/')
  Assert-ReleasePath $name
  if ((Get-FileHash -LiteralPath (Join-Path $root $name)).Hash -ne (Get-FileHash -LiteralPath (Join-Path $root $image)).Hash) {
    throw "Media differs from the current bundle. Rebuild $name"
  }
  [void]$inputs.Add($name)
}
$assets = Get-ChildItem -LiteralPath (Join-Path $root 'dist/assets') -File -Force
foreach ($asset in $assets) {
  if ($asset.Name -cnotmatch '^[a-zA-Z0-9._-]+-[a-zA-Z0-9_-]{8}\.(js|css|woff2|png)$') {
    throw 'Unexpected built asset. Run a clean build first.'
  }
  $name = 'dist/assets/' + $asset.Name
  Assert-ReleasePath $name
  [void]$inputs.Add($name)
}
$html = Get-Content -LiteralPath (Join-Path $root 'dist/index.html') -Raw -Encoding UTF8
$links = [regex]::Matches($html,'(?:src|href)="/(assets/[^"]+)"')
if ($links.Count -lt 2 -or $html -notmatch '\.js"' -or $html -notmatch '\.css"') { throw 'Missing bundle entry points.' }
foreach ($link in $links) {
  if (-not $inputs.Contains('dist/' + $link.Groups[1].Value)) { throw 'Run a complete production build.' }
}

function Test-ReleaseArchive([string]$Path) {
  $reader = [IO.Compression.ZipFile]::OpenRead($Path)
  try {
    $seen = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
      foreach ($entry in $reader.Entries) {
        $name = $entry.FullName
        if (-not $inputs.Contains($name) -or -not $seen.Add($name)) { throw "Unexpected entry $name" }
        $stream = $entry.Open()
        try { $hash = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-','') }
        finally { $stream.Dispose() }
        if ($hash -ne (Get-FileHash -LiteralPath (Join-Path $root $name) -Algorithm SHA256).Hash) {
          throw "Release differs from source at $name"
        }
      }
    }
    finally { $sha.Dispose() }
    if ($seen.Count -ne $inputs.Count) { throw 'An expected file was not packaged.' }
  }
  finally { $reader.Dispose() }
}

if (-not $VerifyOnly) {
  if ([IO.File]::Exists($file) -or [IO.File]::Exists($receipt)) {
    throw 'This version already exists. Verify it or use a fresh output directory.'
  }
  [void][IO.Directory]::CreateDirectory($folder)
  $temporary = Join-Path $folder ('.build-' + [Guid]::NewGuid().ToString('N') + '.zip')
  $stamp = [DateTimeOffset]::new(2026,12,22,0,0,0,[TimeSpan]::Zero)
  try {
    $zip = [IO.Compression.ZipFile]::Open($temporary,[IO.Compression.ZipArchiveMode]::Create)
    try {
      foreach ($name in $inputs) {
        $entry = $zip.CreateEntry($name, [IO.Compression.CompressionLevel]::Optimal)
        $entry.LastWriteTime = $stamp
        $source = [IO.File]::OpenRead((Join-Path $root $name))
        try {
          $target = $entry.Open()
          try { $source.CopyTo($target) }
          finally { $target.Dispose() }
        }
        finally { $source.Dispose() }
      }
    }
    finally { $zip.Dispose() }
    Test-ReleaseArchive $temporary
    $checksum = (Get-FileHash -LiteralPath $temporary -Algorithm SHA256).Hash.ToLowerInvariant()
    [IO.File]::Move($temporary,$file)
    $output = [IO.File]::Open($receipt,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write)
    try {
      $bytes = [Text.Encoding]::ASCII.GetBytes("$checksum  $basename" + [char]10)
      $output.Write($bytes,0,$bytes.Length)
    }
    finally { $output.Dispose() }
  }
  finally {
    if ([IO.File]::Exists($temporary)) { Remove-Item -LiteralPath $temporary -Force }
  }
} else {
  Test-ReleaseArchive $file
}
$actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $file).Hash.ToLowerInvariant()
if ((Get-Content -Raw -LiteralPath $receipt).Trim() -ne "$actual  $basename") { throw 'Archive checksum mismatch.' }
Write-Output "Verified $($inputs.Count) files in $file"
Write-Output "SHA-256 $actual"
