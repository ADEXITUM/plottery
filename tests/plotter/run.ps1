param(
    [switch]$Check,
    [ValidatePattern('^COM[1-9][0-9]*$')][string]$Port = 'COM3'
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Set-Location -LiteralPath $PSScriptRoot
$agent = Join-Path $PSScriptRoot 'bin/plottery-trials.exe'
$go = Join-Path $env:LOCALAPPDATA 'Plottery/toolchain/go1.27.4/go/bin/go.exe'
if (!(Test-Path -LiteralPath $go)) {
    $command = Get-Command go.exe -ErrorAction SilentlyContinue
    if ($command) { $go = $command.Source }
}
if (Test-Path -LiteralPath $go) {
    [IO.Directory]::CreateDirectory((Split-Path -Parent $agent)) | Out-Null
    & $go -C (Join-Path $PSScriptRoot '../../apps/go') build -o $agent .
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
} elseif (!(Test-Path -LiteralPath $agent)) {
    throw 'Установите Go 1.26 или новее для первой сборки агента.'
}
$cases = [ordered]@{
    contact = 'Проба пера — два слова и короткий ломаный штрих'
    text = 'Метеостанция — абзац с переносами'
    rosette = 'Розетка — двенадцать лепестков одним штрихом'
    lighthouse = 'Маяк — заголовок, рисунок и рассказ'
    rows = 'Три строки — верх, середина, низ и боковые метки'
    gap = 'Просвет — семь остановок поднятой ручкой'
    hatch = 'Штриховка — сначала область письма обеих страниц, затем обе страницы с полями'
}
function Invoke-Trial([string]$CaseName, [string]$Face, [switch]$Offline) {
    $options = @('sheet','-feeds','5000,5000,1200')
    if ($CaseName -eq 'gap') { $options += '-gap' } else { $options += '-scenario' }
    if (!$Offline) { $options += @('-port',$Port) }
    $sides = if ($CaseName -eq 'hatch') { 'lower','upper' } else { $Face }
    $paths = @(foreach ($side in $sides) { Join-Path $PSScriptRoot "jobs/$CaseName-$side.plottery.json" })
    & $agent @options @paths
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
}
if ($Check) {
    foreach ($name in $cases.Keys) {
        if ($name -eq 'hatch') { Invoke-Trial $name -Offline; continue }
        foreach ($side in 'lower','upper') { Invoke-Trial $name $side -Offline }
    }
    Write-Host 'Все 14 файлов проверены без подключения к плоттеру.'
    exit 0
}
$names = @($cases.Keys)
while ($true) {
    Write-Host "`nПробы на тетради, $Port."
    for ($i=0; $i -lt $names.Count; $i++) { Write-Host "$($i+1) — $($cases[$names[$i]])" }
    $pick = Read-Host 'Номер пробы (Enter или 0 — выход)'
    if (!$pick -or $pick -eq '0') { exit 0 }
    if ($pick -notmatch '^[1-7]$') { continue }
    $name = $names[[int]$pick-1]
    if ($name -eq 'hatch') {
        Write-Host 'Один чистый разворот. Положите тетрадь как для чтения, верх страниц к верху стола.'
        Write-Host 'Верхний левый угол ЛЕВОЙ страницы — на пересечение 3 см по X и 4 см по Y. Края вдоль шкал.'
        Write-Host 'K покажет начало у красной линии. P запускает штриховку, V — прогон в воздухе. Программа подскажет, когда сдвинуть разворот.'
        Invoke-Trial $name
        continue
    }
    Write-Host 'Верх страниц влево, нижний срез X210, сгиб Y143.'
    $side = Read-Host '1 — левая страница (снизу на столе), 2 — правая (сверху), Enter — назад'
    if ($side -notin '1','2') { continue }
    $face = if ($side -eq '1') { 'lower' } else { 'upper' }
    $page = if ($face -eq 'lower') { 'левая страница' } else { 'правая страница' }
    Write-Host "`n$($cases[$name]) · $page"
    Invoke-Trial $name $face
}
