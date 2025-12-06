# TURN (coturn) setup instructions (brief)

1. Install coturn on your server (Debian/Ubuntu):
   sudo apt update
   sudo apt install coturn

2. Edit /etc/turnserver.conf (use the provided coturn.conf as an example). Key fields:
   - listening-port (default 3478)
   - external-ip (PUBLIC_IP/PRIVATE_IP)
   - use-auth-secret and static-auth-secret (recommended)
   - realm and certificates for TLS

3. Start coturn as a service:
   sudo systemctl enable coturn
   sudo systemctl start coturn

4. Configure your WebRTC rtcConfig to include the TURN server, e.g.:
   { iceServers: [ { urls: 'stun:stun.l.google.com:19302' }, { urls: 'turn:YOUR_TURN_SERVER:3478', username: 'user', credential: 'pass' } ] }

5. For production, protect credentials, rotate static auth secrets, and use TLS (5349) with valid certs.
