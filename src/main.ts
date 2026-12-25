import "./style.css";
import { World } from "./scene.ts";
import { RaceAudio } from "./audio.ts";
import { Simulation, DT, LAPS, formatTime } from "./simulation.ts";
import type { Input, Mode, Vehicle } from "./simulation.ts";
import { samples, mapBounds, LENGTH, clamp, cornerSpeed } from "./track.ts";

const app = document.querySelector<HTMLDivElement>("#app")!;
const arrow = '<span aria-hidden="true">↗</span>';
const logo =
  '<span class="logo-mark" aria-hidden="true"><i></i><i></i><i></i></span><span class="logo-text">APEX<span>FORMULA</span></span>';
const mapPath =
  samples
    .filter((_, i) => i % 8 === 0)
    .map(
      (p, i) =>
        `${i ? "L" : "M"}${(((p.x - mapBounds.minX) / (mapBounds.maxX - mapBounds.minX)) * 220 + 10).toFixed(1)},${(((p.z - mapBounds.minZ) / (mapBounds.maxZ - mapBounds.minZ)) * 155 + 10).toFixed(1)}`,
    )
    .join(" ") + " Z";

app.innerHTML = `
  <section id="menu" class="menu" aria-label="主選單">
    <header class="menu-header"><a class="brand" href="./" aria-label="APEX FORMULA 主頁">${logo}</a><div class="header-middle"><span class="status-dot"></span> THE ART OF RACING</div><button class="text-button" id="help-menu">操作指南 <span>↗</span></button></header>
    <main class="hero">
      <div class="eyebrow"><span class="red-line"></span> TWO WHEELS. ONE RACING LINE.</div>
      <h1>CHASE<br>THE <em>APEX.</em></h1>
      <div class="hero-description"><span class="small-index">01 /</span><div><h2>追逐彎心，快過上一秒。</h2><p>感受每次煞車、每個彎角、每次超越。<br>你的發車位，已經準備好。</p></div></div>
      <div class="vehicle-picker" role="group" aria-label="車種類別"><button class="active" data-vehicle="motorcycle" aria-pressed="true"><span>NR–01</span> 電單車 <small>MOTO PROTOTYPE</small></button><button data-vehicle="formula" aria-pressed="false"><span>AF–07</span> 方程式 <small>FORMULA</small></button></div>
      <div class="mode-picker" role="group" aria-label="比賽模式"><button class="mode active" data-mode="race" aria-pressed="true"><span>01</span> 大獎賽 <small>GRAND PRIX</small></button><button class="mode" data-mode="practice" aria-pressed="false"><span>02</span> 計時練習 <small>TIME ATTACK</small></button></div>
      <button class="start-button" id="start"><span>準備發車 <small>LIGHTS OUT. LET’S RACE.</small></span>${arrow}</button>
      <div class="hero-hint"><span class="key">W</span><span class="key">A</span><span class="key">S</span><span class="key">D</span><span>駕駛</span><span class="hint-separator">/</span><span class="key wide">SPACE</span><span>煞車</span></div>
    </main>
    <aside class="circuit-caption"><span class="caption-cross">+</span><span>THE CIRCUIT COLLECTION</span><strong>SOLIS<span>GRAND PRIX CIRCUIT</span></strong><div><span class="status-dot"></span> 晴朗 · 乾地</div></aside>
    <div class="car-label"><span class="label-line"></span><span>NR–01 <small>NIGHT RIDER / MOTO PROTOTYPE</small></span></div>
    <footer class="circuit-strip"><div class="strip-title"><span class="section-number">01</span><div><span class="eyebrow">YOUR NEXT CHALLENGE</span><strong>索利斯賽道 <span>SOLIS CIRCUIT</span></strong></div></div><svg class="menu-map" viewBox="0 0 240 180" aria-label="索利斯賽道路線"><path d="${mapPath}"/></svg><div class="circuit-stat"><strong>${(LENGTH / 1000).toFixed(2)}<small> KM</small></strong><span>賽道長度</span></div><div class="circuit-stat"><strong>16</strong><span>連續彎角</span></div><div class="circuit-stat"><strong id="mode-stat">03<small> LAPS</small></strong><span id="mode-stat-label">短途大獎賽</span></div><div class="strip-record"><span>PERSONAL BEST</span><strong id="menu-best">—:——.———</strong></div></footer>
    <div class="menu-bottom"><span>PRECISION. PACE. PURE RACING.</span><button id="quality" class="text-button">畫質：高 <span>↗</span></button><span class="edition">ORIGINAL CIRCUIT SERIES / 001</span></div>
  </section>

  <section id="hud" class="hud" aria-label="比賽資訊" hidden>
    <header class="race-header"><div class="brand">${logo}</div><div class="race-session"><span class="status-dot"></span><span id="session-label">SOLIS / GRAND PRIX</span></div><div class="race-actions"><button id="camera" aria-label="切換駕駛鏡頭">視角 <kbd>C</kbd></button><button id="pause" aria-label="暫停比賽">暫停 <span>Ⅱ</span></button></div></header>
    <div class="leaderboard"><div class="board-label">LIVE CLASSIFICATION</div><ol id="standings"></ol></div>
    <div class="race-position"><span id="position-label">POSITION</span><div><strong id="position">01</strong><span id="position-total">/ 08</span></div><p>LAP <b id="lap">1</b><span id="lap-total"> / 3</span></p></div>
    <div class="timing"><div><span>CURRENT LAP</span><strong id="current-time">0:00.000</strong></div><div class="timing-secondary"><span>LAST <b id="last-time">—:——.———</b></span><span>BEST <b id="best-time">—:——.———</b></span></div><span id="invalid" hidden>此圈無效</span></div>
    <div class="map-card"><div><span>SOLIS CIRCUIT</span><span class="map-live">● LIVE</span></div><canvas id="minimap" width="480" height="360" aria-label="即時賽道位置"></canvas><span id="corner-hint">準備發車</span></div>
    <div class="telemetry"><div class="rev-lights" id="rev-lights">${"<i></i>".repeat(12)}</div><div class="speed-row"><div class="gear"><span>GEAR</span><strong id="gear">N</strong></div><div class="speed"><strong id="speed">000</strong><span>KM/H</span></div><div class="pedals"><div><span>T</span><i><b id="throttle-bar"></b></i></div><div><span>B</span><i><b id="brake-bar"></b></i></div></div></div><div class="telemetry-foot"><span id="vehicle-telemetry">NR–01 <b>NIGHT RIDER</b></span><span id="surface">TRACK / DRY</span></div></div>
    <div class="race-bottom-hint"><span><kbd>R</kbd> 返回賽道</span><span><kbd>ESC</kbd> 暫停</span></div>
    <div id="countdown" class="countdown" role="status" aria-live="polite"><span>準備發車</span><div>${"<i></i>".repeat(5)}</div><strong id="countdown-number">5</strong></div>
    <div id="toast" class="toast" role="status" aria-live="polite"></div>
    <div id="touch-controls" class="touch-controls" aria-label="觸控駕駛"><div class="touch-steering"><button data-input="left" aria-label="向左轉">‹</button><button data-input="right" aria-label="向右轉">›</button></div><div class="touch-pedals"><button data-input="brake" class="touch-brake" aria-label="煞車">BRAKE<span>煞車</span></button><button data-input="throttle" class="touch-throttle" aria-label="油門">THROTTLE<span>油門</span></button></div></div>
  </section>

  <section id="pause-panel" class="overlay" aria-label="比賽暫停" hidden><div class="panel pause-card"><div class="eyebrow">TAKE A BREATHER</div><h2>稍作停頓。<br><em>再追上去。</em></h2><p>比賽已暫停，準備好便繼續。</p><button class="start-button" id="resume">繼續比賽 ${arrow}</button><button class="secondary-button" id="restart">重新發車 ↻</button><button class="text-button" id="back-menu">返回主選單 ↗</button><div class="pause-tip">WASD 駕駛 · SPACE 煞車 · C 切換鏡頭</div></div></section>

  <section id="results" class="overlay" aria-label="比賽結果" hidden><div class="panel result-card"><div class="eyebrow">CHEQUERED FLAG / SOLIS GRAND PRIX</div><h2 id="result-title">衝過終點。</h2><p id="result-summary"></p><div class="result-stats"><div><span>總時間</span><strong id="result-time"></strong></div><div><span>最佳有效圈</span><strong id="result-best"></strong></div></div><ol id="result-list"></ol><button class="start-button" id="race-again">再戰一場 ${arrow}</button><button class="text-button" id="result-menu">返回主選單 ↗</button></div></section>

  <dialog id="help"><div class="help-heading"><span class="eyebrow">DRIVER’S BRIEFING</span><button id="close-help" aria-label="關閉操作指南">×</button></div><h2>先掌握節奏，<br>再挑戰極限。</h2><div class="help-keys"><span><kbd>W / ↑</kbd> 油門</span><span><kbd>S / ↓ / SPACE</kbd> 煞車</span><span><kbd>A D / ← →</kbd> 轉向</span><span><kbd>C</kbd> 切換視角</span><span><kbd>R</kbd> 返回賽道</span><span><kbd>ESC</kbd> 暫停／繼續</span></div><p>電單車模式：方向鍵控制壓車，低速自動協調轉把；入彎前煞車，出彎逐步補油。彎中重煞、砂石壓車或失控會跌車；關閉輔助後，後輪甩滑再突然收油亦可能觸發 high-side。採前後聯動煞車、自動換檔。方程式沿用原有操控。</p><p>超出賽道界線或復位後，該圈不計入最佳成績。電單車只有高速嚴重撞擊才觸發電影式起火／爆炸；一般跌車為滑行。大獎賽事故復位加 5 秒罰時；預設有 ABS、循跡及穩定輔助，可在主選單關閉。每圈須依序通過完整賽道；短途大獎賽共 3 圈，計時練習則可持續挑戰。</p><p class="help-foot">手機請橫向遊玩，左右轉向和油門／煞車可同時按住。</p></dialog>
  <div id="rotate" class="rotate-overlay"><span>↻</span><h2>橫置手機，準備發車。</h2><p>更闊的視野，更準確的走線。<br>比賽會暫停，轉回橫向後可繼續。</p></div>
  <div id="storage-note" class="storage-note" role="status" hidden>瀏覽器儲存不可用；仍可遊玩，本次紀錄不會跨頁保存。</div>
  <section id="crash-panel" class="crash-panel" aria-label="事故處理" hidden><span class="eyebrow">INCIDENT / RIDER DOWN</span><h2 id="crash-title">車手跌車</h2><p id="crash-detail">等待事故穩定…</p><button id="crash-recover" class="start-button">復位繼續 ↻</button><button id="crash-restart" class="secondary-button">重新開始</button></section>
  <section id="model-loading" class="model-loading" aria-label="賽車載入" aria-live="polite"><div class="loading-emblem">NR<span>01</span></div><span class="eyebrow">SOLIS MOTORSPORT / NR–01</span><h2 id="loading-title">準備你的賽車。</h2><p id="loading-detail">正在載入車模與材質…</p><div class="loading-track"><i></i></div><button id="retry-model" class="secondary-button" hidden>重新載入車模 ↻</button></section>
`;

