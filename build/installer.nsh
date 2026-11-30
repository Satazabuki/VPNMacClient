; Ako je WireGuard MSI ubacen u vendor/, installer ga instalira tiho (samo ako WireGuard vec nije instaliran).
!macro customInstall
  IfFileExists "$PROGRAMFILES64\WireGuard\wireguard.exe" xs_wg_done
  IfFileExists "$INSTDIR\resources\vendor\wireguard-amd64.msi" 0 xs_wg_done
    DetailPrint "Installing WireGuard..."
    ExecWait 'msiexec /i "$INSTDIR\resources\vendor\wireguard-amd64.msi" /qn DO_NOT_LAUNCH=1'
  xs_wg_done:
!macroend

; Pri deinstalaciji ukloni VPN tunel ako je ostao aktivan.
!macro customUnInstall
  IfFileExists "$PROGRAMFILES64\WireGuard\wireguard.exe" 0 xs_un_done
    ExecWait '"$PROGRAMFILES64\WireGuard\wireguard.exe" /uninstalltunnelservice XtreamVPN'
  xs_un_done:
!macroend
