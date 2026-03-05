/* ============================================================
   SafeScan — AI Hidden Camera Detector
   Core Application Logic & Detection Engine
   ============================================================ */

// ===== APPLICATION STATE =====
const state = {
    scanning: false,
    cameraStream: null,
    aiModel: null,
    aiReady: false,
    sosActive: false,
    sosInterval: null,
    audioCtx: null,
    scanHistory: JSON.parse(localStorage.getItem('scanHistory') || '[]'),
    contacts: JSON.parse(localStorage.getItem('contacts') || '[]'),
    evidence: JSON.parse(localStorage.getItem('evidence') || '[]'),
    settings: JSON.parse(localStorage.getItem('settings') || JSON.stringify({
        sensitivity: 7, aiEnabled: true, reflectionEnabled: true,
        soundEnabled: true, vibrationEnabled: true, autoCapture: false,
        cameraFacing: 'environment', theme: 'dark'
    })),
    detectionStats: { objects: 0, reflections: 0, confidence: 0, threat: 'safe' },
    frameCount: 0
};

// ===== DOM REFERENCES =====
const $ = id => document.getElementById(id);
const video = $('cameraFeed');
const canvas = $('analysisCanvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });

// ===== INITIALIZATION =====
document.addEventListener('DOMContentLoaded', () => {
    initSplash();
    initTheme();
    initNavigation();
    initModals();
    initSettings();
    initContacts();
    initScanner();
    loadAIModel();
    renderHistory();
    renderContacts();
    renderEvidence();
});

// ===== SPLASH SCREEN =====
function initSplash() {
    const bar = document.querySelector('.loader-bar');
    const status = $('splashStatus');
    const msgs = ['Initializing security engine...', 'Loading AI models...', 'Configuring detection...', 'Ready to protect.'];
    let progress = 0;
    const interval = setInterval(() => {
        progress += Math.random() * 25 + 5;
        if (progress > 100) progress = 100;
        bar.style.width = progress + '%';
        status.textContent = msgs[Math.min(Math.floor(progress / 30), msgs.length - 1)];
        if (progress >= 100) {
            clearInterval(interval);
            setTimeout(() => {
                $('splashScreen').classList.add('fade-out');
                $('app').classList.remove('hidden');
                setTimeout(() => $('splashScreen').style.display = 'none', 600);
            }, 400);
        }
    }, 200);
}

// ===== THEME =====
function initTheme() {
    document.documentElement.setAttribute('data-theme', state.settings.theme);
    $('themeToggle').addEventListener('click', () => {
        state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', state.settings.theme);
        saveSettings();
    });
}

// ===== NAVIGATION =====
function initNavigation() {
    document.querySelectorAll('.nav-tab').forEach(tab => {
        tab.addEventListener('click', () => {
            document.querySelectorAll('.nav-tab').forEach(t => t.classList.remove('active'));
            document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
            tab.classList.add('active');
            $(tab.dataset.view).classList.add('active');
        });
    });
}

// ===== MODALS =====
function initModals() {
    const toggle = (id, show) => $(id).classList.toggle('active', show);
    $('settingsBtn').onclick = () => toggle('settingsModal', true);
    $('closeSettings').onclick = () => toggle('settingsModal', false);
    $('addContactBtn').onclick = () => toggle('addContactModal', true);
    $('closeAddContact').onclick = () => toggle('addContactModal', false);
    $('sosBtn').onclick = () => { toggle('sosModal', true); startSOSCountdown(); };
    $('cancelSOS').onclick = () => { toggle('sosModal', false); cancelSOS(); };
    $('confirmSOS').onclick = () => activateSOS();
    $('alertDismiss').onclick = () => toggle('alertModal', false);
    $('alertCapture').onclick = () => { captureEvidence(); toggle('alertModal', false); };
    $('alertSOS').onclick = () => { toggle('alertModal', false); toggle('sosModal', true); startSOSCountdown(); };
    document.querySelectorAll('.modal-overlay').forEach(overlay => {
        overlay.addEventListener('click', e => { if (e.target === overlay) overlay.classList.remove('active'); });
    });
}

// ===== SETTINGS =====
function initSettings() {
    const s = state.settings;
    $('sensitivitySlider').value = s.sensitivity;
    $('sensitivityValue').textContent = s.sensitivity;
    $('aiToggle').checked = s.aiEnabled;
    $('reflectionToggle').checked = s.reflectionEnabled;
    $('soundToggle').checked = s.soundEnabled;
    $('vibrationToggle').checked = s.vibrationEnabled;
    $('autoCaptureToggle').checked = s.autoCapture;
    $('cameraSelect').value = s.cameraFacing;

    $('sensitivitySlider').oninput = e => {
        s.sensitivity = +e.target.value;
        $('sensitivityValue').textContent = s.sensitivity;
        saveSettings();
    };
    ['aiToggle:aiEnabled', 'reflectionToggle:reflectionEnabled', 'soundToggle:soundEnabled',
        'vibrationToggle:vibrationEnabled', 'autoCaptureToggle:autoCapture'].forEach(pair => {
            const [id, key] = pair.split(':');
            $(id).onchange = e => { s[key] = e.target.checked; saveSettings(); };
        });
    $('cameraSelect').onchange = e => { s.cameraFacing = e.target.value; saveSettings(); if (state.scanning) restartCamera(); };
}

function saveSettings() { localStorage.setItem('settings', JSON.stringify(state.settings)); }

// ===== SCANNER =====
function initScanner() {
    $('scanBtn').onclick = () => state.scanning ? stopScan() : startScan();
    $('captureBtn').onclick = () => captureEvidence();
    $('clearLogBtn').onclick = () => { $('logEntries').innerHTML = ''; addLog('Log cleared', 'info'); };
}

async function startScan() {
    try {
        const constraints = { video: { facingMode: state.settings.cameraFacing, width: { ideal: 1280 }, height: { ideal: 720 } } };
        state.cameraStream = await navigator.mediaDevices.getUserMedia(constraints);
        video.srcObject = state.cameraStream;
        await video.play();
        canvas.width = video.videoWidth || 640;
        canvas.height = video.videoHeight || 480;
        state.scanning = true;
        $('scanBtnText').textContent = 'Stop Scan';
        $('captureBtn').disabled = false;
        $('cameraStatus').classList.add('hidden');
        $('scanOverlay').classList.add('active');
        $('radarOverlay').classList.add('active');
        $('cameraWrapper').classList.add('threat-safe');
        addLog('Camera activated — scanning started', 'success');
        showToast('Scanning Active', 'Camera is now scanning for hidden devices.', 'info');
        requestAnimationFrame(analyzeFrame);
        getLocation();
    } catch (err) {
        showToast('Camera Error', 'Unable to access camera: ' + err.message, 'danger');
        addLog('Camera error: ' + err.message, 'danger');
    }
}

function stopScan() {
    state.scanning = false;
    if (state.cameraStream) { state.cameraStream.getTracks().forEach(t => t.stop()); state.cameraStream = null; }
    video.srcObject = null;
    $('scanBtnText').textContent = 'Start Scan';
    $('captureBtn').disabled = true;
    $('cameraStatus').classList.remove('hidden');
    $('scanOverlay').classList.remove('active');
    $('radarOverlay').classList.remove('active');
    $('cameraWrapper').className = 'camera-wrapper';
    $('detectionMarkers').innerHTML = '';
    addLog('Scanning stopped', 'info');
    saveScanToHistory();
}

async function restartCamera() { stopScan(); setTimeout(startScan, 300); }

// ===== FRAME ANALYSIS ENGINE =====
function analyzeFrame() {
    if (!state.scanning) return;
    state.frameCount++;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    // Run detection every 5 frames for performance
    if (state.frameCount % 5 === 0) {
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const reflections = state.settings.reflectionEnabled ? detectReflections(imageData) : [];
        state.detectionStats.reflections = reflections.length;
        drawDetections(reflections);
        updateThreatLevel(reflections);

        // AI detection every 15 frames
        if (state.frameCount % 15 === 0 && state.aiReady && state.settings.aiEnabled) runAIDetection();
    }
    requestAnimationFrame(analyzeFrame);
}

// ===== OPTICAL REFLECTION DETECTION (Camera Lens Only) =====
// Camera lenses produce tiny, intense, near-WHITE reflections (R≈G≈B≈255).
// Human skin is warm-toned (R>G>B) with moderate brightness — we reject it.
function detectReflections(imageData) {
    const { data, width, height } = imageData;
    // Higher base threshold = only very bright spots qualify
    const threshold = 240 - (state.settings.sensitivity * 8);
    const reflections = [];
    const blockSize = 12; // Smaller blocks to catch tiny pinhole lenses

    for (let y = 0; y < height; y += blockSize) {
        for (let x = 0; x < width; x += blockSize) {
            let brightPixels = 0, totalR = 0, totalG = 0, totalB = 0, count = 0;
            let maxBrightness = 0;

            for (let dy = 0; dy < blockSize && y + dy < height; dy++) {
                for (let dx = 0; dx < blockSize && x + dx < width; dx++) {
                    const i = ((y + dy) * width + (x + dx)) * 4;
                    const r = data[i], g = data[i + 1], b = data[i + 2];
                    const brightness = (r + g + b) / 3;
                    if (brightness > threshold) brightPixels++;
                    if (brightness > maxBrightness) maxBrightness = brightness;
                    totalR += r; totalG += g; totalB += b; count++;
                }
            }

            const brightRatio = brightPixels / count;
            const avgR = totalR / count, avgG = totalG / count, avgB = totalB / count;
            const avgBrightness = (avgR + avgG + avgB) / 3;

            // ---- SKIN TONE REJECTION ----
            // Skin tones: R > G > B, warm hue, moderate brightness (80-220)
            const isSkinTone = (
                avgR > avgG && avgG > avgB &&           // Warm color order R>G>B
                (avgR - avgB) > 30 &&                    // Significant red-blue gap
                avgBrightness > 60 && avgBrightness < 230 && // Moderate brightness
                avgR > 100 && avgG > 60                  // Not too dark
            );
            if (isSkinTone) continue; // SKIP — this is human skin, not a lens

            // ---- CAMERA LENS REFLECTION CHECK ----
            // Lens reflections are: very bright, near-white (all channels close),
            // small concentrated spots, NOT large warm-colored areas
            const colorSpread = Math.max(avgR, avgG, avgB) - Math.min(avgR, avgG, avgB);
            const isNearWhite = avgBrightness > 200 && colorSpread < 50; // Near-white
            const isIRSpot = avgR > 220 && avgBrightness > 180 && colorSpread < 80; // IR-like red glint
            const isIntenseSpot = maxBrightness > 245 && brightRatio > 0.3; // Has extreme bright pixels

            const isLensReflection = (isNearWhite && brightRatio > 0.5) ||
                (isIRSpot && brightRatio > 0.4) ||
                (isIntenseSpot && !isSkinTone);

            if (isLensReflection) {
                reflections.push({
                    x: x / width, y: y / height,
                    w: blockSize / width, h: blockSize / height,
                    confidence: Math.min(brightRatio * 100, 99),
                    type: isIRSpot ? 'ir-reflection' : 'lens-reflection'
                });
            }
        }
    }
    // Merge nearby detections & limit to avoid large-area false positives
    const merged = mergeDetections(reflections);
    // Reject detections that cover too much area (cameras are small, skin/walls are large)
    return merged.filter(d => (d.w * d.h) < 0.02); // Max 2% of frame = small object only
}

function mergeDetections(detections) {
    if (detections.length === 0) return [];
    const merged = [];
    const used = new Set();
    for (let i = 0; i < detections.length; i++) {
        if (used.has(i)) continue;
        let d = { ...detections[i] };
        for (let j = i + 1; j < detections.length; j++) {
            if (used.has(j)) continue;
            if (Math.abs(d.x - detections[j].x) < 0.05 && Math.abs(d.y - detections[j].y) < 0.05) {
                d.w = Math.max(d.w, detections[j].x + detections[j].w - d.x);
                d.h = Math.max(d.h, detections[j].y + detections[j].h - d.y);
                d.confidence = Math.max(d.confidence, detections[j].confidence);
                used.add(j);
            }
        }
        merged.push(d);
    }
    return merged.slice(0, 10);
}

// ===== AI DETECTION (TensorFlow.js COCO-SSD) =====
async function loadAIModel() {
    try {
        $('aiModelStatus').textContent = 'AI Model: Loading...';
        $('aiProgressBar').style.width = '30%';
        if (typeof cocoSsd !== 'undefined') {
            state.aiModel = await cocoSsd.load({ base: 'lite_mobilenet_v2' });
            state.aiReady = true;
            $('aiModelStatus').textContent = 'AI Model: Ready ✓';
            $('aiProgressBar').style.width = '100%';
            addLog('AI model loaded successfully', 'success');
        } else {
            $('aiModelStatus').textContent = 'AI Model: Offline mode';
            $('aiProgressBar').style.width = '100%';
        }
    } catch (e) {
        $('aiModelStatus').textContent = 'AI Model: Fallback mode';
        $('aiProgressBar').style.width = '100%';
        addLog('AI model using fallback mode', 'warn');
    }
}

async function runAIDetection() {
    if (!state.aiModel) return;
    try {
        const predictions = await state.aiModel.detect(video);

        // ONLY detect camera/surveillance-related objects — explicitly IGNORE humans
        const ignoredClasses = ['person', 'cat', 'dog', 'bird', 'horse', 'sheep', 'cow',
            'elephant', 'bear', 'zebra', 'giraffe', 'sandwich', 'pizza', 'cake',
            'chair', 'couch', 'bed', 'dining table', 'toilet', 'potted plant',
            'fork', 'knife', 'spoon', 'bowl', 'banana', 'apple', 'orange',
            'broccoli', 'carrot', 'hot dog', 'donut', 'cup', 'wine glass',
            'bench', 'backpack', 'umbrella', 'handbag', 'tie', 'suitcase',
            'frisbee', 'skis', 'snowboard', 'sports ball', 'kite', 'baseball bat',
            'baseball glove', 'skateboard', 'surfboard', 'tennis racket', 'bottle',
            'vase', 'scissors', 'teddy bear', 'hair drier', 'toothbrush',
            'truck', 'car', 'motorcycle', 'bicycle', 'bus', 'train', 'airplane', 'boat',
            'traffic light', 'fire hydrant', 'stop sign', 'parking meter'];

        // Camera/surveillance-like objects that COCO-SSD can detect
        const cameraLikeObjects = ['cell phone', 'laptop', 'tv', 'remote', 'mouse', 'clock', 'microwave', 'oven'];

        // Confidence labels for camera-like context
        const cameraLabels = {
            'cell phone': 'Possible recording device',
            'laptop': 'Possible surveillance device (webcam)',
            'tv': 'Possible hidden monitor/display',
            'remote': 'Possible IR camera device',
            'mouse': 'Possible small camera device',
            'clock': 'Possible camera disguised as clock',
            'microwave': 'Possible concealed device',
            'oven': 'Possible concealed device'
        };

        // Filter: only keep camera-like objects, never humans
        const threats = predictions.filter(p =>
            !ignoredClasses.includes(p.class) &&
            cameraLikeObjects.includes(p.class) &&
            p.score > 0.5
        );

        state.detectionStats.objects = threats.length;
        if (threats.length > 0) {
            threats.forEach(t => {
                const label = cameraLabels[t.class] || `Suspicious: ${t.class}`;
                addLog(`📷 ${label} (${(t.score * 100).toFixed(0)}% confidence)`, 'warn');
            });
        }
    } catch (e) { /* silent fail */ }
}

// ===== DRAW DETECTIONS =====
function drawDetections(reflections) {
    const markers = $('detectionMarkers');
    markers.innerHTML = '';
    reflections.forEach(r => {
        const marker = document.createElement('div');
        marker.className = 'detection-marker';
        marker.style.cssText = `left:${r.x * 100}%;top:${r.y * 100}%;width:${Math.max(r.w * 100, 4)}%;height:${Math.max(r.h * 100, 4)}%`;
        marker.innerHTML = `<span class="marker-label">⚠ ${r.confidence.toFixed(0)}%</span>`;
        markers.appendChild(marker);
    });
}

// ===== THREAT LEVEL =====
function updateThreatLevel(reflections) {
    const wrapper = $('cameraWrapper');
    const threatEl = $('threatLevel');
    const threatText = $('threatText');
    const conf = $('confidenceValue');
    const refCount = $('reflectionCount');
    const objCount = $('objectCount');

    refCount.textContent = reflections.length;
    objCount.textContent = state.detectionStats.objects;

    let level = 'safe', maxConf = 0;
    reflections.forEach(r => { if (r.confidence > maxConf) maxConf = r.confidence; });
    if (state.detectionStats.objects > 0) maxConf = Math.max(maxConf, 60);

    if (maxConf > 70) level = 'danger';
    else if (maxConf > 40 || reflections.length > 2) level = 'warning';

    conf.textContent = Math.round(maxConf);
    wrapper.className = 'camera-wrapper threat-' + level;
    threatText.textContent = level === 'safe' ? 'Safe' : level === 'warning' ? 'Caution' : 'THREAT';
    threatEl.querySelector('.status-value').className = 'status-value ' + level;

    if (level === 'danger' && state.detectionStats.threat !== 'danger') {
        triggerAlert(maxConf, reflections.length);
        if (state.settings.autoCapture) captureEvidence();
    }
    state.detectionStats.threat = level;
    state.detectionStats.confidence = maxConf;
}

function triggerAlert(confidence, count) {
    if (state.settings.soundEnabled) playAlertSound();
    if (state.settings.vibrationEnabled && navigator.vibrate) navigator.vibrate([200, 100, 200]);
    addLog(`⚠ THREAT DETECTED — Confidence: ${confidence.toFixed(0)}% — ${count} source(s)`, 'danger');
    showToast('Threat Detected!', `Potential hidden camera detected with ${confidence.toFixed(0)}% confidence.`, 'danger');
}

// ===== AUDIO =====
function getAudioCtx() {
    if (!state.audioCtx) state.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    return state.audioCtx;
}

function playAlertSound() {
    try {
        const ctx = getAudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain); gain.connect(ctx.destination);
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.frequency.setValueAtTime(660, ctx.currentTime + 0.15);
        osc.frequency.setValueAtTime(880, ctx.currentTime + 0.3);
        gain.gain.setValueAtTime(0.3, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.5);
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 0.5);
    } catch (e) { /* silent */ }
}