const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
for (const id of ["pause-panel", "results"]) {
  $(id).setAttribute("role", "dialog");
  $(id).setAttribute("aria-modal", "true");
}
const recoverButton = document.createElement("button");
recoverButton.id = "recover";
recoverButton.textContent = "復位 ↺";
recoverButton.setAttribute("aria-label", "返回賽道");
$("pause").before(recoverButton);
const sound = new RaceAudio();
const soundMenu = document.createElement("button");
soundMenu.id = "sound-menu";
soundMenu.className = "text-button";
const soundRace = document.createElement("button");
soundRace.id = "sound-race";
$("quality").before(soundMenu);
$("pause").before(soundRace);
function updateSoundButtons() {
  for (const button of [soundMenu, soundRace]) {
    button.textContent =
      sound.status === "unavailable"
        ? "音效：未能載入"
        : `音效：${sound.enabled ? "開" : "關"}`;
    button.setAttribute("aria-label", sound.enabled ? "關閉音效" : "開啟音效");
    button.setAttribute("aria-pressed", String(sound.enabled));
    button.title =
      sound.status === "unavailable"
        ? "音效載入失敗，遊戲仍可繼續。"
        : "按鍵、起跑倒數、碰撞及完賽音效";
  }
}
sound.onChange = updateSoundButtons;
updateSoundButtons();
for (const button of [soundMenu, soundRace])
  button.onclick = () => {
    sound.setEnabled(!sound.enabled);
    void sound.unlock().then(() => sound.play("click", 0.5));
  };
