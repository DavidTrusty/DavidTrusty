# Applies patch_1218b.json to a stripped live index.html (12-18a, sha 0cfa409c...) -> new index.html
param([string]$In,[string]$Out,[string]$Patch)
$u=New-Object System.Text.UTF8Encoding($false)
$s=[IO.File]::ReadAllText($In,$u)
$sha=[BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($u.GetBytes($s))).Replace('-','').ToLower()
if(-not $sha.StartsWith('0cfa409c')){throw "base is not live 12-18a: $sha"}
$P=[IO.File]::ReadAllText($Patch,$u)|ConvertFrom-Json
foreach($p in $P){$n=0;$i=0;while(($i=$s.IndexOf($p.a,$i,[StringComparison]::Ordinal)) -ge 0){$n++;$i+=$p.a.Length}
 if($n -ne [int]$p.n){throw "anchor count $n expected $($p.n)"}; $s=$s.Replace($p.a,$p.b)}
[IO.File]::WriteAllText($Out,$s,$u)
$b=$u.GetBytes($s);$h=[BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($b)).Replace('-','').ToLower()
"bytes=$($b.Length) sha=$h"