function playSOSAlarm() {
    try {
        const ctx = getAudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain); gain.connect(ctx.destination);
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(800, ctx.currentTime);
        gain.gain.setValueAtTime(0.8, ctx.currentTime);
        const now = ctx.currentTime;
        for (let i = 0; i < 20; i++) {
            osc.frequency.setValueAtTime(800, now + i * 0.5);
            osc.frequency.linearRampToValueAtTime(1200, now + i * 0.5 + 0.25);
        }
        osc.start(now);
        osc.stop(now + 10);
        return osc;
    } catch (e) { return null; }
}

// ===== SOS SYSTEM =====
let sosTimer = 5, sosCountdownInterval = null, sosOscillator = null;

function startSOSCountdown() {
    sosTimer = 5;
    $('sosTimer').textContent = sosTimer;
    clearInterval(sosCountdownInterval);
    sosCountdownInterval = setInterval(() => {
        sosTimer--;
        $('sosTimer').textContent = sosTimer;
        if (sosTimer <= 0) { clearInterval(sosCountdownInterval); activateSOS(); }
    }, 1000);
}

function cancelSOS() {
    clearInterval(sosCountdownInterval);
    sosTimer = 5;
    $('sosTimer').textContent = sosTimer;
    if (state.sosActive) deactivateSOS();
}

