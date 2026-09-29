<#
  SQL Server (SQLEXPRESS) を再起動して、混合モード認証の設定を反映させる。

  build\setup-sql-login.ps1 で認証モードを変更した後、一度だけ実行が必要。
  管理者権限が要るため、権限が無い場合は UAC で昇格して自分自身を実行し直す。

  使い方: pwsh -File build\restart-sql-service.ps1
#>
[CmdletBinding()]
param(
    [string]$ServiceName = 'MSSQL$SQLEXPRESS'
)

$ErrorActionPreference = 'Stop'

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($identity)
$isAdmin = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)

if (-not $isAdmin) {
    Write-Host "管理者権限が必要です。UAC の確認ダイアログで「はい」を選択してください。" -ForegroundColor Yellow
    $arguments = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $PSCommandPath, '-ServiceName', $ServiceName)
    $process = Start-Process -FilePath (Get-Process -Id $PID).Path -ArgumentList $arguments -Verb RunAs -PassThru -Wait
    if ($process.ExitCode -ne 0) {
        throw "昇格した実行が失敗しました（終了コード $($process.ExitCode)）。"
    }
    Write-Host "再起動が完了しました。" -ForegroundColor Green
    return
}

Write-Host "サービス $ServiceName を再起動します…"
Restart-Service -Name $ServiceName -Force
Start-Sleep -Seconds 2

$service = Get-Service -Name $ServiceName
Write-Host ("状態: {0}" -f $service.Status)

$integratedOnly = & sqlcmd -S ".\SQLEXPRESS" -E -C -h -1 -W -Q "SET NOCOUNT ON; SELECT CONVERT(int, SERVERPROPERTY('IsIntegratedSecurityOnly'));" 2>&1
Write-Host ("IsIntegratedSecurityOnly = {0}  (0 なら混合モードが有効)" -f ($integratedOnly -join '').Trim())
