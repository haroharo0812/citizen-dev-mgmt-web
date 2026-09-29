<#
  Web版が SQL Server へ接続するための準備スクリプト。

  やること
    1. SQL Server の認証モードを「混合モード」に変更する（xp_instance_regwrite）
       ※ 管理者権限は不要。SQL Server のサービスアカウント権限でレジストリを書き換える。
    2. Web版専用のSQLログイン citizendev_web を作成する
       ※ パスワードはこのスクリプトが生成し、server\.env にのみ書き出す（画面には表示しない）
    3. CitizenDevMgmtDb のユーザーを作り、db_datareader / db_datawriter だけを付与する

  実行後、設定を反映するために SQL Server サービスの再起動が必要（管理者権限が必要）:
      Restart-Service 'MSSQL$SQLEXPRESS' -Force

  使い方: pwsh -File build\setup-sql-login.ps1 [-Server .\SQLEXPRESS] [-DatabaseName CitizenDevMgmtDb]
#>
[CmdletBinding()]
param(
    [string]$Server = ".\SQLEXPRESS",
    [string]$DatabaseName = "CitizenDevMgmtDb",
    [string]$LoginName = "citizendev_web",
    [switch]$KeepExistingPassword
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $root 'server\.env'

if (-not (Get-Command sqlcmd -ErrorAction SilentlyContinue)) {
    throw "sqlcmd が見つかりません。SQL Server コマンドライン ユーティリティをインストールしてください。"
}

# ---------------------------------------------------------------- パスワードの決定
$password = $null
if ($KeepExistingPassword -and (Test-Path $envPath)) {
    $line = Select-String -Path $envPath -Pattern '^DB_PASSWORD=(.*)$' | Select-Object -First 1
    if ($line) { $password = $line.Matches[0].Groups[1].Value }
}

if (-not $password) {
    # 記号は接続文字列・SQLリテラルで扱いやすいものだけを使う
    $chars = ('abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789' + '#$%_-+=').ToCharArray()
    $bytes = New-Object byte[] 28
    [System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
    $password = -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
    # SQL Server のパスワードポリシーを確実に満たすための固定部分
    $password = "Cd7" + $password + "!aZ"
}

# ---------------------------------------------------------------- SQL の実行
$escapedPassword = $password.Replace("'", "''")
$sql = @"
SET NOCOUNT ON;

/* 1. 認証モードを混合モードへ（反映にはサービス再起動が必要） */
EXEC xp_instance_regwrite N'HKEY_LOCAL_MACHINE', N'Software\Microsoft\MSSQLServer\MSSQLServer', N'LoginMode', REG_DWORD, 2;

/* 2. Web版専用ログイン */
IF EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'$LoginName')
    ALTER LOGIN [$LoginName] WITH PASSWORD = N'$escapedPassword', CHECK_POLICY = ON;
ELSE
    CREATE LOGIN [$LoginName] WITH PASSWORD = N'$escapedPassword', CHECK_POLICY = ON, DEFAULT_DATABASE = [$DatabaseName];

ALTER LOGIN [$LoginName] ENABLE;

/* 3. データベースユーザーと最小権限（参照・更新のみ。DDLやサーバ権限は付与しない） */
USE [$DatabaseName];
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'$LoginName')
    CREATE USER [$LoginName] FOR LOGIN [$LoginName];
ALTER ROLE db_datareader ADD MEMBER [$LoginName];
ALTER ROLE db_datawriter ADD MEMBER [$LoginName];

SELECT CONVERT(int, SERVERPROPERTY('IsIntegratedSecurityOnly')) AS integrated_only_before_restart;
"@

$tempSql = Join-Path ([System.IO.Path]::GetTempPath()) ("citizendev_login_{0}.sql" -f ([guid]::NewGuid().ToString('N')))
[System.IO.File]::WriteAllText($tempSql, $sql, (New-Object System.Text.UTF8Encoding($true)))

try {
    sqlcmd -S $Server -E -C -b -i $tempSql | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "SQL の実行に失敗しました（終了コード $LASTEXITCODE）。" }
}
finally {
    Remove-Item $tempSql -Force -ErrorAction SilentlyContinue
}

# ---------------------------------------------------------------- .env の書き出し
$existing = @{}
if (Test-Path $envPath) {
    foreach ($line in Get-Content $envPath) {
        if ($line -match '^\s*([A-Z0-9_]+)\s*=\s*(.*)$') { $existing[$Matches[1]] = $Matches[2] }
    }
}

$existing['DB_SERVER'] = 'localhost'
$existing['DB_INSTANCE'] = ($Server -replace '^.*\\', '')
$existing['DB_NAME'] = $DatabaseName
$existing['DB_USER'] = $LoginName
$existing['DB_PASSWORD'] = $password
if (-not $existing.ContainsKey('PORT')) { $existing['PORT'] = '5180' }
if (-not $existing.ContainsKey('SESSION_SECRET')) {
    $secretBytes = New-Object byte[] 32
    [System.Security.Cryptography.RandomNumberGenerator]::Fill($secretBytes)
    $existing['SESSION_SECRET'] = [Convert]::ToBase64String($secretBytes)
}

$content = @(
    '# 市民開発アプリ管理システム Web版 の接続設定（このファイルは共有しないこと）',
    ('DB_SERVER=' + $existing['DB_SERVER']),
    ('DB_INSTANCE=' + $existing['DB_INSTANCE']),
    ('DB_NAME=' + $existing['DB_NAME']),
    ('DB_USER=' + $existing['DB_USER']),
    ('DB_PASSWORD=' + $existing['DB_PASSWORD']),
    ('PORT=' + $existing['PORT']),
    ('SESSION_SECRET=' + $existing['SESSION_SECRET'])
) -join "`r`n"

[System.IO.File]::WriteAllText($envPath, $content + "`r`n", (New-Object System.Text.UTF8Encoding($false)))

Write-Host ""
Write-Host "SQLログイン $LoginName を作成し、認証モードを混合モードに設定しました。" -ForegroundColor Green
Write-Host "接続情報は server\.env に書き出しました（パスワードは画面に表示していません）。"
Write-Host ""
Write-Host "次の手順: 管理者として PowerShell を開き、次を実行してください（設定の反映に必要です）" -ForegroundColor Yellow
Write-Host "    Restart-Service 'MSSQL`$SQLEXPRESS' -Force"