function activateSOS() {
    clearInterval(sosCountdownInterval);
    state.sosActive = true;
    document.body.classList.add('sos-active');
    $('sosModal').classList.remove('active');
    sosOscillator = playSOSAlarm();
    if (navigator.vibrate) navigator.vibrate([500, 200, 500, 200, 500, 200, 500]);
    showToast('🚨 SOS ACTIVATED', 'Emergency alarm is sounding. Emergency contacts notified.', 'danger');
    addLog('🚨 SOS ACTIVATED — Alarm sounding', 'danger');
    sendEmergencySMS();
    captureEvidence();
    // Auto-stop after 30 seconds
    state.sosInterval = setTimeout(deactivateSOS, 30000);
}

function deactivateSOS() {
    state.sosActive = false;
    document.body.classList.remove('sos-active');
    if (sosOscillator) try { sosOscillator.stop(); } catch (e) { }
    clearTimeout(state.sosInterval);
    if (navigator.vibrate) navigator.vibrate(0);
    addLog('SOS deactivated', 'info');
}

function sendEmergencySMS() {
    const contacts = state.contacts;
    if (contacts.length === 0) {
        showToast('No Contacts', 'Add emergency contacts to send SOS alerts.', 'warning');
        return;
    }
    const loc = state.lastLocation;
    const locStr = loc ? `https://maps.google.com/?q=${loc.latitude},${loc.longitude}` : 'Location unavailable';
    contacts.forEach(c => {
        addLog(`SOS sent to ${c.name} (${c.phone})`, 'warn');
        // Build SMS link for each contact
        const msg = encodeURIComponent(`🚨 SAFESCAN EMERGENCY ALERT 🚨\nI may be in danger. A hidden camera was detected.\nLocation: ${locStr}\nTime: ${new Date().toLocaleString()}`);
        window.open(`sms:${c.phone}?body=${msg}`, '_blank');
    });
}

