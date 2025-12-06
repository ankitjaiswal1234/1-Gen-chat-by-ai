// script.js - frontend WebRTC + signaling via WebSocket plus auth + report
const startBtn = document.getElementById('startBtn');
const nextBtn = document.getElementById('nextBtn');
const stopBtn = document.getElementById('stopBtn');
const reportBtn = document.getElementById('reportBtn');
const statusEl = document.getElementById('status');
const localVideo = document.getElementById('local');
const remoteVideo = document.getElementById('remote');

const signupBtn = document.getElementById('signupBtn');
const loginBtn = document.getElementById('loginBtn');
const logoutBtn = document.getElementById('logoutBtn');
const meBox = document.getElementById('meBox');

let localStream = null;
let pc = null;
let ws = null;
let myId = null;
let partnerId = null;

// STUN servers (public). For production add TURN servers too.
const rtcConfig = { iceServers: [ { urls: 'stun:stun.l.google.com:19302' } ] };

function logStatus(t){ statusEl.textContent = 'Status: ' + t; }

async function fetchMe(){ const r = await fetch('/me'); const j = await r.json(); return j.user; }
async function updateMeUI(){ const u = await fetchMe(); if (u) { meBox.textContent = 'Signed in: ' + u.username; logoutBtn.style.display='inline-block'; } else { meBox.textContent=''; logoutBtn.style.display='none'; } }

signupBtn.onclick = async () => {
  const user = document.getElementById('su_user').value.trim();
  const pass = document.getElementById('su_pass').value;
  const r = await fetch('/signup', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ username: user, password: pass })});
  const j = await r.json();
  if (j.ok) { alert('signed up'); updateMeUI(); } else alert('error: ' + (j.error||''));
};

loginBtn.onclick = async () => {
  const user = document.getElementById('li_user').value.trim();
  const pass = document.getElementById('li_pass').value;
  const r = await fetch('/login', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ username: user, password: pass })});
  const j = await r.json();
  if (j.ok) { alert('logged in'); updateMeUI(); } else alert('login failed');
};

logoutBtn.onclick = async () => {
  await fetch('/logout', {method:'POST'});
  updateMeUI();
};

updateMeUI();

startBtn.onclick = async () => {
  startBtn.disabled = true;
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    localVideo.srcObject = localStream;
  } catch (e) {
    alert('Camera/mic access required');
    startBtn.disabled = false;
    return;
  }

  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.addEventListener('open', () => logStatus('signaling connected'));
  ws.addEventListener('message', (ev) => handleSignal(JSON.parse(ev.data)));
  ws.addEventListener('close', () => logStatus('signaling closed'));
  ws.addEventListener('error', (e) => console.error(e));

  ws.addEventListener('open', () => {
    ws.send(JSON.stringify({ type: 'join' }));
  });

  nextBtn.disabled = false;
  stopBtn.disabled = false;
  reportBtn.disabled = false;
}

nextBtn.onclick = () => {
  if (!ws) return;
  ws.send(JSON.stringify({ type: 'next' }));
  cleanupPeer();
  logStatus('looking for next...');
}

stopBtn.onclick = () => {
  if (ws) ws.send(JSON.stringify({ type: 'leave' }));
  cleanupPeer();
  if (localStream) {
    localStream.getTracks().forEach(t => t.stop());
    localStream = null;
    localVideo.srcObject = null;
  }
  startBtn.disabled = false;
  nextBtn.disabled = true;
  stopBtn.disabled = true;
  reportBtn.disabled = true;
  logStatus('stopped');
}

reportBtn.onclick = async () => {
  if (!partnerId) { alert('No partner to report'); return; }
  const reason = prompt('Reason (e.g. explicit, harassment, spam):') || 'unspecified';
  const extra = prompt('Extra details (optional):') || '';
  const r = await fetch('/report', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ partnerId, reason, extra })});
  const j = await r.json();
  if (j.ok) alert('Reported. Thank you.');
}

function handleSignal(msg) {
  const { type, id, partner, data } = msg;
  if (type === 'id') { myId = msg.id; console.log('my id', myId); }
  else if (type === 'matched') {
    partnerId = msg.partner;
    logStatus('matched with ' + partnerId + ', establishing connection...');
    setupPeer(true);
  }
  else if (type === 'signal') {
    if (!pc) setupPeer(false);
    const payload = msg.data;
    if (payload.sdp) {
      pc.setRemoteDescription(new RTCSessionDescription(payload.sdp)).then(async () => {
        if (payload.sdp.type === 'offer') {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          ws.send(JSON.stringify({ type: 'signal', data: { sdp: pc.localDescription } }));
        }
      }).catch(console.error);
    } else if (payload.ice) {
      pc.addIceCandidate(new RTCIceCandidate(payload.ice)).catch(console.error);
    }
  }
  else if (type === 'partner-left') {
    logStatus('partner left');
    cleanupPeer();
  }
  else if (type === 'blocked') {
    alert('You are blocked from matching (moderation).');
    cleanupPeer();
  }
}

function setupPeer(initiator) {
  pc = new RTCPeerConnection(rtcConfig);
  if (localStream) localStream.getTracks().forEach(t => pc.addTrack(t, localStream));

  pc.ontrack = (ev) => { remoteVideo.srcObject = ev.streams[0]; };

  pc.onicecandidate = (ev) => {
    if (ev.candidate) {
      ws.send(JSON.stringify({ type: 'signal', data: { ice: ev.candidate } }));
    }
  };

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'connected') logStatus('connected');
    if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') logStatus('disconnected');
  };

  if (initiator) {
    pc.createOffer().then(o => pc.setLocalDescription(o)).then(() => {
      ws.send(JSON.stringify({ type: 'signal', data: { sdp: pc.localDescription } }));
    }).catch(console.error);
  }
}

function cleanupPeer() {
  if (pc) { try { pc.close(); } catch (e) {} pc = null; }
  remoteVideo.srcObject = null;
  partnerId = null;
}

window.addEventListener('beforeunload', () => {
  try { if (ws) ws.send(JSON.stringify({ type: 'disconnect' })); } catch (e) {}
});
