# Camera streaming

The standard LAN setup uses [MediaMTX on the Pi](../../Robot/RaspberryPi/README.md)
and serves the camera inside the drive room.

This directory covers the optional remote camera pipeline. It publishes from
the Pi over RTSPS to a separate MediaMTX server and uses WebRTC for playback.
It requires separate network and access-control setup for robot commands.

- [Deploy the optional media server](deployment.md)
- [Media access control](security.md)
- [Streaming troubleshooting](troubleshooting.md)