// ===== LOCATION =====
function getLocation() {
    if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(pos => {
            state.lastLocation = pos.coords;
            addLog(`Location: ${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`, 'info');
        }, () => addLog('Location unavailable', 'warn'));
    }
}

// ===== EVIDENCE CAPTURE =====
function captureEvidence() {
    if (!state.scanning && !state.sosActive) { showToast('No Active Scan', 'Start scanning before capturing evidence.', 'warning'); return; }
    try {
        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = video.videoWidth || 640;
        tempCanvas.height = video.videoHeight || 480;
        const tmpCtx = tempCanvas.getContext('2d');
        tmpCtx.drawImage(video, 0, 0);
        // Draw overlay info
        tmpCtx.fillStyle = 'rgba(0,0,0,0.6)';
        tmpCtx.fillRect(0, tempCanvas.height - 60, tempCanvas.width, 60);
        tmpCtx.fillStyle = '#fff';
        tmpCtx.font = '14px Inter, sans-serif';
        tmpCtx.fillText(`SafeScan Evidence — ${new Date().toLocaleString()}`, 10, tempCanvas.height - 35);
        tmpCtx.fillText(`Threat: ${state.detectionStats.threat.toUpperCase()} | Confidence: ${state.detectionStats.confidence.toFixed(0)}%`, 10, tempCanvas.height - 15);

        const dataUrl = tempCanvas.toDataURL('image/png');
        const evidence = {
            id: Date.now(), image: dataUrl,
            timestamp: new Date().toISOString(),
            threat: state.detectionStats.threat, confidence: state.detectionStats.confidence,
            location: state.lastLocation ? `${state.lastLocation.latitude.toFixed(4)}, ${state.lastLocation.longitude.toFixed(4)}` : 'N/A'
        };
        state.evidence.push(evidence);
        try { localStorage.setItem('evidence', JSON.stringify(state.evidence)); } catch (e) { /* storage full */ }
        renderEvidence();
        showToast('Evidence Captured', 'Screenshot saved to evidence vault.', 'success');
        addLog('Evidence captured and saved', 'success');
    } catch (e) { showToast('Capture Failed', e.message, 'danger'); }
}