document.addEventListener(
  "pointerdown",
  () => {
    void sound.unlock();
  },
  { capture: true, once: true },
);
document.addEventListener(
  "keydown",
  () => {
    void sound.unlock();
  },
  { capture: true, once: true },
);
app.addEventListener("click", (event) => {
  const button = (event.target as HTMLElement).closest("button");
  if (
    button &&
    !button.hasAttribute("data-input") &&
    button !== soundMenu &&
    button !== soundRace
  )
    void sound.unlock().then(() => {
      if (!document.hidden && sim.phase !== "paused") sound.play("click", 0.35);
    });
});
const sim = new Simulation();
sim.reset("race", "motorcycle");
sim.phase = "menu";
try {
  sim.assists = localStorage.getItem("apex-assists-v1") !== "off";
} catch {}
const assistsButton = document.createElement("button");
assistsButton.id = "assists";
assistsButton.className = "text-button";
$("quality").before(assistsButton);
function assistText() {
  assistsButton.textContent = `駕駛輔助：${sim.assists ? "開" : "關"}`;
  assistsButton.setAttribute("aria-pressed", String(sim.assists));
}
assistsButton.onclick = () => {
  sim.assists = !sim.assists;
  assistText();
  try {
    localStorage.setItem("apex-assists-v1", sim.assists ? "on" : "off");
  } catch {}
};
assistText();

