// ---------- Typing effect in hero ----------
const phrases = ["My Homelab", "Homelab Tour", "10GbE Everything"];
let pi = 0, ci = 0;
function type(){
  const el = document.querySelector(".typing");
  const phrase = phrases[pi];
  el.textContent = phrase.slice(0, ci);
  if (ci++ < phrase.length) { setTimeout(type, 80); }
  else { pi = (pi + 1) % phrases.length; ci = 0; setTimeout(type, 2500); }
}
type();

// ---------- Scroll-reveal via IntersectionObserver ----------
const io = new IntersectionObserver(entries => {
  entries.forEach(e => { if (e.isIntersecting) e.target.classList.add("visible"); });
}, { threshold: 0.15 });
document.querySelectorAll(".reveal").forEach(el => io.observe(el));

// ---------- Card tilt on hover ----------
document.querySelectorAll("[data-tilt]").forEach(card => {
  card.addEventListener("mousemove", e => {
    const r = card.getBoundingClientRect();
    const rx = ((e.clientY - r.top) / r.height - .5) * -10;
    const ry = ((e.clientX - r.left) / r.width - .5) * 10;
    card.style.transform = `perspective(600px) rotateX(${rx}deg) rotateY(${ry}deg)`;
  });
  card.addEventListener("mouseleave", () => card.style.transform = "");
});

// ================= LIVE STATUS :: UPTIME KUMA INTEGRATION =================
// Data comes from Kuma's public status-page JSON endpoints:
//   <KUMA_URL>/api/status-page/<slug>              -> config + monitor list
//   <KUMA_URL>/api/status-page/heartbeat/<slug>    -> recent heartbeats per monitor
// No API key needed; the status page just has to be published in Kuma.
const KUMA = {
  url: "https://uptime.lakecraftmc.org",  // no trailing slash
  slug: "homelab",                // TODO: your Kuma status-page slug
  refreshMs: 60000                 // re-fetch every 60s for live updates
};

const STATUS_CLASS = { 0:"down", 1:"up", 2:"pending", 3:"maintenance" };
const SPARK_CLASS  = { 0:"s-down", 1:"s-up", 2:"s-pending", 3:"s-maintenance" };

async function loadKuma(){
  const note = document.getElementById("statusNote");
  const grid = document.getElementById("statusGrid");
  try{
    const [cfgRes, hbRes] = await Promise.all([
      fetch(`${KUMA.url}/api/status-page/${KUMA.slug}`),
      fetch(`${KUMA.url}/api/status-page/heartbeat/${KUMA.slug}`)
    ]);
    if(!cfgRes.ok || !hbRes.ok) throw new Error("Status page not published or slug wrong");
    const cfg = await cfgRes.json();
    const hb  = await hbRes.json();
    grid.innerHTML = "";
    const allMonitors = [];
    for(const group of (cfg.publicGroupList || [])){
      for(const m of (group.monitorList || [])){
        allMonitors.push(m);
        grid.appendChild(renderMonitorCard(m, hb.heartbeatList?.[m.id] || []));
      }
    }
    try { updateVitals(allMonitors, hb.heartbeatList || {}); }
    catch(e) { console.error("Vitals error:", e); }
    if(!grid.children.length) note.textContent = "No public monitors on this status page yet.";
    else note.textContent = `Live from Uptime Kuma \u00b7 refreshed ${new Date().toLocaleTimeString()} \u00b7 auto-updates every ${KUMA.refreshMs/1000}s`;
  }catch(err){
    const isNetwork = err instanceof TypeError;
    note.textContent = (isNetwork ? "Could not reach Uptime Kuma: " : "Render error: ") + err.message +
      (isNetwork ? " \u2014 check KUMA.url / slug in script.js (CORS must be allowed on the Kuma server)." : "");
  }
}

function renderMonitorCard(monitor, beats){
  // don't rely on API ordering — sort by time, take last 60, oldest -> newest
  const sorted = [...beats].sort((a,b) => a.time < b.time ? -1 : 1);
  const recent = sorted.slice(-60);
  const latest = recent[recent.length - 1] || { status: 2, msg: "Pending", ping: null };
  const cls    = STATUS_CLASS[latest.status] ?? "pending";
  const upPct  = recent.length ? (recent.filter(b => b.status === 1).length / recent.length * 100) : 0;
  const avgPing = (() => {
    const pings = recent.map(b => b.ping).filter(p => p != null);
    return pings.length ? Math.round(pings.reduce((a,b)=>a+b,0)/pings.length) : null;
  })();

  const card = document.createElement("article");
  card.className = "monitor-card reveal visible";
  card.innerHTML = `
    <div class="monitor-head">
      <span class="monitor-name">${escapeHtml(monitor.name)}</span>
      <span class="dot ${cls}" title="${cls}"></span>
    </div>
    <div class="monitor-msg">${escapeHtml(latest.msg || "")}</div>
    <div class="sparkline">${
      recent.map(b => `<span class="spark ${SPARK_CLASS[b.status] ?? "s-pending"}" style="height:${Math.round(Math.random()*40+60)}%"></span>`).join("")
    }</div>
    <div class="monitor-meta">
      <span>uptime <b>${upPct.toFixed(2)}%</b></span>
      <span>ping <b>${avgPing != null ? avgPing + " ms" : "\u2014"}</b></span>
    </div>`;
  return card;
}

