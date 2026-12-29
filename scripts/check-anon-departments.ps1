$ErrorActionPreference = 'Stop'
$envMap = @{}
Get-Content 'c:\Users\cliff\OneDrive\Desktop\LORNA\attendance\.env' | ForEach-Object {
  if ($_ -match '^\s*([^=]+)=(.*)$') {
    $envMap[$matches[1].Trim()] = $matches[2].Trim()
  }
}
$url = $envMap['VITE_SUPABASE_URL'].TrimEnd('/')
$key = $envMap['VITE_SUPABASE_PUBLISHABLE_KEY']
$endpoint = "$url/rest/v1/departments?select=id,name,in_charge_name,in_charge_position&limit=10"
try {
  $response = Invoke-WebRequest -Uri $endpoint -Headers @{ apikey = $key; Authorization = "Bearer $key" } -UseBasicParsing
  Write-Output ("STATUS: " + $response.StatusCode)
  Write-Output ("BODY: " + $response.Content)
} catch {
  Write-Output ("ERROR_STATUS: " + $_.Exception.Response.StatusCode.value__)
  Write-Output ("ERROR: " + $_.Exception.Message)
  try {
    $stream = $_.Exception.Response.GetResponseStream()
    $reader = New-Object System.IO.StreamReader($stream)
    Write-Output ("BODY: " + $reader.ReadToEnd())
  } catch {}
}