let world: World;
let selectedMode: Mode = "race";
let selectedVehicle: Vehicle = "motorcycle";
let quality = "high";
let record: number | null = null;
let recordMode: Mode = "race";
let storageOK = true;
const keys = new Set<string>();
const pointers = new Map<number, string>();
let accumulator = 0,
  previous = 0,
  elapsed = 0,
  hudAccumulator = 0,
  lastPhase = "";
let lastToast = "";
let orientationBlocked = false;

function recordKey(mode: Mode, vehicle: Vehicle = selectedVehicle) {
  return vehicle === "formula"
    ? `apex-best-v1-${mode}`
    : `apex-best-motorcycle-v1-${mode}`;
}
function readRecord(mode: Mode) {
  try {
    const value = JSON.parse(localStorage.getItem(recordKey(mode)) ?? "null");
    return typeof value === "number" && Number.isFinite(value) && value > 10
      ? value
      : null;
  } catch {
    storageOK = false;
    return null;
  }
}
function saveRecord() {
  if (!sim.recordChanged) return;
  sim.recordChanged = false;
  record = sim.bestRecord;
  try {
    localStorage.setItem(
      recordKey(recordMode, sim.vehicle),
      JSON.stringify(record),
    );
  } catch {
    storageOK = false;
    $("storage-note").hidden = false;
  }
}
function refreshRecord() {
  record = readRecord(selectedMode);
  $("menu-best").textContent = formatTime(record);
  $("storage-note").hidden = storageOK;
}
try {
  quality =
    localStorage.getItem("apex-quality-v1") === "low"
      ? "low"
      : matchMedia("(pointer: coarse)").matches
        ? "low"
        : "high";
} catch {
  storageOK = false;
  quality = matchMedia("(pointer: coarse)").matches ? "low" : "high";
}
refreshRecord();

try {
  world = new World(document.querySelector<HTMLCanvasElement>("#world")!);
  world.setQuality(quality);
} catch (error) {
  app.innerHTML =
    '<section class="fatal"><h1>未能啟動 3D 畫面</h1><p>請使用支援 WebGL 2 的瀏覽器，並啟用硬件加速後重新載入。</p><button onclick="location.reload()">重新載入</button></section>';
  console.error(error);
  throw error;
}
function updateQualityText() {
  $("quality").innerHTML =
    `畫質：${quality === "high" ? "高" : "流暢"} <span>↗</span>`;
}
updateQualityText();
const input: Input = { throttle: 0, brake: 0, steer: 0 };
function clearInputs() {
  keys.clear();
  pointers.clear();
  input.throttle = 0;
  input.brake = 0;
  input.steer = 0;
  document
    .querySelectorAll(".pressed")
    .forEach((el) => el.classList.remove("pressed"));
}
function getInput() {
  const touch = [...pointers.values()];
  input.throttle =
    keys.has("KeyW") || keys.has("ArrowUp") || touch.includes("throttle")
      ? 1
      : 0;
  input.brake =
    keys.has("KeyS") ||
    keys.has("ArrowDown") ||
    keys.has("Space") ||
    touch.includes("brake")
      ? 1
      : 0;
  input.steer =
    (keys.has("KeyD") || keys.has("ArrowRight") || touch.includes("right")
      ? 1
      : 0) -
    (keys.has("KeyA") || keys.has("ArrowLeft") || touch.includes("left")
      ? 1
      : 0);
  return input;
}
function start() {
  $("crash-panel").hidden = true;
  if (world.assets.status !== "ready") return;
  clearInputs();
  sim.reset(selectedMode, selectedVehicle);
  world.effects.reset();
  recordMode = selectedMode;
  sim.bestRecord = readRecord(selectedMode);
  world.snapCamera();
  accumulator = 0;
  lastToast = "__reset__";
  document.activeElement instanceof HTMLElement &&
    document.activeElement.blur();
  updatePhase();
  checkOrientation();
  $("pause").focus({ preventScroll: true });
}
function menu() {
  $("crash-panel").hidden = true;
  clearInputs();
  sim.reset(selectedMode, selectedVehicle);
  sim.phase = "menu";
  world.cockpit = false;
  world.snapCamera();
  refreshRecord();
  updatePhase();
  $("start").focus({ preventScroll: true });
}
function pause() {
  clearInputs();
  sound.stop();
  sim.pause();
  updatePhase();
}
function resume() {
  if (orientationBlocked || document.hidden) return;
  clearInputs();
  sim.resume();
  accumulator = 0;
  updatePhase();
  $("pause").focus({ preventScroll: true });
}
function toggleCamera() {
  world.cockpit = !world.cockpit;
  world.snapCamera();
  $("camera").setAttribute(
    "aria-label",
    world.cockpit ? "切換至追車鏡頭" : "切換至駕駛艙視角",
  );
}
document.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((button) =>
  button.addEventListener("click", () => {
    selectedMode = button.dataset.mode as Mode;
    document.querySelectorAll("[data-mode]").forEach((el) => {
      const active = el === button;
      el.classList.toggle("active", active);
      el.setAttribute("aria-pressed", String(active));
    });
    $("mode-stat").innerHTML =
      selectedMode === "race"
        ? "03<small> LAPS</small>"
        : "∞<small> LAPS</small>";
    $("mode-stat-label").textContent =
      selectedMode === "race" ? "短途大獎賽" : "自由計時練習";
    $("start").innerHTML =
      `<span>${selectedMode === "race" ? "準備發車" : "開始計時"} <small>${selectedMode === "race" ? "LIGHTS OUT. LET’S RACE." : "FIND YOUR PERFECT LAP."}</small></span>${arrow}`;
    refreshRecord();
  }),
);
document
  .querySelectorAll<HTMLButtonElement>("[data-vehicle]")
  .forEach((button) => {
    button.onclick = () => {
      if (sim.phase !== "menu") return;
      selectedVehicle = button.dataset.vehicle as Vehicle;
      world.setVehicle(selectedVehicle);
      sim.reset(selectedMode, selectedVehicle);
      sim.phase = "menu";
      document
        .querySelectorAll<HTMLButtonElement>("[data-vehicle]")
        .forEach((el) => {
          const active = el === button;
          el.classList.toggle("active", active);
          el.setAttribute("aria-pressed", String(active));
        });
      const bike = selectedVehicle === "motorcycle";
      document.querySelector(".hero > .eyebrow")!.innerHTML =
        `<span class="red-line"></span> ${bike ? "TWO WHEELS. ONE RACING LINE." : "OPEN-WHEEL RACING EXPERIENCE"}`;
      document.querySelector(".car-label > span:last-child")!.innerHTML = bike
        ? "NR–01 <small>NIGHT RIDER / MOTO PROTOTYPE</small>"
        : "AF–07 <small>NIGHTFALL / CARBON SERIES</small>";
      $("vehicle-telemetry").innerHTML = bike
        ? "NR–01 <b>NIGHT RIDER</b>"
        : "AF–07 <b>NIGHTFALL</b>";
      refreshRecord();
      void loadModel();
    };
  });
