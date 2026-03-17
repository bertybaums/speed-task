// ── Firebase config ──────────────────────────────────────────────────────────
const firebaseConfig = {
    apiKey: "AIzaSyAw_Tb_dmfVXRGy7L11-DkmVB7SbTjTG7w",
    authDomain: "thermo-c25ac.firebaseapp.com",
    projectId: "thermo-c25ac",
    storageBucket: "thermo-c25ac.firebasestorage.app",
    messagingSenderId: "318766288262",
    appId: "1:318766288262:web:dd1c0818d1b601f04db007",
};

// ── State ───────────────────────────────────────────────────────────────────

let sessionId = null;
let trialQueue = [];
let currentTrial = null;
let trialStartTime = null;
let completedCount = 0;
let sliderTouched = false;
let sliderMin = 0;
let sliderMax = 200;
let db = null;

// ── Firebase init ───────────────────────────────────────────────────────────

function initFirebase() {
    if (typeof firebase === "undefined") {
        console.warn("Firebase SDK not loaded — running in offline mode");
        return;
    }
    firebase.initializeApp(firebaseConfig);
    db = firebase.firestore();
}

// ── Session ID ──────────────────────────────────────────────────────────────

function getSessionId() {
    let id = localStorage.getItem("speed_session_id");
    if (!id) {
        id = "s_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
        localStorage.setItem("speed_session_id", id);
    }
    return id;
}

// ── Trial queue ─────────────────────────────────────────────────────────────

function shuffleArray(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

function buildQueue() {
    trialQueue = shuffleArray([...TRIALS]);
}

function nextTrial() {
    if (trialQueue.length === 0) {
        buildQueue();
    }
    return trialQueue.pop();
}

// ── Context display names ───────────────────────────────────────────────────

const CONTEXT_DISPLAY = {
    "residential": "Residential street",
    "highway": "Highway",
    "open_road": "Open road",
    "racetrack": "Racetrack",
};

// ── Scale rendering ─────────────────────────────────────────────────────────

function renderScale(x, y, z) {
    const vals = [x, y, z];
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const range = hi - lo;

    const pad = Math.max(range * 0.1, 2);
    const scaleLo = lo - pad;
    const scaleHi = hi + pad;
    const scaleRange = scaleHi - scaleLo;

    const container = document.getElementById("scale-container");
    container.querySelectorAll(".scale-marker").forEach(el => el.remove());

    const markers = [
        { val: x, label: `${x} mph`, cls: "marker-x" },
        { val: y, label: `${y} mph`, cls: "marker-y" },
        { val: z, label: `${z} mph`, cls: "marker-z" },
    ];

    markers.forEach(m => {
        const pct = ((m.val - scaleLo) / scaleRange) * 100;
        const div = document.createElement("div");
        div.className = `scale-marker ${m.cls}`;
        div.style.left = `${pct}%`;
        div.innerHTML = `<div class="marker-dot"></div><div class="marker-label">${m.label}</div>`;
        container.appendChild(div);
    });

    // Tick marks
    const ticksEl = document.getElementById("scale-ticks");
    ticksEl.innerHTML = "";
    const step = niceStep(scaleRange);
    let tickVal = Math.ceil(scaleLo / step) * step;
    while (tickVal <= scaleHi) {
        const pct = ((tickVal - scaleLo) / scaleRange) * 100;
        if (pct >= 0 && pct <= 100) {
            const tick = document.createElement("div");
            tick.className = "tick";
            tick.style.left = `${pct}%`;
            ticksEl.appendChild(tick);

            const label = document.createElement("div");
            label.className = "tick-label";
            label.style.left = `${pct}%`;
            label.textContent = tickVal;
            ticksEl.appendChild(label);
        }
        tickVal += step;
    }

    // Slider range
    const sliderPad = Math.max(range * 0.3, 4);
    sliderMin = Math.round((lo - sliderPad) * 2) / 2;
    sliderMax = Math.round((hi + sliderPad) * 2) / 2;

    const slider = document.getElementById("slider");
    slider.min = sliderMin;
    slider.max = sliderMax;
    slider.step = 0.5;
    slider.value = (x + y) / 2;

    document.getElementById("slider-min").textContent = `${sliderMin} mph`;
    document.getElementById("slider-max").textContent = `${sliderMax} mph`;
}

function niceStep(range) {
    if (range <= 10) return 2;
    if (range <= 30) return 5;
    if (range <= 80) return 10;
    if (range <= 200) return 20;
    return 50;
}

// ── UI updates ──────────────────────────────────────────────────────────────

function updateEstimate(val) {
    document.getElementById("estimate-display").textContent =
        `${parseFloat(val).toFixed(1)} mph`;
    if (!sliderTouched) {
        sliderTouched = true;
        document.getElementById("submit-btn").disabled = false;
    }
}

function showTrial(trial) {
    currentTrial = trial;
    trialStartTime = Date.now();
    sliderTouched = false;

    document.getElementById("context-label").textContent =
        CONTEXT_DISPLAY[trial.condition] || trial.condition;

    document.getElementById("prompt-text").innerHTML =
        `Three radar guns measure a car <strong>${trial.context}</strong> at
         <strong>${trial.x} mph</strong>,
         <strong>${trial.y} mph</strong>, and
         <strong>${trial.z} mph</strong>.
         What is the car's actual speed?`;

    renderScale(trial.x, trial.y, trial.z);

    document.getElementById("estimate-display").textContent = "--";
    document.getElementById("submit-btn").disabled = true;
    document.getElementById("feedback").textContent = "";

    document.getElementById("progress").textContent =
        `Completed: ${completedCount}`;
}

// ── Submit ───────────────────────────────────────────────────────────────────

function submitAnswer() {
    const estimate = parseFloat(document.getElementById("slider").value);
    const responseMs = Date.now() - trialStartTime;

    const record = {
        session_id: sessionId,
        x: currentTrial.x,
        y: currentTrial.y,
        z: currentTrial.z,
        condition: currentTrial.condition,
        context: currentTrial.context,
        estimate: estimate,
        response_ms: responseMs,
        timestamp: new Date().toISOString(),
    };

    if (db) {
        db.collection("speed_responses").add(record).catch(err => {
            console.error("Firebase write error:", err);
        });
    } else {
        console.log("Response (offline):", record);
    }

    completedCount++;

    document.getElementById("feedback").textContent = "Saved!";

    setTimeout(() => {
        showTrial(nextTrial());
    }, 400);
}

// ── Flow control ────────────────────────────────────────────────────────────

function startTask() {
    sessionId = getSessionId();
    buildQueue();

    document.getElementById("welcome").style.display = "none";
    document.getElementById("task").style.display = "block";

    showTrial(nextTrial());
}

function continueTask() {
    document.getElementById("done").style.display = "none";
    document.getElementById("task").style.display = "block";
    buildQueue();
    showTrial(nextTrial());
}

// ── Init ────────────────────────────────────────────────────────────────────

initFirebase();
