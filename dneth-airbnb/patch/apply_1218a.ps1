# Applies patch_1218a.json to a stripped live index.html (12-17b, sha fc21e0dd...) -> new index.html
param([string]$In,[string]$Out,[string]$Patch)
$u=New-Object System.Text.UTF8Encoding($false)
$s=[IO.File]::ReadAllText($In,$u)
$sha=[BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($u.GetBytes($s))).Replace('-','').ToLower()
if(-not $sha.StartsWith('fc21e0dd')){throw "base is not live 12-17b: $sha"}
$P=[IO.File]::ReadAllText($Patch,$u)|ConvertFrom-Json
foreach($p in $P){$n=0;$i=0;while(($i=$s.IndexOf($p.a,$i,[StringComparison]::Ordinal)) -ge 0){$n++;$i+=$p.a.Length}
 if($n -ne 1){throw "anchor count $n"}; $s=$s.Replace($p.a,$p.b)}
$s=$s.Replace("`r`n","`n")
[IO.File]::WriteAllText($Out,$s,$u)
$b=$u.GetBytes($s);$h=[BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($b)).Replace('-','').ToLower()
"bytes=$($b.Length) sha=$h  (expected 1087263 / 0cfa409c...)"
