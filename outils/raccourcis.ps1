# Fait ouvrir la version de ce dossier aux raccourcis Nexus du Bureau et du menu Demarrer.
# A lancer depuis un terminal Windows normal.
$root = Split-Path $PSScriptRoot
$exe = Join-Path $root 'Nexus Films.exe'
if (-not (Test-Path $exe)) { "Introuvable : $exe"; exit 1 }
$shell = New-Object -ComObject WScript.Shell
foreach ($folder in [Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs')) {
  $l = $shell.CreateShortcut((Join-Path $folder 'Nexus.lnk'))
  $l.TargetPath = $exe; $l.WorkingDirectory = $root; $l.IconLocation = "$exe,0"; $l.Description = 'Nexus Films'
  $l.Save()
  "OK $folder"
}
