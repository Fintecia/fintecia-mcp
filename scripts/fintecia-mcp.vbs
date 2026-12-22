' fintecia-mcp.vbs — lanza el binario de Fintecia OCULTO (sin ventana de cmd).
'
' Uso (Windows): dejá este archivo en la MISMA carpeta que
' `fintecia-mcp-windows-x64.exe` y creá un acceso directo en el escritorio a
' ESTE .vbs. Al abrirlo, el binario arranca la webapp local (127.0.0.1:3210) y
' abre el navegador en app-mode (ventana sin chrome) — sin dejar una ventana de
' cmd colgada (issues #77, #87, #88).
'
' El `0` en `Run` = ventana oculta; `False` = no espera a que el binario salga.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
exe = fso.GetParentFolderName(WScript.ScriptFullName) & "\fintecia-mcp-windows-x64.exe"
If fso.FileExists(exe) Then
  sh.Run """" & exe & """", 0, False
Else
  MsgBox "No se encontró fintecia-mcp-windows-x64.exe junto a este script.", 16, "Fintecia"
End If