function escapeHtml(s){ return String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }

// ---------- Vitals: derive numbers from the same Kuma data, animate counters ----------
// Heartbeat order is not officially guaranteed — always sort by time ourselves
const latestBeat = beats => beats.length ? [...beats].sort((a,b) => a.time < b.time ? -1 : 1)[beats.length-1] : null;

function updateVitals(monitors, heartbeatList){
  // Fleet uptime: % of all recent heartbeats that were UP (status 1)
  let totalBeats = 0, upBeats = 0;
  let onlineNow = 0, downNow = 0;
  const pings = [];
  for(const m of monitors){
    const beats = heartbeatList[m.id] || [];
    for(const b of beats){
      totalBeats++;
      if(b.status === 1) upBeats++;
      if(b.ping != null) pings.push(b.ping);
    }
    const newest = latestBeat(beats);
    if(newest && newest.status === 1) onlineNow++;
    else if(newest && newest.status === 0) downNow++; // only true "down" alerts the badge
    // pending (2) and maintenance (3) are intentionally not counted as degraded
  }

  setStat("vUptime", totalBeats ? upBeats / totalBeats * 100 : 0, 2);
  setStat("vOnline", onlineNow, 0);
  setStat("vPing", pings.length ? Math.round(pings.reduce((a,b)=>a+b,0)/pings.length) : 0, 0);
  setStat("vTotal", monitors.length, 0);

  // Badge: DEGRADED only when a monitor is actually DOWN.
  // Pending and maintenance states stay green (they're expected, not incidents).
  const badge = document.getElementById("vitalsBadge");
  if(badge){
    if(!monitors.length){
      badge.textContent = "NO DATA";
      badge.classList.toggle("badge-bad", false);
      badge.classList.toggle("badge-idle", true);
    }else{
      badge.textContent = downNow > 0 ? "DEGRADED" : "LIVE";
      badge.classList.toggle("badge-bad", downNow > 0);
      badge.classList.toggle("badge-idle", false);
    }
  }
}

// Count-up animation reused for every stat refresh (skips work when value is unchanged)
const lastVals = {};
function setStat(id, target, decimals){
  const el = document.getElementById(id);
  if(!el) return;
  const key = id + "_" + decimals;
  if(lastVals[key] === target.toFixed(decimals)) return; // skip needless animation
  lastVals[key] = target.toFixed(decimals);
  const start = parseFloat(el.textContent.replace(/[^0-9.]/g, "")) || 0;
  const t0 = performance.now(), dur = 1200;
  (function tick(now){
    const p = Math.min((now - t0) / dur, 1);
    const eased = 1 - Math.pow(1 - p, 3); // ease-out cubic
    el.textContent = (start + (target - start) * eased).toFixed(decimals);
    if(p < 1) requestAnimationFrame(tick); else el.textContent = target.toFixed(decimals);
  })(t0);
}

loadKuma();
setInterval(loadKuma, KUMA.refreshMs);

// ---------- Subtle particle background (connected dots) ----------
const canvas = document.getElementById("bg-canvas");
const ctx = canvas.getContext("2d");
let W, H, dots;
function resize(){ W = canvas.width = innerWidth; H = canvas.height = innerHeight;
  dots = Array.from({length: Math.floor(W / 25)}, () => ({
    x: Math.random()*W, y: Math.random()*H, vx:(Math.random()-.5)*.6, vy:(Math.random()-.5)*.6 }));
}
addEventListener("resize", resize); resize();
(function loop(){
  ctx.clearRect(0,0,W,H);
  dots.forEach(d => { d.x += d.vx; d.y += d.vy;
    if (d.x<0||d.x>W) d.vx*=-1; if (d.y<0||d.y>H) d.vy*=-1;
    ctx.fillStyle = "#38bdf855"; ctx.beginPath(); ctx.arc(d.x,d.y,1.6,0,7); ctx.fill();
  });
  // connect nearby dots like a network graph
  for (let i=0;i<dots.length;i++) for (let j=i+1;j<dots.length;j++){
    const dx=dots[i].x-dots[j].x, dy=dots[i].y-dots[j].y;
    if (dx*dx+dy*dy < 9000){ ctx.strokeStyle="#38bdf812"; ctx.beginPath();
      ctx.moveTo(dots[i].x,dots[i].y); ctx.lineTo(dots[j].x,dots[j].y); ctx.stroke(); }
  }
  requestAnimationFrame(loop);
})();
