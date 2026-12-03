<#
  DUB BOOTH - tiny local web server for Windows (start.bat uses it when Python is not installed).

  Serves ONLY the files inside this folder, at http://localhost:8765/, to this computer only.
  YouTube and TikTok clips need the game to come from a server like this one (their players refuse
  pages opened straight from a file). Press Ctrl+C (or close the window) to stop it.

  Usage:  powershell -NoProfile -ExecutionPolicy Bypass -File serve.ps1 [-Port 8765] [-Open]
#>
param(
  [int]$Port = 8765,
  [switch]$Open
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0

$here = $PSScriptRoot
if (-not $here) { $here = Split-Path -Parent $MyInvocation.MyCommand.Definition }
$Root = [System.IO.Path]::GetFullPath($here)
if ($Root.Length -gt 3) { $Root = $Root.TrimEnd('\', '/') }   # keep 'C:\' intact if the game sits at a drive root
$RootPrefix = $Root
if (-not $RootPrefix.EndsWith([string][System.IO.Path]::DirectorySeparatorChar)) { $RootPrefix += [System.IO.Path]::DirectorySeparatorChar }
$Url = "http://localhost:$Port/"
$MaxChunk = [int64](8MB)   # largest piece of a file sent for an open-ended Range request

$Mime = @{
  '.html' = 'text/html; charset=utf-8';  '.htm' = 'text/html; charset=utf-8'
  '.js'   = 'text/javascript; charset=utf-8'; '.mjs' = 'text/javascript; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8';   '.json' = 'application/json; charset=utf-8'
  '.svg'  = 'image/svg+xml';  '.png' = 'image/png';  '.jpg' = 'image/jpeg';  '.jpeg' = 'image/jpeg'
  '.gif'  = 'image/gif';      '.webp' = 'image/webp'; '.ico' = 'image/x-icon'
  '.webm' = 'video/webm';     '.mp4' = 'video/mp4';   '.m4v' = 'video/mp4';  '.mov' = 'video/quicktime'
  '.vtt'  = 'text/vtt; charset=utf-8';   '.srt' = 'text/plain; charset=utf-8'; '.txt' = 'text/plain; charset=utf-8'
  '.md'   = 'text/plain; charset=utf-8'
  '.wav'  = 'audio/wav';      '.mp3' = 'audio/mpeg';  '.ogg' = 'audio/ogg'
}
$Reserved = '^(con|prn|aux|nul|com[0-9]|lpt[0-9]|clock\$)(\..*)?$'

function Get-SafeText([string]$s) {
  if ($null -eq $s) { return '' }
  $t = $s -replace '[^\x20-\x7E]', '?'
  if ($t.Length -gt 160) { $t = $t.Substring(0, 160) + '...' }
  return $t
}

# Map a raw request path ("/js/game.js?x=1") to a full file path inside $Root, or $null if it is not allowed.
function Resolve-LocalPath([string]$raw) {
  $p = $raw
  $cut = $p.IndexOfAny([char[]]@('?', '#'))
  if ($cut -ge 0) { $p = $p.Substring(0, $cut) }
  if (-not $p.StartsWith('/')) { return $null }
  try { $decoded = [System.Uri]::UnescapeDataString($p) } catch { return $null }
  if ($decoded.IndexOf([char]0) -ge 0) { return $null }
  if ($decoded.Contains('\') -or $decoded.Contains(':')) { return $null }   # backslashes, drives, streams
  $bad = [System.IO.Path]::GetInvalidFileNameChars()
  $parts = @($decoded.Split('/') | Where-Object { $_ -ne '' })
  foreach ($seg in $parts) {
    if ($seg.StartsWith('.')) { return $null }                 # '..', '.', hidden files such as .git
    if ($seg.EndsWith('.') -or $seg.EndsWith(' ')) { return $null }
    if ($seg.IndexOfAny($bad) -ge 0) { return $null }
    if ($seg -match $Reserved) { return $null }                # CON, NUL, COM1 ...
  }
  $rel = $parts -join [System.IO.Path]::DirectorySeparatorChar
  try { $full = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($Root, $rel)) } catch { return $null }
  $ok = $full.Equals($Root, [System.StringComparison]::OrdinalIgnoreCase) -or
        $full.StartsWith($RootPrefix, [System.StringComparison]::OrdinalIgnoreCase)
  if (-not $ok) { return $null }
  return $full
}

function Send-Text($res, [int]$code, [string]$text, [bool]$head) {
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($text)
  $res.StatusCode = $code
  $res.ContentType = 'text/plain; charset=utf-8'
  $res.ContentLength64 = $bytes.Length
  if (-not $head) { $res.OutputStream.Write($bytes, 0, $bytes.Length) }
}

function Send-File($req, $res, [string]$full, [bool]$head) {
  $info = New-Object System.IO.FileInfo($full)
  $len = [int64]$info.Length
  $ext = $info.Extension.ToLowerInvariant()
  $type = 'application/octet-stream'
  if ($Mime.ContainsKey($ext)) { $type = $Mime[$ext] }
  $start = [int64]0
  $end = $len - 1
  $status = 200
  $range = $req.Headers['Range']
  if ($range -and $range -match '^\s*bytes=(\d*)-(\d*)\s*$') {
    $a = $Matches[1]; $b = $Matches[2]
    if ($a -ne '' -or $b -ne '') {
      try {
        if ($a -eq '') {
          $n = [int64]$b
          $start = [Math]::Max([int64]0, $len - $n)
          $end = $len - 1
          if ($n -eq 0) { $start = $len }
        } else {
          $start = [int64]$a
          if ($b -ne '') { $end = [Math]::Min([int64]$b, $len - 1) }
          else { $end = [Math]::Min($len - 1, $start + $MaxChunk - 1) }
        }
      } catch { $start = $len }
      if ($start -ge $len -or $start -gt $end) {
        $res.AddHeader('Content-Range', "bytes */$len")
        Send-Text $res 416 'Range not satisfiable' $head
        return 416
      }
      $status = 206
    }
  }
  $count = $end - $start + 1
  if ($count -lt 0) { $count = 0 }
  $res.StatusCode = $status
  $res.ContentType = $type
  $res.AddHeader('Accept-Ranges', 'bytes')
  $res.AddHeader('Cache-Control', 'no-cache')
  $res.AddHeader('X-Content-Type-Options', 'nosniff')
  if ($status -eq 206) { $res.AddHeader('Content-Range', "bytes $start-$end/$len") }
  $res.ContentLength64 = $count
  if (-not $head -and $count -gt 0) {
    $fs = [System.IO.File]::Open($full, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
    try {
      [void]$fs.Seek($start, [System.IO.SeekOrigin]::Begin)
      $buf = New-Object byte[] 65536
      $left = $count
      while ($left -gt 0) {
        $want = [int][Math]::Min([int64]$buf.Length, $left)
        $got = $fs.Read($buf, 0, $want)
        if ($got -le 0) { break }
        $res.OutputStream.Write($buf, 0, $got)
        $left -= $got
      }
    } finally { $fs.Dispose() }
  }
  return $status
}

function Invoke-Request($ctx) {
  $req = $ctx.Request
  $res = $ctx.Response
  $method = $req.HttpMethod
  $raw = $req.RawUrl
  $head = ($method -eq 'HEAD')
  $status = 500
  try {
    if (-not $req.IsLocal) {
      $status = 403; Send-Text $res 403 'Forbidden' $head
    } elseif ($method -ne 'GET' -and $method -ne 'HEAD') {
      $res.AddHeader('Allow', 'GET, HEAD')
      $status = 405; Send-Text $res 405 'Method not allowed' $false
    } else {
      $full = $null
      if ($raw) { $full = Resolve-LocalPath $raw }
      if ($null -eq $full) {
        $status = 404; Send-Text $res 404 'Not found' $head
      } elseif ([System.IO.Directory]::Exists($full)) {
        $pathOnly = $raw
        $q = $pathOnly.IndexOf('?')
        if ($q -ge 0) { $pathOnly = $pathOnly.Substring(0, $q) }
        $index = [System.IO.Path]::Combine($full, 'index.html')
        if (-not $pathOnly.EndsWith('/')) {
          $res.RedirectLocation = $pathOnly + '/'
          $status = 301; Send-Text $res 301 'Moved' $head
        } elseif ([System.IO.File]::Exists($index)) {
          $status = Send-File $req $res $index $head
        } else {
          $status = 404; Send-Text $res 404 'Not found' $head
        }
      } elseif ([System.IO.File]::Exists($full)) {
        $status = Send-File $req $res $full $head
      } else {
        $status = 404; Send-Text $res 404 'Not found' $head
      }
    }
  } catch {
    try { $status = 500; Send-Text $res 500 'Server error' $head } catch { }
  } finally {
    try { $res.Close() } catch { try { $res.Abort() } catch { } }
  }
  if ($status -ge 400) { Write-Host ('  ' + $method + ' ' + (Get-SafeText $raw) + ' -> ' + $status) }
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($Url)
$listener.IgnoreWriteExceptions = $true
try {
  $listener.Start()
} catch {
  Write-Host ''
  Write-Host "  Could not start the server on port $Port."
  Write-Host "  If DUB BOOTH is already running in another window, just open $Url"
  Write-Host "  Otherwise close the program that uses port $Port and try again."
  Write-Host ('  (' + $_.Exception.Message + ')')
  exit 1
}

Write-Host ''
Write-Host "  DUB BOOTH is being served at $Url"
Write-Host '  Only files in this folder are shared, and only with this computer.'
Write-Host '  Keep this window open while you play. Press Ctrl+C to stop.'
Write-Host ''
if ($Open) { Start-Process $Url }

try {
  while ($listener.IsListening) {
    $ar = $listener.BeginGetContext($null, $null)
    while (-not $ar.AsyncWaitHandle.WaitOne(250)) { }   # short waits keep Ctrl+C responsive
    if (-not $listener.IsListening) { break }
    try { $ctx = $listener.EndGetContext($ar) } catch { continue }
    Invoke-Request $ctx
  }
} finally {
  try { $listener.Stop() } catch { }
  try { $listener.Close() } catch { }
  Write-Host '  DUB BOOTH server stopped.'
}
