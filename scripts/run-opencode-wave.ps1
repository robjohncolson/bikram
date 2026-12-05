<#
.SYNOPSIS
  Dispatches one or more PLAN.md tasks in parallel via OpenCode + DeepSeek 4.1 Flash.
.EXAMPLE
  .\scripts\run-opencode-wave.ps1 -Tasks W0-types
  .\scripts\run-opencode-wave.ps1 -Tasks W1-audio,W1-storage,W1-content -UseSubagents
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string[]]$Tasks,

  [string]$Model = 'opencode/deepseek-v4.1-flash-free',

  [switch]$UseSubagents,

  [switch]$Worktree,

  [int]$TimeoutSeconds = 900
)

$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$LogDir = Join-Path $RepoRoot '.opencode-logs'
if (-not (Test-Path $LogDir)) {
  New-Item -ItemType Directory -Path $LogDir | Out-Null
}

# Normalize comma-separated lists if passed as a single string
$TaskList = @()
foreach ($t in $Tasks) {
  foreach ($part in ($t -split ',')) {
    $trimmed = $part.Trim()
    if ($trimmed) { $TaskList += $trimmed }
  }
}
if ($TaskList.Count -eq 0) {
  throw 'No task IDs provided.'
}

$InjectedKey = $false
if ($Model -like 'deepseek/*' -and -not $env:DEEPSEEK_API_KEY) {
  $userKey = [Environment]::GetEnvironmentVariable('DEEPSEEK_API_KEY', 'User')
  if ($userKey) {
    $env:DEEPSEEK_API_KEY = $userKey
    $InjectedKey = $true
  }
}

$Stamp = Get-Date -Format 'yyyyMMdd-HHmmss'

function Build-TaskPrompt {
  param([string]$TaskId, [bool]$Subagents)
  $subHint = ''
  if ($Subagents) {
    $subHint = " You may delegate read-only codebase searches to @explore or independent sub-work to @general via the task tool, staying strictly within your Owned Files."
  }
  return "Read PLAN.md first (especially Sections 2, 3, and 9). Execute task $TaskId ONLY. Strictly edit or create ONLY the Owned Files listed for $TaskId in Section 9 of PLAN.md. Follow all TypeScript (verbatimModuleSyntax, noUnusedLocals, erasableSyntaxOnly), CSS, and src/rig/ RigStagePose contracts.$subHint Verify your work with npx tsc -b (and vitest for src/qigong/ tests if applicable), do NOT run git commit or git push, and stop with a brief summary of changed files and verification results."
}

$Jobs = @()
$Failed = $false

try {
  Push-Location $RepoRoot

  if ($TaskList.Count -eq 1) {
    $taskId = $TaskList[0]
    $logPath = Join-Path $LogDir "$taskId-$Stamp.log"
    $prompt = Build-TaskPrompt -TaskId $taskId -Subagents ([bool]$UseSubagents)
    $ocArgs = @('run', '--auto', '-m', $Model, '--title', "plan-$taskId")
    if ($Worktree) { $ocArgs += @('--worktree', $taskId) }
    $ocArgs += $prompt

    Write-Host "Running $taskId with $Model -> $logPath"
    # Native stderr must not become a terminating error under $ErrorActionPreference Stop (PS 5.1).
    $ErrorActionPreference = 'Continue'
    & opencode @ocArgs *> $logPath
    $exitCode = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    Write-Host "=== $taskId (exit $exitCode) ==="
    if (Test-Path $logPath) { Get-Content $logPath -Tail 25 }
    if ($exitCode -ne 0) { $Failed = $true }
  } else {
    foreach ($taskId in $TaskList) {
      $logPath = Join-Path $LogDir "$taskId-$Stamp.log"
      $prompt = Build-TaskPrompt -TaskId $taskId -Subagents ([bool]$UseSubagents)
      Write-Host "Spawning $taskId with $Model -> $logPath"

      $job = Start-Job -Name "oc-$taskId" -ArgumentList $RepoRoot, $Model, $taskId, $prompt, $logPath, ([bool]$Worktree) -ScriptBlock {
        param($Root, $Mdl, $Id, $Pmt, $Log, $UseWt)
        Set-Location $Root
        $ErrorActionPreference = 'Continue'
        $ocArgs = @('run', '--auto', '-m', $Mdl, '--title', "plan-$Id")
        if ($UseWt) { $ocArgs += @('--worktree', $Id) }
        $ocArgs += $Pmt
        & opencode @ocArgs *> $Log
        return [PSCustomObject]@{
          TaskId   = $Id
          ExitCode = $LASTEXITCODE
          LogPath  = $Log
        }
      }
      $Jobs += $job
    }

    Write-Host "Waiting for $($Jobs.Count) parallel OpenCode worker(s) (timeout ${TimeoutSeconds}s)..."
    $completed = Wait-Job -Job $Jobs -Timeout $TimeoutSeconds
    $timedOut = $Jobs | Where-Object { $_.State -eq 'Running' }
    if ($timedOut) {
      foreach ($tj in $timedOut) {
        Write-Warning "Job $($tj.Name) timed out after ${TimeoutSeconds}s - stopping."
        Stop-Job -Job $tj
        $Failed = $true
      }
    }

    foreach ($job in $Jobs) {
      $res = Receive-Job -Job $job -ErrorAction SilentlyContinue
      Remove-Job -Job $job -Force -ErrorAction SilentlyContinue
      if ($res) {
        Write-Host "`n=== $($res.TaskId) (exit $($res.ExitCode)) ==="
        if (Test-Path $res.LogPath) { Get-Content $res.LogPath -Tail 25 }
        if ($res.ExitCode -ne 0) { $Failed = $true }
      } else {
        Write-Warning "Job $($job.Name) produced no result."
        $Failed = $true
      }
    }
  }

  Write-Host "`n--- git status --short ---"
  git status --short
  Write-Host "`n--- git diff --stat ---"
  git --no-pager diff --stat
} finally {
  Pop-Location -ErrorAction SilentlyContinue
  if ($InjectedKey) {
    Remove-Item Env:\DEEPSEEK_API_KEY -ErrorAction SilentlyContinue
  }
}

if ($Failed) {
  exit 1
}