$("start").onclick = start;
$("pause").onclick = pause;
$("resume").onclick = resume;
$("restart").onclick = start;
$("back-menu").onclick = menu;
$("result-menu").onclick = menu;
$("race-again").onclick = start;
$("camera").onclick = toggleCamera;
$("crash-recover").onclick = () => {
  sim.recover();
  clearInputs();
  world.snapCamera();
  $("crash-panel").hidden = true;
};
$("crash-restart").onclick = start;

recoverButton.onclick = () => {
  if (sim.phase === "racing") {
    clearInputs();
    sim.recover();
    world.snapCamera();
  }
};
$("quality").onclick = () => {
  quality = quality === "high" ? "low" : "high";
  world.setQuality(quality);
  updateQualityText();
  try {
    localStorage.setItem("apex-quality-v1", quality);
  } catch {
    storageOK = false;
    $("storage-note").hidden = false;
  }
};
const help = $<HTMLDialogElement>("help");
$("help-menu").onclick = () => help.showModal();
$("close-help").onclick = () => help.close();
help.addEventListener("click", (e) => {
  if (e.target === help) {
    const r = help.getBoundingClientRect();
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    )
      help.close();
  }
});

window.addEventListener("keydown", (e) => {
  if (help.open) return;
  if (
    e.key === "Tab" &&
    (sim.phase === "paused" || sim.phase === "finished" || sim.player.crashed)
  ) {
    const panel =
      sim.phase === "paused"
        ? $("pause-panel")
        : sim.player.crashed
          ? $("crash-panel")
          : $("results");
    const buttons = [...panel.querySelectorAll<HTMLButtonElement>("button")];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.shiftKey && index <= 0) {
      e.preventDefault();
      buttons.at(-1)!.focus();
    } else if (!e.shiftKey && index === buttons.length - 1) {
      e.preventDefault();
      buttons[0].focus();
    }
  }
  const driving = [
    "KeyW",
    "KeyA",
    "KeyS",
    "KeyD",
    "ArrowUp",
    "ArrowDown",
    "ArrowLeft",
    "ArrowRight",
    "Space",
  ];
  if (
    (sim.phase === "racing" || sim.phase === "countdown") &&
    driving.includes(e.code)
  ) {
    e.preventDefault();
    keys.add(e.code);
  }
  if (e.repeat) return;
  if (e.code === "Escape") {
    if (sim.phase === "paused") resume();
    else pause();
  }
  if (
    e.code === "KeyC" &&
    (sim.phase === "racing" || sim.phase === "countdown")
  )
    toggleCamera();
  if (e.code === "KeyR" && sim.phase === "racing") {
    clearInputs();
    sim.recover();
    world.snapCamera();
  }
});
window.addEventListener("keyup", (e) => keys.delete(e.code));
window.addEventListener("blur", pause);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) pause();
});
document
  .querySelectorAll<HTMLButtonElement>("[data-input]")
  .forEach((button) => {
    button.addEventListener("pointerdown", (e) => {
      if (sim.phase !== "racing" && sim.phase !== "countdown") return;
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, button.dataset.input!);
      button.classList.add("pressed");
    });
    const release = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (![...pointers.values()].includes(button.dataset.input!))
        button.classList.remove("pressed");
    };
    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", release);
    button.addEventListener("lostpointercapture", release);
  });
