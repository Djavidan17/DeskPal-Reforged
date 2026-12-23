Unicode true
!include MUI2.nsh
Name "DeskPal"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\DeskPal"
RequestExecutionLevel user
SetCompressor /SOLID lzma
!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\DeskPal.exe"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!define UN "Software\Microsoft\Windows\CurrentVersion\Uninstall\DeskPal"
Section
  nsExec::Exec 'taskkill /F /IM DeskPal.exe'
  Sleep 800
  SetOutPath "$INSTDIR"
  File /r "${APP}/*.*"
  WriteUninstaller "$INSTDIR\Uninstall DeskPal.exe"
  CreateShortcut "$SMPROGRAMS\DeskPal.lnk" "$INSTDIR\DeskPal.exe"
  WriteRegStr HKCU "${UN}" "DisplayName" "DeskPal"
  WriteRegStr HKCU "${UN}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UN}" "DisplayIcon" "$INSTDIR\DeskPal.exe"
  WriteRegStr HKCU "${UN}" "UninstallString" '"$INSTDIR\Uninstall DeskPal.exe"'
  WriteRegDWORD HKCU "${UN}" "NoModify" 1
  WriteRegDWORD HKCU "${UN}" "NoRepair" 1
SectionEnd
Section Uninstall
  nsExec::Exec 'taskkill /F /IM DeskPal.exe'
  Sleep 800
  ExecWait '"$INSTDIR\DeskPal.exe" --disconnect'
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "app.deskpal"
  Delete "$SMPROGRAMS\DeskPal.lnk"
  RMDir /r "$APPDATA\DeskPal\bin"
  RMDir /r "$APPDATA\DeskPal\browser-extension"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UN}"
SectionEnd
