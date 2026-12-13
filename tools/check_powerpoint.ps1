# Compare a trusted local ppt-gen build with its matching browser preview.
# PowerPoint opens an untitled read-only copy without a window. Never quit
# an existing PowerPoint instance or save a presentation during review.
param(
    [Parameter(Mandatory)][string]$Pptx,
    [Parameter(Mandatory)][string]$Preview,
    [Parameter(Mandatory)][string]$OutputDir
)
$ErrorActionPreference = 'Stop'
$file = (Get-Item -LiteralPath $Pptx).FullName
if ([IO.Path]::GetExtension($file) -ne '.pptx') { throw 'Expected .pptx' }
$dir = [IO.Directory]::CreateDirectory($ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDir)).FullName
$layout = Join-Path $dir 'web.json'
$web = Join-Path $dir 'web'
$office = [IO.Directory]::CreateDirectory((Join-Path $dir 'powerpoint')).FullName
node (Join-Path $PSScriptRoot 'check_preview.mjs') $Preview --screenshots $web --layout $layout
if ($LASTEXITCODE -ne 0) { throw 'Browser preview check failed' }
$source = Get-Content -Raw -Encoding UTF8 -LiteralPath $layout | ConvertFrom-Json
$warnings = @($source.warnings)
$errorsFound = @()
$existing = Get-Process -Name POWERPNT -ErrorAction SilentlyContinue
$app = New-Object -ComObject PowerPoint.Application
$deck = $null
try {
    $deck = $app.Presentations.Open($file, -1, -1, 0)
    $count = $deck.Slides.Count
    if ($count -ne $source.pages.Count) { throw "Page count differs: PowerPoint $count, preview $($source.pages.Count)" }
    for ($i = 1; $i -le $count; $i++) {
        $slide = $deck.Slides.Item($i)
        $slide.Export((Join-Path $office ('slide-{0:D2}.png' -f $i)), 'PNG', 1280, 720)
        # PowerPoint permits repeated display names. Match them in draw order
        # and preserve the case of distinct source IDs.
        $objects = [Collections.Hashtable]::new([StringComparer]::Ordinal)
        foreach ($shape in $slide.Shapes) {
            if ($shape.HasTextFrame -ne -1) { continue }
            if (!$objects.ContainsKey($shape.Name)) { $objects[$shape.Name] = [Collections.Queue]::new() }
            $objects[$shape.Name].Enqueue($shape)
        }
        foreach ($item in $source.pages[$i - 1]) {
            $matchesByName = $objects[[string]$item.name]
            $label = "Page $i [$($item.name)]"
            if (!$matchesByName.Count) { $errorsFound += "$label missing text box"; continue }
            $shape = $matchesByName.Dequeue()
            $range = $shape.TextFrame.TextRange
            $content = $range.Text -replace '\r\n?|\x0b', "`n"
            if ($content -cne ($item.text -replace '\r\n?', "`n")) { $errorsFound += "$label text differs" }
            $lines = $range.Lines().Count
            if ($lines -ne $item.lines) { $warnings += "$label line count differs (web $($item.lines), PowerPoint $lines)" }
            # A rotated bounding rectangle cannot be compared with local dimensions.
            if ($shape.Rotation -eq 0 -and ($range.BoundWidth -gt ($shape.Width + 1.5) -or $range.BoundHeight -gt ($shape.Height + 1.5))) {
                $warnings += "$label text may overflow its PowerPoint frame"
            }
        }
    }
    $result = [ordered]@{ slides = $count; errors = $errorsFound; warnings = $warnings }
    $result | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $dir 'comparison.json') -Encoding UTF8
    $result | ConvertTo-Json -Depth 6
    if ($errorsFound.Count) { throw 'PowerPoint text check failed' }
} finally {
    if ($deck) { $deck.Close() }
    if (!$existing -and $app.Presentations.Count -eq 0) { $app.Quit() }
    [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app)
}
