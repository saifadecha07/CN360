# การรับมือเหตุผิดปกติ (Fault handling)

> ใช้กับ Pi server (`Robot/RaspberryPi/code.py`) + VEIL UI · อัปเดต 2026-11-12
> หลักการ: **หุ่นต้องหยุดเองได้โดยไม่พึ่งใคร** · **UI ต้องบอกความจริง ไม่เดา** · **ทุกอาการต้องมีทางกู้คืน**

## ระบบตรวจจับ

| ชั้น | ทำอะไร | ดูได้ที่ |
|---|---|---|
| Failsafe ล้อ ชั้น 1 (Pi) | ไม่มี `DRIVE` 300 ms หรือ WebSocket ปิด → เขียนล้อ = 0 (เธรดแยกจาก event loop) | log `failsafe:` |
| Failsafe ล้อ ชั้น 2 (RoverC) | I2C เงียบ → STM32 หยุดล้อเอง (ไม่พึ่ง Pi เลย) | ทดสอบแล้ว H-2 |
| `GET /health` (Pi) | ทุก 2 วินาที: ไฟตก (`get_throttled`), อุณหภูมิ, MediaMTX ตอบไหม, ฮาร์ดแวร์ที่เจอ, ไฟล์ UI เสีย, พื้นที่การ์ด | `http://<pi>:8080/health` |
| UI | อ่าน `/health` ทุก 3 วินาที → แถบเตือนใต้แถบบนทุกหน้า, แถว **Power** / **Pi health** ใน Command Center, บรรทัดแรกของ HUD ในแว่น | ทุกหน้า |

`/health` อยู่นอก Protocol v1 (JSON ธรรมดา) จึงไม่ต้องแก้รูปแบบข้อความ — mock และ RoverC bridge ไม่มี `/health` UI จะแสดง "Not reported" แทนการเดา

## ตารางรับมือ

| อาการ | ตรวจจับอย่างไร | ระบบทำเองอัตโนมัติ | operator ต้องทำ |
|---|---|---|---|
| **ไฟตก (under-voltage) ตอนนี้** | `get_throttled` bit 0 | **หยุด PWM servo ทันที** (กระแสกระชากของ servo คือสาเหตุที่ Pi ดับ) · แถบแดง | เปลี่ยนเป็นอแดปเตอร์ 5 V 3 A · จ่ายไฟ servo แยก + GND ร่วม |
| ไฟเคยตกตั้งแต่บูต | bit 16 | แถบเหลือง · Power = DIPPED | เหมือนข้างบน ก่อนใช้งานจริง |
| Pi ดับ/รีบูตเอง | UI: `/health` ไม่ตอบ + WebSocket หลุด | ล้อหยุด (failsafe 2 ชั้น) · UI ปลดการขับ · ต่อใหม่เองเมื่อ Pi กลับมา | ดูข้อแรก · เช็ก `journalctl -b -1` |
| ไฟล์บนการ์ด SD เป็น 0 byte หลังไฟดับ | systemd `ExecStartPre test -s` · `/health` `ui_ok=false` | ไม่รันไฟล์ว่าง (service fail ชัดเจน แทน "exit 0" เงียบ) · หน้าเว็บเสีย → หน้าแจ้งซ่อม (503) | รัน `install-pi-server.sh` ใหม่ (สคริปต์ `sync` แล้ว) |
| กล้อง/MediaMTX ล่ม | `/health` `camera=down` · `/cam/whep` → 502 | systemd restart MediaMTX · UI ลองต่อวิดีโอใหม่เอง · ป้ายเป็น NO SIGNAL (ไม่ปลอม LIVE) | เช็กสายแพกล้อง · `journalctl -u cn360-mediamtx` |
| Pi ร้อน ≥ 75 °C / ≥ 82 °C | `thermal_zone0` | แถบเหลือง / แดง | พักเครื่อง · ใส่ฮีตซิงก์/พัดลม |
| การ์ดใกล้เต็ม (< 5 %) | `disk_usage` | แถบเหลือง | ลบ log/ไฟล์เก่า |
| Wi-Fi หลุด | WebSocket ปิด + `/health` ไม่ตอบ | ล้อหยุด 300 ms · UI แถบแดง "Robot not answering" · reconnect แบบ backoff | ย้ายเข้าใกล้ AP |
| มีแท็บ/เครื่องอื่นคุมอยู่ | close `1013` | UI ขึ้น "In use elsewhere" (เหลือง ไม่ใช่ "offline") · ลองใหม่ 1→10 วินาที | ปิดแท็บอื่น หรือกด **Take control** |
| ถูกแท็บอื่นขอคุมแทน | close `4001` | ไม่แย่งกลับเอง (กันแย่งกันไปมา) · หุ่นหยุดล้อก่อนส่งมอบ | กด **Take control** ถ้าต้องการคืน |
| แท็บถูกซ่อน / ออกจากหน้า live | `visibilitychange` / unmount | ปลดการขับ ส่ง DRIVE 0 | — |
| RoverC ไม่ได้ต่อ / I2C ปิด | `/dev/i2c-1` ไม่มี หรือ 0x38 ไม่ตอบ | `hardware.drive=false` · DRIVE รับแต่ไม่ขับ (log บอก) | เปิด I2C (`raspi-config`) แล้วต่อ RoverC |
| คำสั่งผิดรูปแบบ / seq เก่า | `protocol.parse` / `SeqGate` | ทิ้งและนับ ไม่ล่ม | — |
| เซิร์ฟเวอร์ Python ล่ม | systemd | `Restart=always` ทุก 2 วินาที | ถ้าวนไม่หยุด: `journalctl -u cn360-pi` |

