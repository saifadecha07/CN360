# Repository structure

See the [README](README.md) for setup and a map of the project.

```text
Browser (desktop or PICO 4)
   ├── HTTPS /         UI served by the Raspberry Pi
   ├── WSS /ws         Pi → USB JSON → M5StickC + RoverC wheels
   │                   Pi → PWM pan/tilt head (GPIO 12/13) and ACT light
   ├── HTTPS /health   Hardware and operator status
   └── WebRTC          Pi camera → MediaMTX, media over UDP 8189
```

The Vite mock runs without hardware. The optional MediaMTX deployment forwards
camera video for a separate setup.