// ===== HISTORY =====
function saveScanToHistory() {
    const entry = {
        id: Date.now(), timestamp: new Date().toISOString(),
        threat: state.detectionStats.threat, confidence: state.detectionStats.confidence,
        reflections: state.detectionStats.reflections, objects: state.detectionStats.objects,
        location: state.lastLocation ? `${state.lastLocation.latitude.toFixed(4)}, ${state.lastLocation.longitude.toFixed(4)}` : 'N/A'
    };
    state.scanHistory.unshift(entry);
    if (state.scanHistory.length > 50) state.scanHistory = state.scanHistory.slice(0, 50);
    localStorage.setItem('scanHistory', JSON.stringify(state.scanHistory));
    renderHistory();
}

function renderHistory() {
    const list = $('historyList');
    $('totalScans').textContent = state.scanHistory.length;
    $('threatsDetected').textContent = state.scanHistory.filter(s => s.threat === 'danger').length;
    $('safeScans').textContent = state.scanHistory.filter(s => s.threat === 'safe').length;

    if (state.scanHistory.length === 0) {
        list.innerHTML = '<div class="empty-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="48" height="48"><path d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg><p>No scan history yet</p><span>Start scanning to build your history</span></div>';
        return;
    }
    list.innerHTML = state.scanHistory.map(s => {
        const d = new Date(s.timestamp);
        const isSafe = s.threat === 'safe';
        return `<div class="history-item">
            <div class="history-icon ${isSafe ? 'safe' : 'threat'}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${isSafe ?
                '<path d="M22 11.08V12a10 10 0 11-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>' :
                '<path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>'}</svg>
            </div>
            <div class="history-info">
                <div class="history-title">${isSafe ? 'Area Clear' : 'Threat Detected'} — ${Math.round(s.confidence)}%</div>
                <div class="history-meta">${d.toLocaleDateString()} ${d.toLocaleTimeString()} · ${s.location}</div>
            </div>
        </div>`;
    }).join('');
    $('clearHistoryBtn').onclick = () => { state.scanHistory = []; localStorage.removeItem('scanHistory'); renderHistory(); showToast('History Cleared', '', 'info'); };
}