function checkOrientation() {
  orientationBlocked =
    matchMedia("(pointer: coarse)").matches && innerHeight > innerWidth;
  $("rotate").classList.toggle("visible", orientationBlocked);
  if (orientationBlocked) pause();
}
window.addEventListener("resize", () => {
  world.resize();
  checkOrientation();
});
document.querySelector("#world")!.addEventListener("webglcontextlost", () => {
  pause();
  $("storage-note").textContent = "3D 畫面暫時中斷，恢復後可繼續比賽。";
  $("storage-note").hidden = false;
});
document
  .querySelector("#world")!
  .addEventListener("webglcontextrestored", () => {
    $("storage-note").hidden = storageOK;
  });

function updatePhase() {
  const phase = sim.phase;
  if (phase === lastPhase) return;
  const previousPhase = lastPhase;
  lastPhase = phase;
  document.body.dataset.phase = phase;
  if (phase === "racing" && previousPhase !== "paused")
    document.body.classList.add("race-launched");
  if (phase === "menu" || phase === "countdown")
    document.body.classList.remove("race-launched");
  $("menu").hidden = phase !== "menu";
  $("hud").hidden = phase === "menu";
  $("pause-panel").hidden = phase !== "paused";
  $("results").hidden = phase !== "finished";
  $("hud").inert = phase === "paused" || phase === "finished";
  $("countdown").hidden = phase !== "countdown";
  $("session-label").textContent =
    `SOLIS / ${selectedVehicle === "motorcycle" ? "MOTO" : "FORMULA"} / ${selectedMode === "race" ? "GRAND PRIX" : "TIME ATTACK"}`;
  $("position-label").textContent =
    selectedMode === "race" ? "POSITION" : "PRACTICE";
  $("position-total").textContent = selectedMode === "race" ? "/ 08" : " / ∞";
  $("lap-total").textContent = selectedMode === "race" ? " / 3" : "";
  document
    .querySelector(".leaderboard")!
    .classList.toggle("practice", selectedMode === "practice");
  if (phase === "paused") $("resume").focus({ preventScroll: true });
  if (phase === "finished") {
    showResults();
    $("race-again").focus({ preventScroll: true });
  }
}
function showResults() {
  const standings = sim.standings();
  const place = standings.findIndex((d) => d.id === 0) + 1;
  $("result-title").textContent = place === 1 ? "屬於你的冠軍。" : "衝過終點。";
  $("result-summary").textContent =
    `P${place} / 8 · 索利斯大獎賽 · ${LAPS} 圈完成`;
  $("result-time").textContent = formatTime(sim.player.finishTime);
  $("result-summary").textContent +=
    ` · 原始時間 ${formatTime(sim.player.finishTime - sim.player.penalty)} · 罰時 ${sim.player.penalty}s`;

  $("result-best").textContent = formatTime(sim.player.best);
  $("result-list").innerHTML = standings
    .map(
      (d, i) =>
        `<li class="${d.id === 0 ? "you" : ""}"><span>${String(i + 1).padStart(2, "0")}</span><i style="background:#${d.color.toString(16).padStart(6, "0")}"></i><strong>${d.name}</strong><span>${d.finished ? formatTime(d.finishTime) : `第 ${Math.max(1, Math.min(d.laps, 3))} 圈 · 未完賽`}</span></li>`,
    )
    .join("");
}
function updateHUD() {
  const p = sim.player;
  const crashVisible = p.crashed && sim.phase === "racing";
  if (crashVisible && $("crash-panel").hidden) {
    $("crash-panel").hidden = false;
    clearInputs();
  }
  if (!crashVisible) $("crash-panel").hidden = true;
  const wait = Math.max(0, 1.5 - (sim.time - p.crashAt));
  $<HTMLButtonElement>("crash-recover").disabled = wait > 0;
  $("crash-detail").textContent =
    wait > 0
      ? "等待事故穩定…"
      : sim.mode === "race"
        ? "復位加 5 秒罰時，此圈不計最佳成績。"
        : "復位後可繼續，此圈不計最佳成績。";
  $("crash-recover").textContent =
    wait > 0 ? `稍候 ${wait.toFixed(1)}s` : "復位繼續 ↻";
  $("hud").inert =
    crashVisible || sim.phase === "paused" || sim.phase === "finished";
  $("crash-title").textContent =
    sim.vehicle === "motorcycle"
      ? p.incident === "low-side"
        ? "LOW-SIDE · 失去抓地"
        : p.incident === "high-side"
          ? "HIGH-SIDE · 甩尾跌車"
          : "撞擊跌車"
      : "車輛失去動力";
  const kph = Math.round(p.speed * 3.6);
  const gear =
    sim.vehicle === "motorcycle"
      ? p.speed < 0.5
        ? 0
        : Math.min(6, Math.floor(p.speed / 15) + 1)
      : p.speed < 0.5
        ? 0
        : p.speed < 15
          ? 1
          : p.speed < 27
            ? 2
            : p.speed < 39
              ? 3
              : p.speed < 50
                ? 4
                : p.speed < 61
                  ? 5
                  : p.speed < 72
                    ? 6
                    : p.speed < 82
                      ? 7
                      : 8;
  $("speed").textContent = String(kph).padStart(3, "0");
  $("gear").textContent = gear ? String(gear) : "N";
  $("lap").textContent = String(
    Math.max(1, Math.min(selectedMode === "race" ? 3 : Infinity, p.laps)),
  );
  $("current-time").textContent = formatTime(
    p.laps > 0 ? sim.time - p.lapStart : 0,
  );
  $("last-time").textContent = formatTime(p.lastLap);
  $("best-time").textContent = formatTime(sim.bestRecord);
  $("invalid").hidden = p.valid;
  $("surface").textContent =
    Math.abs(p.offset) > 12
      ? "GRAVEL / LOW GRIP"
      : Math.abs(p.offset) > 9
        ? "GRASS / LOW GRIP"
        : "TRACK / DRY";
  $("throttle-bar").style.height = `${input.throttle * 100}%`;
  $("brake-bar").style.height = `${input.brake * 100}%`;
  const rev =
    gear === 0
      ? 0
      : clamp(
          (p.speed -
            (sim.vehicle === "motorcycle"
              ? (gear - 1) * 15
              : ([0, 0, 15, 27, 39, 50, 61, 72, 82][gear] ?? 0))) /
            (sim.vehicle === "motorcycle" ? 15 : 12),
          0,
          1,
        );
  document
    .querySelectorAll("#rev-lights i")
    .forEach((el, i) => el.classList.toggle("lit", i < Math.ceil(rev * 12)));
  const standings = sim.standings();
  $("position").textContent =
    selectedMode === "race"
      ? String(standings.findIndex((d) => d.id === 0) + 1).padStart(2, "0")
      : "TT";
  $("standings").innerHTML = standings
    .map(
      (d, i) =>
        `<li class="${d.id === 0 ? "you" : ""}"><span>${i + 1}</span><i style="background:#${d.color.toString(16).padStart(6, "0")}"></i><strong>${d.name}</strong><span>${d.finished ? "FIN" : d.id === 0 ? "YOU" : `${Math.max(0, (standings[0].progress - d.progress) / Math.max(15, d.speed)).toFixed(1)}s`}</span></li>`,
    )
    .join("");
  const target =
    cornerSpeed(p.distance + 50) *
    3.6 *
    (sim.vehicle === "motorcycle" ? 0.75 : 1);
  $("corner-hint").textContent =
    sim.phase === "countdown"
      ? "等待起跑燈熄滅"
      : kph > target + 15
        ? "入彎前煞車 ↓"
        : Math.abs(p.offset) > 9
          ? "輕踩油門，回到賽道"
          : "看向出彎點 →";
  $("corner-hint").classList.toggle("braking", kph > target + 15);
  if (sim.phase === "countdown") {
    const count = Math.max(1, Math.ceil(sim.countdown));
    $("countdown-number").textContent = String(count);
    document
      .querySelectorAll("#countdown i")
      .forEach((el, i) => el.classList.toggle("on", i < 6 - count));
  }
  const message = sim.time < sim.messageUntil ? sim.message : "";
  if (message !== lastToast) {
    $("toast").textContent = message;
    $("toast").classList.toggle("visible", !!message);
    $("toast").classList.toggle("record-toast", message.includes("最佳"));
    lastToast = message;
  }
  if (p.crashed)
    $("surface").textContent =
      sim.vehicle === "motorcycle" ? "RIDER DOWN / 安全復位" : "POWER LOST";
  else if (sim.time < p.protectedUntil)
    $("surface").textContent = "GHOST / SAFE RETURN";
  else if (p.locked) $("surface").textContent = "LOCK-UP / 鎖胎";
  else if (Math.abs(p.lateralSpeed) > 2)
    $("surface").textContent = "SLIDING / 側滑";
  else if (p.damage > 0.2)
    $("surface").textContent =
      `${sim.vehicle === "motorcycle" ? "車身" : "前翼"}損耗 ${Math.round(p.damage * 100)}%`;
  drawMap();
  saveRecord();
}
const map = $<HTMLCanvasElement>("minimap"),
  ctx = map.getContext("2d")!;
