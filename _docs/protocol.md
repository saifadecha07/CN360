# CN360 WebSocket protocol

The Pi accepts one text command per line on `/ws`. Sequence numbers increase
within an operator session. The Pi ignores malformed or stale commands.

| Message | Format |
| --- | --- |
| Drive | `DRIVE,seq,linear,angular,speed_mode[,strafe]` |
| Camera | `HEAD,seq,yaw,pitch,roll` |
| Light | `LIGHT,seq,level` |
| Greeting | `HELLO,seq,hardware\|mock,version` |
| Status | `STATUS,seq,battery_v,ack_seq` |

Drive axes are limited to −1…+1. Positive values mean forward, right turn,
and right strafe respectively. Gear 1 caps wheel output near 50%; gear 2 uses
the configured cap. `HEAD` yaw drives the pan servo and pitch drives the
tilt servo, each clamped to ±80° (a 160° sweep). `HEAD` never turns the
RoverC base; only `DRIVE` moves the wheels. `LIGHT` level zero turns the ACT LED off and positive levels turn
it on. A battery reading of zero means unmeasured.

The Pi stops wheel output if no drive command arrives for 300 ms or if the
operator disconnects. The USB RoverC firmware also has its own motor watchdog.
WebSocket close `1013` can indicate a busy operator, `4001` indicates
takeover, and `1012` indicates changed RoverC availability.
