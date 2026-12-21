; Aetheris installer (per-user, no admin rights needed)
Unicode true
SetCompressor /SOLID lzma
!include "MUI2.nsh"
!include "LogicLib.nsh"

!define APPNAME "Aetheris"
!define VERSION "0.6.0"
!define PUBLISHER "Aetheris"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Aetheris"

Name "${APPNAME}"
OutFile "Aetheris-Setup-${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\Aetheris"
InstallDirRegKey HKCU "Software\Aetheris" "InstallDir"
RequestExecutionLevel user
BrandingText "Aetheris ${VERSION}"

VIProductVersion "0.2.0.0"
VIAddVersionKey "ProductName" "Aetheris"
VIAddVersionKey "FileDescription" "Aetheris Minecraft launcher installer"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft."

!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\Aetheris.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Start Aetheris"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Section "Install"
  ; close a running copy so files can be replaced
  nsExec::Exec 'taskkill /IM Aetheris.exe /F'
  SetOutPath "$INSTDIR"
  File "Aetheris.exe"
  File "WebView2Loader.dll"
  File "icon.ico"
  WriteUninstaller "$INSTDIR\Uninstall Aetheris.exe"

  CreateDirectory "$SMPROGRAMS\Aetheris"
  CreateShortcut "$SMPROGRAMS\Aetheris\Aetheris.lnk" "$INSTDIR\Aetheris.exe" "" "$INSTDIR\icon.ico"
  CreateShortcut "$SMPROGRAMS\Aetheris\Uninstall Aetheris.lnk" "$INSTDIR\Uninstall Aetheris.exe"
  CreateShortcut "$DESKTOP\Aetheris.lnk" "$INSTDIR\Aetheris.exe" "" "$INSTDIR\icon.ico"

  WriteRegStr HKCU "Software\Aetheris" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayName" "Aetheris"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTKEY}" "Publisher" "${PUBLISHER}"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${UNINSTKEY}" "UninstallString" '"$INSTDIR\Uninstall Aetheris.exe"'
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoRepair" 1

  ; Aetheris needs the Microsoft Edge WebView2 runtime (built into Windows 11 and up-to-date Windows 10).
  ReadRegStr $0 HKLM "SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" "pv"
  ReadRegStr $1 HKCU "Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" "pv"
  ${If} $0 == ""
  ${AndIf} $1 == ""
    MessageBox MB_YESNO|MB_ICONINFORMATION "Aetheris needs the Microsoft Edge WebView2 Runtime, which isn't installed on this PC.$\r$\n$\r$\nOpen Microsoft's download page now?" IDNO +2
      ExecShell "open" "https://developer.microsoft.com/microsoft-edge/webview2/#download"
  ${EndIf}
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /IM Aetheris.exe /F'
  Delete "$INSTDIR\Aetheris.exe"
  Delete "$INSTDIR\WebView2Loader.dll"
  Delete "$INSTDIR\icon.ico"
  Delete "$INSTDIR\Uninstall Aetheris.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\Aetheris\Aetheris.lnk"
  Delete "$SMPROGRAMS\Aetheris\Uninstall Aetheris.lnk"
  RMDir "$SMPROGRAMS\Aetheris"
  Delete "$DESKTOP\Aetheris.lnk"
  DeleteRegKey HKCU "${UNINSTKEY}"
  DeleteRegKey HKCU "Software\Aetheris"
  ; Your instances, worlds and servers in %APPDATA%\gg.aetheris.launcher are kept.
SectionEnd
