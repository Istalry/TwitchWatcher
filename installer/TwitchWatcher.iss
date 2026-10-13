; TwitchWatcher Windows installer (Inno Setup 6).
;
;   iscc /DAppVersion=2.2.0 installer\TwitchWatcher.iss
;
; Expects server\dist\TwitchWatcher.exe and server\dist\TwitchWatcher.ico (build_exe.bat / release.yml).
; Per-user install, no admin rights: %LOCALAPPDATA%\Programs\TwitchWatcher.
; User data lives in %APPDATA%\TwitchWatcher and is never touched by an install or an update;
; the uninstaller only removes it when the user explicitly says so.

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
; VersionInfoVersion only accepts digits: "2.2.0-beta.1" -> "2.2.0".
#define DashPos Pos("-", AppVersion)
#if DashPos > 0
  #define NumericVersion Copy(AppVersion, 1, DashPos - 1)
#else
  #define NumericVersion AppVersion
#endif
#define AppName "TwitchWatcher"
#define AppExe "TwitchWatcher.exe"
#define AppUrl "https://github.com/Istalry/TwitchWatcher"

[Setup]
; Never change AppId: it is what lets a newer setup update an existing install in place.
AppId={{A3F71BDC-7A25-438A-A577-9126A39A886A}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=Jean-Bernard Géron
AppPublisherURL={#AppUrl}
AppSupportURL={#AppUrl}/issues
AppUpdatesURL={#AppUrl}/releases
VersionInfoVersion={#NumericVersion}
SourceDir=..
OutputDir=server\dist
OutputBaseFilename=TwitchWatcher-v{#AppVersion}-setup
SetupIconFile=server\dist\TwitchWatcher.ico
UninstallDisplayIcon={app}\{#AppExe}
UninstallDisplayName={#AppName}
PrivilegesRequired=lowest
DefaultDirName={autopf}\{#AppName}
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
WizardStyle=modern
Compression=lzma2/max
SolidCompression=yes
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "french"; MessagesFile: "compiler:Languages\French.isl"

[CustomMessages]
english.DeleteData=Also delete your TwitchWatcher settings, API keys, rules and chat history?%n%n%1%n%nChoose No to keep them for a later reinstall.
french.DeleteData=Supprimer aussi vos réglages TwitchWatcher, clés API, règles et historique du chat ?%n%n%1%n%nChoisissez Non pour les conserver en vue d'une réinstallation.

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "server\dist\{#AppExe}"; DestDir: "{app}"; Flags: ignoreversion
Source: "README.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "LICENSE"; DestDir: "{app}"; DestName: "LICENSE.txt"; Flags: ignoreversion
Source: "CHANGELOG.md"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppExe}"; WorkingDir: "{app}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#AppExe}"; WorkingDir: "{app}"; Description: "{cm:LaunchProgram,{#AppName}}"; Flags: nowait postinstall skipifsilent

[Code]
const
  AppBaseUrl = 'http://127.0.0.1:3000';

{ True when something on :3000 answers like TwitchWatcher (so we never shut down another app). }
function IsTwitchWatcherRunning(): Boolean;
var
  Http: Variant;
  Status: Integer;
  Body: String;
begin
  Result := False;
  try
    Http := CreateOleObject('WinHttp.WinHttpRequest.5.1');
    Http.SetTimeouts(1000, 1000, 1000, 2000);
    Http.Open('GET', AppBaseUrl + '/api/system/info', False);
    Http.Send('');
    Status := Http.Status;
    Body := Http.ResponseText;
    Result := (Status = 200) and (Pos('"dataDir"', Body) > 0);
  except
    Result := False;
  end;
end;

{ Asks a running TwitchWatcher to save its data and exit, so the exe can be replaced or removed. }
procedure StopTwitchWatcher();
var
  Http: Variant;
  I: Integer;
begin
  if not IsTwitchWatcherRunning() then
    Exit;
  Log('TwitchWatcher is running; requesting /api/shutdown');
  try
    Http := CreateOleObject('WinHttp.WinHttpRequest.5.1');
    Http.SetTimeouts(1000, 1000, 1000, 5000);
    Http.Open('POST', AppBaseUrl + '/api/shutdown', False);
    Http.Send('');
  except
    Log('Shutdown request failed: ' + GetExceptionMessage);
  end;
  for I := 1 to 20 do
  begin
    Sleep(500);
    if not IsTwitchWatcherRunning() then
      Break;
  end;
  { The port closes when the process exits; leave Windows a moment to release the file. }
  Sleep(1000);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  StopTwitchWatcher();
  Result := '';
end;

function InitializeUninstall(): Boolean;
begin
  StopTwitchWatcher();
  Result := True;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  DataDir: String;
begin
  if CurUninstallStep <> usPostUninstall then
    Exit;
  DataDir := ExpandConstant('{userappdata}\TwitchWatcher');
  { Silent uninstalls always keep the data; otherwise ask, defaulting to No. }
  if DirExists(DataDir) and not UninstallSilent() then
    if MsgBox(FmtMessage(CustomMessage('DeleteData'), [DataDir]), mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
      DelTree(DataDir, True, True, True);
end;
