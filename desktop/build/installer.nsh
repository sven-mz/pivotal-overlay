# electron-builder calls these macros while it puts the installer together.

# Without a first page, the installer starts with a question right away. After an update, and in the second
# start with admin rights, somebody has seen it already.
!macro customWelcomePage
  Var welcomeText
  Function beforeWelcome
    ${if} ${isUpdated}
    ${orIf} ${UAC_IsInnerInstance}
      Abort
    ${endIf}
    # The other languages keep the text that comes with the installer.
    ${if} $LANGUAGE == 1033
      StrCpy $welcomeText "The Counter-Strike 2 overlay for OBS, with an admin and a Director to run the show.$\r$\n$\r$\nEverything it needs is included. Your matches and settings stay on this PC, also after an update.$\r$\n$\r$\nClick Next to continue."
    ${elseIf} $LANGUAGE == 1031
      StrCpy $welcomeText "Das Counter-Strike-2-Overlay für OBS, mit Verwaltung und Regiepult für die Übertragung.$\r$\n$\r$\nAlles Nötige ist dabei. Matches und Einstellungen bleiben auf diesem PC, auch nach einem Update.$\r$\n$\r$\nKlicken Sie auf Weiter, um fortzufahren."
    ${else}
      StrCpy $welcomeText "$(MUI_TEXT_WELCOME_INFO_TEXT)"
    ${endIf}
  FunctionEnd
  !define MUI_PAGE_CUSTOMFUNCTION_PRE beforeWelcome
  !define MUI_WELCOMEPAGE_TEXT "$welcomeText"
  !insertmacro MUI_PAGE_WELCOME
!macroend

# The app is for one user, so nobody is asked, and Windows wants no admin rights. An app that was installed for all users stays that way.
# The switch /allusers still works.
!macro customInstallMode
  !ifndef BUILD_UNINSTALLER
    ${if} $hasPerMachineInstallation == "0"
      StrCpy $isForceCurrentInstall "1"
    ${endIf}
  !endif
!macroend