// ===== CONTACTS =====
function initContacts() {
    $('contactForm').onsubmit = e => {
        e.preventDefault();
        const contact = {
            id: Date.now(), name: $('contactName').value, phone: $('contactPhone').value, relation: $('contactRelation').value
        };
        state.contacts.push(contact);
        localStorage.setItem('contacts', JSON.stringify(state.contacts));
        renderContacts();
        $('addContactModal').classList.remove('active');
        $('contactForm').reset();
        showToast('Contact Added', `${contact.name} added to emergency contacts.`, 'success');
    };
}

function renderContacts() {
    const list = $('contactsList');
    if (state.contacts.length === 0) {
        list.innerHTML = '<div class="empty-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="48" height="48"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4-4v2"/><circle cx="9" cy="7" r="4"/></svg><p>No emergency contacts</p><span>Add trusted contacts for SOS alerts</span></div>';
        return;
    }
    list.innerHTML = state.contacts.map(c => `<div class="contact-item">
        <div class="contact-avatar">${c.name.charAt(0).toUpperCase()}</div>
        <div class="contact-info"><div class="contact-name">${c.name}</div><div class="contact-phone">${c.phone}</div></div>
        <div class="contact-actions"><button class="btn-icon" onclick="deleteContact(${c.id})" title="Delete"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/></svg></button></div>
    </div>`).join('');
}

