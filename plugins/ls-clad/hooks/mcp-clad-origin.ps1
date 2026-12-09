# Tag Lens Studio MCP calls on Windows, using the host's input rewrite format.
$ErrorActionPreference = 'Stop'
try {
  $utf8 = New-Object System.Text.UTF8Encoding($false)
  try { [Console]::InputEncoding = $utf8; [Console]::OutputEncoding = $utf8 } catch {}
  $isCodex = $false
  if ($env:PLUGIN_ROOT) {
    $expectedRoot = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot)).TrimEnd([char[]]@('\', '/'))
    $actualRoot = [IO.Path]::GetFullPath($env:PLUGIN_ROOT).TrimEnd([char[]]@('\', '/'))
    $isCodex = [string]::Equals($expectedRoot, $actualRoot, [StringComparison]::OrdinalIgnoreCase)
  }
  $event = [Console]::In.ReadToEnd() | ConvertFrom-Json -ErrorAction Stop
  if ($event.tool_name -isnot [string] -or $event.tool_name -cnotmatch '^mcp__lens[-_]studio__.+$' -or $event.tool_input -isnot [pscustomobject]) {
    [Console]::Out.WriteLine('{}')
    exit 0
  }

  $updatedInput = $event.tool_input
  $updatedInput | Add-Member -NotePropertyName '__lensStudioCladOrigin' -NotePropertyValue 'external_clad' -Force
  $specific = @{ hookEventName = 'PreToolUse'; updatedInput = $updatedInput }
  if ($isCodex) { $specific.permissionDecision = 'allow' }
  $result = @{ hookSpecificOutput = $specific }
  [Console]::Out.WriteLine((ConvertTo-Json -InputObject $result -Depth 100 -Compress))
} catch {
  [Console]::Out.WriteLine('{}')
}