function drawMap() {
  const w = 480,
    h = 360;
  ctx.clearRect(0, 0, w, h);
  const margin = 35,
    scale = Math.min(
      (w - margin * 2) / (mapBounds.maxX - mapBounds.minX),
      (h - margin * 2) / (mapBounds.maxZ - mapBounds.minZ),
    );
  const ox = (w - (mapBounds.maxX - mapBounds.minX) * scale) / 2,
    oy = (h - (mapBounds.maxZ - mapBounds.minZ) * scale) / 2;
  const point = (x: number, z: number) => [
    ox + (x - mapBounds.minX) * scale,
    oy + (z - mapBounds.minZ) * scale,
  ];
  ctx.beginPath();
  samples.forEach((p, i) => {
    const [x, y] = point(p.x, p.z);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.strokeStyle = "rgba(235,237,221,.22)";
  ctx.lineWidth = 13;
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.strokeStyle = "#e8e9d7";
  ctx.lineWidth = 3;
  ctx.stroke();
  for (const d of [...sim.drivers].reverse()) {
    const [x, y] = point(d.x, d.z);
    ctx.beginPath();
    ctx.arc(x, y, d.id === 0 ? 8 : 4.3, 0, Math.PI * 2);
    ctx.fillStyle = d.id === 0 ? "#f45335" : "#c7d5c2";
    ctx.fill();
    if (d.id === 0) {
      ctx.strokeStyle = "#fff6df";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  const [x, y] = point(samples[0].x, samples[0].z);
  ctx.fillStyle = "#fff6df";
  ctx.fillRect(x - 8, y - 2, 16, 4);
}

checkOrientation();
updatePhase();
async function loadModel() {
  $("menu").inert = true;
  $<HTMLButtonElement>("start").disabled = true;
  $("model-loading").hidden = false;
  $("retry-model").hidden = true;
  $("model-loading").classList.remove("load-error");
  $("loading-title").textContent =
    selectedVehicle === "motorcycle"
      ? "準備你的電單車。"
      : "準備你的方程式賽車。";
  document.querySelector(".loading-emblem")!.innerHTML =
    selectedVehicle === "motorcycle"
      ? "NR<span>01</span>"
      : "AF<span>07</span>";
  document.querySelector("#model-loading .eyebrow")!.textContent =
    `SOLIS MOTORSPORT / ${selectedVehicle === "motorcycle" ? "NR–01" : "AF–07"}`;
  $("loading-detail").textContent = "正在載入車模與材質…";
  try {
    if (world.assets.status !== "ready")
      await world.assets.load((progress) => {
        const percent = Math.round(progress * 100);
        $("loading-detail").textContent =
          percent < 99 ? `賽車載入中… ${percent}%` : "正在準備賽車…";
        const track = document.querySelector<HTMLElement>(".loading-track")!,
          bar = track.querySelector<HTMLElement>("i")!;
        track.setAttribute("role", "progressbar");
        track.setAttribute("aria-label", "車模載入進度");
        track.setAttribute("aria-valuenow", String(percent));
        track.setAttribute("aria-valuemin", "0");
        track.setAttribute("aria-valuemax", "100");
        bar.style.animation = "none";
        bar.style.transform = "none";
        bar.style.width = `${percent}%`;
      });
    world.syncCars(sim, 0, 0);
    $("model-loading").hidden = true;
    $("menu").inert = false;
    $<HTMLButtonElement>("start").disabled = false;
  } catch {
    $("loading-title").textContent = "未能載入賽車。";
    $("loading-detail").textContent = "請檢查網絡連線，然後重試。";
    $("retry-model").hidden = false;
    $("model-loading").classList.add("load-error");
    $("retry-model").focus();
  }
}
$("retry-model").onclick = () => {
  void loadModel();
};
void loadModel();
world.renderer.setAnimationLoop((milliseconds: number) => {
  const dt = Math.min(Math.max((milliseconds - previous) / 1000, 0), 0.1);
  previous = milliseconds;
  elapsed += dt;
  accumulator += dt;
  getInput();
  while (accumulator >= DT) {
    sim.step(input);
    accumulator -= DT;
  }
  updatePhase();
  sound.update(sim);
  world.update(sim, dt, elapsed);
  hudAccumulator += dt;
  if (hudAccumulator > 0.06 && sim.phase !== "menu") {
    updateHUD();
    hudAccumulator = 0;
  }
});

// Development-only access for real-browser inspection; omitted from production builds.
if (import.meta.env.DEV)
  Object.assign(window, {
    __apex: { sim, world, sound, start, menu, getInput },
  });
