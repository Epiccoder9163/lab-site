// ================= UPDATE LOG :: GITHUB COMMIT FEED =================
// Public GitHub repos expose commit history through the REST API -- no auth needed:
//   https://api.github.com/repos/<owner>/<repo>/commits
// GitHub sends Access-Control-Allow-Origin: * on every api.github.com response,
// so unlike the Kuma integration this needs NO CORS config or proxy at all.
// Unauthenticated rate limit is 60 req/hour per IP -- generous for a personal site.
const GITHUB = {
  owner: "epiccoder9163",   // TODO: your GitHub username/org
  repo:  "lab-site",  // TODO: your repo name (the one hosting this website)
  branch: "",             // e.g. "main" -- blank = default branch
  path: "",               // e.g. "site/" to show only commits touching a folder
  perPage: 30             // commits per fetch (max 100)
};

// ---------- Typing effect for the page title ----------
(() => {
  const el = document.querySelector(".typing"), phrase = "Update Log";
  let i = 0;
  (function type(){ el.textContent = phrase.slice(0, i++); if(i <= phrase.length) setTimeout(type, 70); })();
})();

// ---------- Subtle particle background (same recipe as the main site) ----------
const canvas = document.getElementById("bg-canvas"), ctx = canvas.getContext("2d");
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
  for (let i=0;i<dots.length;i++) for (let j=i+1;j<dots.length;j++){
    const dx=dots[i].x-dots[j].x, dy=dots[i].y-dots[j].y;
    if (dx*dx+dy*dy < 9000){ ctx.strokeStyle="#38bdf812"; ctx.beginPath();
      ctx.moveTo(dots[i].x,dots[i].y); ctx.lineTo(dots[j].x,dots[j].y); ctx.stroke(); }
  }
  requestAnimationFrame(loop);
})();

// ---------- Scroll-reveal for dynamically added entries ----------
const io = new IntersectionObserver(entries => {
  entries.forEach(e => { if (e.isIntersecting) e.target.classList.add("visible"); });
}, { threshold: 0.15 });
document.querySelectorAll(".reveal").forEach(el => io.observe(el));

// ---------- Conventional-commit parsing: "feat(rack): add node" -> tag + text ----------
const TAGS = {
  feat:["feature","tag-feat"], fix:["fix","tag-fix"], docs:["docs","tag-docs"],
  style:["style","tag-style"], perf:["perf","tag-perf"], refactor:["refactor","tag-chore"],
  chore:["chore","tag-chore"], test:["test","tag-test"], ci:["ci","tag-ci"], revert:["revert","tag-fix"]
};
function parseSubject(msg){
  const first = String(msg || "").split("\n")[0].trim();
  const m = first.match(/^(\w+)(\(([^)]+)\))?(!)?:\s*(.+)$/);
  if (m && TAGS[m[1].toLowerCase()]){
    const [tag, cls] = TAGS[m[1].toLowerCase()];
    return { tag: tag + (m[3] ? "(" + m[3] + ")" : ""), cls, text: m[5], breaking: !!m[4] };
  }
  return { tag: null, cls: "", text: first, breaking: false };
}

// ---------- Day grouping labels ----------
function dayLabel(dateStr){
  const d = new Date(dateStr), now = new Date();
  const midnight = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((midnight(now) - midnight(d)) / 86400000);
  if (diff <= 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
}

function relTime(dateStr){
  const s = (Date.now() - new Date(dateStr).getTime()) / 1000;
  if (!isFinite(s)) return "";
  if (s < 60)   return "just now";
  if (s < 3600) return Math.floor(s/60) + "m ago";
  if (s < 86400) return Math.floor(s/3600) + "h ago";
  const d = Math.floor(s/86400);
  return d === 1 ? "yesterday" : d + "d ago";
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

// ---------- Fetch + render ----------
let page = 1, loadedPages = 0, lastDay = null, total = 0;
const timeline = document.getElementById("timeline");
const note = document.getElementById("logNote");
const badge = document.getElementById("logBadge");
const moreBtn = document.getElementById("loadMore");

async function loadPage(){
  try{
    let url = `https://api.github.com/repos/${GITHUB.owner}/${GITHUB.repo}/commits?per_page=${GITHUB.perPage}&page=${page}`;
    if (GITHUB.branch) url += `&sha=${encodeURIComponent(GITHUB.branch)}`;
    if (GITHUB.path)   url += `&path=${encodeURIComponent(GITHUB.path)}`;

    const res = await fetch(url, { headers: { "Accept": "application/vnd.github+json" } });

    // Friendly handling for the two expected failure modes
    if (res.status === 403 || res.status === 429){
      throw new Error("GitHub API rate limit reached -- try again in an hour (60 req/hr unauthenticated)");
    }
    if (res.status === 404) throw new Error(`Repo ${GITHUB.owner}/${GITHUB.repo} not found or private`);
    if (!res.ok) throw new Error(`GitHub API error: HTTP ${res.status}`);

    const commits = await res.json();
    loadedPages++;

    if (loadedPages === 1 && !commits.length){
      badge.textContent = "EMPTY"; badge.classList.add("badge-idle");
      note.textContent = "This repository has no commits yet.";
      return;
    }

    lastDay = null; // each page starts its own day grouping
    for (const c of commits){ if (c.commit && c.commit.message != null) appendCommit(c); }
    total += commits.length;

    moreBtn.style.display = "";
    badge.textContent = `${total} commit${total === 1 ? "" : "s"}`;
    note.textContent = `Pulled live from api.github.com · loaded ${new Date().toLocaleTimeString()}`;
  } catch (err){
    const isNetwork = err instanceof TypeError;
    badge.textContent = isNetwork ? "OFFLINE" : "ERROR";
    badge.classList.add("badge-idle");
    note.textContent = (isNetwork ? "Could not reach api.github.com: " : "Update log error: ") + err.message +
      (isNetwork ? " -- check GITHUB.owner/repo in updates.js (the repo must be public)." : "");
    console.error("update-log:", err);
  }
}

// Group entries under day headers as commits stream in (GitHub returns newest-first)
function buildGroupHeader(dateStr){
  const label = dayLabel(dateStr);
  if (label === lastDay) return;
  lastDay = label;
  const h = document.createElement("h3");
  h.className = "day-header reveal";
  h.innerHTML = `<span class="day-dot"></span>${esc(label)}`;
  timeline.appendChild(h);
  io.observe(h);
}

function appendCommit(c){
  const dateStr = (c.commit && (c.commit.committer?.date || c.commit.author?.date)) || new Date().toISOString();
  buildGroupHeader(dateStr);

  const { tag, cls, text, breaking } = parseSubject(c.commit.message);
  const author = (c.author && c.author.login) || (c.commit.author && c.commit.author.name) || "unknown";
  const sha = String(c.sha || "").slice(0, 7);

  const item = document.createElement("article");
  item.className = "commit reveal";
  item.innerHTML = `
    <div class="commit-head">
      ${tag ? `<span class="tag ${cls}${breaking ? " tag-breaking" : ""}">${esc(tag)}</span>` : ""}
      <span class="commit-text">${esc(text)}</span>
    </div>
    <div class="commit-meta">
      <a href="${c.html_url ? esc(c.html_url) : "#"}" target="_blank" rel="noopener">#${sha}</a>
      <span>${esc(author)}</span>
      <span title="${esc(dateStr)}">${relTime(dateStr)}</span>
    </div>`;
  timeline.appendChild(item);
  io.observe(item);
}

moreBtn.addEventListener("click", () => { page++; loadPage(); });
loadPage();