## เหตุการณ์จริง 2026-11-12

- Pi รับไฟจากพอร์ต USB-C ของ laptop → servo ขยับ → ไฟตก (`throttled=0x50000`) → Pi รีบูต 2 ครั้ง
- รีบูตครั้งหนึ่งเกิดระหว่างติดตั้ง → `code.py` และ `index.html` เหลือ 0 byte → service "exit 0" วนทุก 2 วินาที เว็บไม่ขึ้น
- แท็บ VEIL 2 แท็บแย่งสิทธิ์ → แท็บที่ใช้งานโดนปฏิเสธ 516 ครั้ง UI ขึ้น "Robot offline" ทั้งที่หุ่นปกติ

ทุกข้อมีการรับมือในตารางข้างบนแล้ว

## คำสั่งที่ใช้บ่อย

```bash
curl -s http://<pi>:8080/health | python3 -m json.tool   # สุขภาพทั้งหมด
vcgencmd get_throttled                                    # 0x0 = ปกติ
journalctl -u cn360-pi -u cn360-mediamtx -f               # log สด
journalctl -b -1 -u cn360-pi                              # log ก่อนรีบูตครั้งล่าสุด (ถ้าเปิด persistent journal)
find /opt/cn360 -type f -size 0                           # หาไฟล์ที่ไฟดับทำเสีย
sudo systemctl restart cn360-pi cn360-mediamtx
```

## ยังไม่ได้ทำ (ข้อเสนอ)

- เปิด persistent journal (`/var/log/journal`) เพื่อดู log ก่อน Pi ดับ — ตอนนี้ log หายทุกครั้งที่รีบูต
- watchdog ฮาร์ดแวร์ของ Pi (`RuntimeWatchdogSec`) ให้รีบูตเองถ้าระบบค้างทั้งเครื่อง
- ADS1115 วัดแบตจริง → เตือนแบตต่ำ (ตอนนี้ STATUS ส่ง 0.00 = ไม่ได้วัด)
- ทำ root filesystem แบบ read-only (overlayfs) ลดโอกาสการ์ดเสียเมื่อไฟดับ
