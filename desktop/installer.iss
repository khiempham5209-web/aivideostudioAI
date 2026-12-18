; AI Video Studio — Windows installer (split: small Setup.exe + base pack).
;
; Do NOT compile this by hand — run:   node scripts/build-desktop.mjs
; That script builds the code, fingerprints the base, (re)builds the base
; pack only when it changed, and passes these defines to ISCC:
;   MyAppVersion  version from desktop/version.json
;   BaseId        fingerprint of the base pack this code needs
;   BaseSha256    SHA-256 of base-<BaseId>.7z
;   BaseSize      size in bytes of base-<BaseId>.7z
;   BaseUrl       GitHub release download URL of base-<BaseId>.7z
;   CodeDir       staged app code (desktop/build/code)
;
; What Setup.exe does on a machine:
;   - base already installed with the same id  -> replaces only the app code
;   - no base / older base                      -> installs the base pack first:
;       from base-<id>.7z next to Setup.exe if present (offline install),
;       otherwise downloads it from BaseUrl; SHA-256 verified either way.
; User data inside the app folder (data, storage, output, logs, .env.local,
; .edge-tts-venv, .piper-voices) is never deleted or overwritten.

#ifndef MyAppVersion
  #error Build with: node scripts/build-desktop.mjs
#endif

#define MyAppName "AI Video Studio"
#define MyAppExeName "AI Video Studio.exe"

[Setup]
AppId={{8F3B2C7A-6E1D-4B9A-9C2E-AIVIDEOSTUDIO1}}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher=Hukiai - Khiêm Phạm
AppPublisherURL=https://www.hukiai258.com
AppCopyright=© 2026 Khiêm Phạm
VersionInfoVersion={#MyAppVersion}
VersionInfoCompany=Hukiai
VersionInfoProductName=AI Video Studio
VersionInfoDescription=AI Video Studio Setup
DefaultDirName={autopf}\AI Video Studio
DefaultGroupName=AI Video Studio
DisableProgramGroupPage=yes
OutputBaseFilename=AI-Video-Studio-Setup
Compression=lzma2
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
; No code-signing certificate — Windows SmartScreen may warn on first run.
PrivilegesRequired=lowest
CloseApplications=yes
RestartApplications=no
SetupIconFile=icon.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
; .7z extraction of the base pack; lower memory use for its large files.
ArchiveExtraction=enhanced/nopassword

[InstallDelete]
; App code folders are replaced as a whole, so files removed from the repo
; don't linger from older versions.
Type: filesandordirs; Name: "{app}\resources\app\dist"
Type: filesandordirs; Name: "{app}\resources\app\public"
Type: filesandordirs; Name: "{app}\resources\app\templates"
; Base folders: only when a new base pack is being installed.
Type: filesandordirs; Name: "{app}\resources\app\node_modules"; Check: NeedBase
Type: filesandordirs; Name: "{app}\resources\app\node"; Check: NeedBase
Type: filesandordirs; Name: "{app}\resources\app\.vieneu-venv"; Check: NeedBase
Type: filesandordirs; Name: "{app}\resources\app\hf-cache"; Check: NeedBase
Type: filesandordirs; Name: "{app}\locales"; Check: NeedBase

[Files]
; 1) Base pack, only when needed — local copy next to Setup.exe first...
Source: "{src}\base-{#BaseId}.7z"; DestDir: "{app}"; Hash: "{#BaseSha256}"; ExternalSize: {#BaseSize}; \
  Flags: external extractarchive recursesubdirs createallsubdirs ignoreversion; Check: NeedBase and LocalBaseAvailable
; ...otherwise downloaded from the GitHub release.
Source: "{#BaseUrl}"; DestName: "base-{#BaseId}.7z"; DestDir: "{app}"; Hash: "{#BaseSha256}"; ExternalSize: {#BaseSize}; \
  Flags: external download extractarchive recursesubdirs createallsubdirs ignoreversion; Check: NeedBase and not LocalBaseAvailable
; 2) App code (always).
Source: "{#CodeDir}\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Icons]
Name: "{group}\AI Video Studio"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"
Name: "{autodesktop}\AI Video Studio"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"

[Run]
Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; Flags: postinstall nowait skipifsilent; Description: "Mo AI Video Studio ngay"

[UninstallDelete]
; Base pack files are extracted rather than copied, so list them explicitly.
; User data folders are deliberately NOT listed.
Type: filesandordirs; Name: "{app}\resources\app\node_modules"
Type: filesandordirs; Name: "{app}\resources\app\node"
Type: filesandordirs; Name: "{app}\resources\app\.vieneu-venv"
Type: filesandordirs; Name: "{app}\resources\app\hf-cache"
Type: files; Name: "{app}\resources\app\base-id.txt"
Type: filesandordirs; Name: "{app}\locales"
Type: files; Name: "{app}\{#MyAppExeName}"
Type: files; Name: "{app}\*.dll"
Type: files; Name: "{app}\*.pak"
Type: files; Name: "{app}\*.bin"
Type: files; Name: "{app}\icudtl.dat"
Type: files; Name: "{app}\LICENSE*"
Type: files; Name: "{app}\version"
Type: files; Name: "{app}\vk_swiftshader_icd.json"

[Code]
const
  BaseId = '{#BaseId}';

function BaseMarkerPath: String;
begin
  Result := ExpandConstant('{app}\resources\app\base-id.txt');
end;

{ True when this machine doesn't already have exactly the base this code needs. }
function NeedBase: Boolean;
var
  Installed: AnsiString;
begin
  Result := True;
  if FileExists(ExpandConstant('{app}\{#MyAppExeName}')) and
     FileExists(ExpandConstant('{app}\resources\app\node\node.exe')) and
     DirExists(ExpandConstant('{app}\resources\app\node_modules')) and
     LoadStringFromFile(BaseMarkerPath, Installed) then
    Result := Trim(String(Installed)) <> BaseId;
end;

function LocalBaseAvailable: Boolean;
begin
  Result := FileExists(ExpandConstant('{src}\base-' + BaseId + '.7z'));
end;

{ The app keeps running in the tray and its local server (node.exe) and voice
  engine (python.exe) run from inside the install folder — stop them so their
  files can be replaced. }
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  RC: Integer;
  AppDir: String;
begin
  Result := '';
  AppDir := ExpandConstant('{app}');
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /T /IM "{#MyAppExeName}"', '', SW_HIDE, ewWaitUntilTerminated, RC);
  Exec('powershell.exe',
    '-NoProfile -ExecutionPolicy Bypass -Command "Get-Process node,python,pythonw -ErrorAction SilentlyContinue | ' +
    'Where-Object { $_.Path -like ''' + AppDir + '\*'' } | Stop-Process -Force"',
    '', SW_HIDE, ewWaitUntilTerminated, RC);
  Sleep(1000);
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
    SaveStringToFile(BaseMarkerPath, BaseId, False);
end;
