; Per-user installer: no administrator rights. /S: silent, /RELAUNCH: open the app afterwards (used by updates).
Unicode true
!include MUI2.nsh
!include FileFunc.nsh
!include x64.nsh
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\SkyAbove"
Name "Sky Above"
OutFile "build\setup.exe"
InstallDir "$LOCALAPPDATA\Programs\Sky Above"
RequestExecutionLevel user
SetCompressor /SOLID /FINAL lzma
SetCompressorDictSize 64
VIProductVersion "${VERSION}.0"
VIAddVersionKey ProductName "Sky Above"
VIAddVersionKey FileDescription "Sky Above Setup"
VIAddVersionKey FileVersion "${VERSION}"
VIAddVersionKey ProductVersion "${VERSION}"
VIAddVersionKey LegalCopyright "GPL-3.0"
!define MUI_ICON "build\icon.ico"
!define MUI_UNICON "build\icon.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\Sky Above.exe"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Hebrew"
LangString RUNS ${LANG_ENGLISH} "Sky Above is open. Close it (also next to the clock) and try again."
LangString RUNS ${LANG_HEBREW} "האפליקציה פתוחה. סגור אותה (גם ליד השעון) ונסה שוב."
LangString OLD ${LANG_ENGLISH} "Sky Above needs 64-bit Windows 10 or later."
LangString OLD ${LANG_HEBREW} "צריך Windows 10 ומעלה, 64 סיביות."

; The program file cannot be deleted while it runs: wait up to 20 seconds, then ask.
!macro FREE UN
Function ${UN}Free
  again:
  StrCpy $0 0
  loop:
    IfFileExists "$INSTDIR\Sky Above.exe" 0 done
    ClearErrors
    Delete "$INSTDIR\Sky Above.exe"
    IfErrors 0 done
    Sleep 500
    IntOp $0 $0 + 1
    IntCmp $0 40 0 loop 0
  MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(RUNS)" /SD IDCANCEL IDRETRY again
  Abort
  done:
FunctionEnd
!macroend
!insertmacro FREE ""
!insertmacro FREE "un."

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "$(OLD)" /SD IDOK
    Abort
  ${EndIf}
FunctionEnd

Section
  Call Free
  RMDir /r "$INSTDIR\resources"
  SetOutPath "$INSTDIR"
  File /r "build\app\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\Sky Above.lnk" "$INSTDIR\Sky Above.exe"
  IfSilent +2
  CreateShortcut "$DESKTOP\Sky Above.lnk" "$INSTDIR\Sky Above.exe"
  WriteRegStr HKCU "${KEY}" "DisplayName" "Sky Above"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\Sky Above.exe"
  WriteRegStr HKCU "${KEY}" "Publisher" "Sky Above"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${KEY}" "EstimatedSize" ${SIZE}
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
  ${GetParameters} $1
  ClearErrors
  ${GetOptions} $1 "/RELAUNCH" $2
  IfErrors +2
  Exec '"$INSTDIR\Sky Above.exe"'
SectionEnd

Section "Uninstall"
  Call un.Free
  RMDir /r "$INSTDIR\resources"
  RMDir /r "$INSTDIR\locales"
  Delete "$INSTDIR\*.dll"
  Delete "$INSTDIR\*.pak"
  Delete "$INSTDIR\*.bin"
  Delete "$INSTDIR\*.dat"
  Delete "$INSTDIR\*.json"
  Delete "$INSTDIR\*.txt"
  Delete "$INSTDIR\*.html"
  Delete "$INSTDIR\version"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\Sky Above.lnk"
  Delete "$DESKTOP\Sky Above.lnk"
  DeleteRegKey HKCU "${KEY}"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "app.sky.observatory"
SectionEnd
