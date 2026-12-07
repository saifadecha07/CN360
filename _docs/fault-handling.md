# Fault handling

Check `/health` and recent Pi logs before changing wiring or software.

```bash
curl -fsS http://127.0.0.1:8080/health
journalctl -u cn360-pi -u cn360-mediamtx -n 80
```

| Symptom | What to check |
| --- | --- |
| Pi loads the page but drive is unavailable | `hardware.drive`, the USB data cable, and the RoverC firmware. If multiple serial devices match, configure `CN360_USB_PORT`. |
| Pi stops and reconnects | WebSocket and RoverC availability. Close code `1012` indicates a change in drive availability. |
| Browser says the robot is busy | Close the former operator tab. The Pi admits one operator at a time. |
| WebRTC picture never appears | Check `camera` in `/health`, the CSI cable, MediaMTX logs, and UDP 8189 on the LAN. |
| Pi reports undervoltage | Check the Pi power supply and servo power. The Pi pauses the servo while undervoltage is active. |
| Browser rejects HTTPS | Open the hostname on the Pi certificate and verify the client trusts its issuer. |
| VEIL pauses | A hidden tab or disconnected socket stops output. Re-enter VEIL after restoring the connection. |

The Pi writes zero wheel output if commands stop for 300 ms or the operator
disconnects. The RoverC USB firmware provides an independent command watchdog.
The browser displays the control state, but the hardware watchdogs handle a
browser or network failure.