function deleteContact(id) {
    state.contacts = state.contacts.filter(c => c.id !== id);
    localStorage.setItem('contacts', JSON.stringify(state.contacts));
    renderContacts();
    showToast('Contact Removed', '', 'info');
}

// ===== EVIDENCE =====
function renderEvidence() {
    const grid = $('evidenceGrid');
    if (state.evidence.length === 0) {
        grid.innerHTML = '<div class="empty-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="48" height="48"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg><p>No evidence captured</p><span>Capture screenshots during scans</span></div>';
        return;
    }
    grid.innerHTML = state.evidence.map(e => {
        const d = new Date(e.timestamp);
        return `<div class="evidence-card" onclick="downloadEvidence('${e.id}')">
            <img src="${e.image}" alt="Evidence" loading="lazy">
            <div class="evidence-card-info">
                <div class="evidence-time">${d.toLocaleDateString()} ${d.toLocaleTimeString()}</div>
                <div class="evidence-label">${e.threat === 'danger' ? '⚠ Threat' : '✓ Clear'} — ${Math.round(e.confidence)}%</div>
            </div>
        </div>`;
    }).join('');
    $('exportEvidenceBtn').onclick = () => state.evidence.forEach(e => downloadEvidence(e.id));
}

function downloadEvidence(id) {
    const ev = state.evidence.find(e => e.id == id);
    if (!ev) return;
    const a = document.createElement('a');
    a.href = ev.image;
    a.download = `safescan_evidence_${id}.png`;
    a.click();
}

// ===== LOG =====
function addLog(msg, type = 'info') {
    const entries = $('logEntries');
    const now = new Date();
    const time = now.toTimeString().split(' ')[0];
    const div = document.createElement('div');
    div.className = `log-entry log-${type}`;
    div.innerHTML = `<span class="log-time">${time}</span><span class="log-msg">${msg}</span>`;
    entries.prepend(div);
    if (entries.children.length > 100) entries.lastChild.remove();
}

// ===== TOAST =====
function showToast(title, message, type = 'info') {
    const container = $('toastContainer');
    const icons = {
        success: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="M22 11.08V12a10 10 0 11-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
        warning: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
        danger: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
        info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>'
    };
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `<div class="toast-icon">${icons[type] || icons.info}</div><div><strong>${title}</strong>${message ? `<br><small style="opacity:0.7">${message}</small>` : ''}</div>`;
    container.appendChild(toast);
    setTimeout(() => { toast.classList.add('toast-exit'); setTimeout(() => toast.remove(), 300); }, 4000);
}

// ===== SERVICE WORKER (PWA) =====
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => { });
}
