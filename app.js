/* מועדון פיקלבול כפר הרואה – דירוג DUPR (Vanilla JS, no build step) */
(function () {
  "use strict";

  const DATA_URL = "./dupr-data.json";
  const MONTHS_HE = {
    "01": "ינואר", "02": "פברואר", "03": "מרץ", "04": "אפריל", "05": "מאי", "06": "יוני",
    "07": "יולי", "08": "אוגוסט", "09": "ספטמבר", "10": "אוקטובר", "11": "נובמבר", "12": "דצמבר"
  };
  const WEEKDAYS_HE = ["יום א׳", "יום ב׳", "יום ג׳", "יום ד׳", "יום ה׳", "יום ו׳", "שבת"];
  const SERIES_COLORS = ["#0f5132", "#eab308", "#2563eb", "#dc2626", "#7c3aed", "#0891b2", "#ea580c", "#4d7c0f"];

  const state = {
    data: null,
    members: [],
    byName: new Map(),
    matches: [],      // newest first, with _idx
    stats: new Map(), // hebrewName -> {w,l,games,impact,history:[{match, impact, cum}]}
    filterPlayer: "",
    filterMonth: "",
    trendPlayer: "",
    hiddenSeries: new Set(),
    tab: "standings"
  };

  const $ = (sel) => document.querySelector(sel);
  const esc = (s) => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

  function fmtDate(iso) {
    const [y, m, d] = String(iso).split("-");
    return d + "." + m + "." + y;
  }
  function weekday(iso) {
    const [y, m, d] = String(iso).split("-").map(Number);
    return WEEKDAYS_HE[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  }
  function monthKey(iso) { return String(iso).slice(0, 7); }
  function monthLabel(key) {
    const [y, m] = key.split("-");
    return (MONTHS_HE[m] || m) + " " + y;
  }
  function signed(v) {
    const n = Number(v) || 0;
    if (Math.abs(n) < 0.0005) return "0.000";
    return (n > 0 ? "+" : "−") + Math.abs(n).toFixed(3);
  }
  function impactClass(v) {
    const n = Number(v) || 0;
    if (Math.abs(n) < 0.0005) return "neu";
    return n > 0 ? "pos" : "neg";
  }
  function impactPill(v) {
    return '<span class="impact ' + impactClass(v) + '">' + signed(v) + "</span>";
  }
  function rating3(v) {
    return v == null || v === "" || isNaN(Number(v)) ? "—" : Number(v).toFixed(3);
  }
  function hebName(n) {
    const m = state.byName.get(n);
    return m ? m.hebrewName : n;
  }

  /* ---------- Data prep ---------- */
  function prepare(data) {
    state.data = data;
    state.members = (data.members || []).map((m) => Object.assign({}, m, {
      hebrewName: m.hebrewName || m.name
    }));
    state.byName = new Map();
    state.members.forEach((m) => {
      state.byName.set(m.hebrewName, m);
      if (m.name) state.byName.set(m.name, m);
    });

    const raw = (data.matches || []).map((m, i) => Object.assign({}, m, { _order: i }));
    // newest first: by date desc, then original order
    state.matches = raw.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a._order - b._order));

    state.stats = new Map();
    state.members.forEach((m) => state.stats.set(m.hebrewName, { w: 0, l: 0, games: 0, impact: 0, history: [] }));
    const chrono = raw.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b._order - a._order));
    chrono.forEach((m) => {
      const winners = (m.winners || []).map(hebName);
      const losers = (m.losers || []).map(hebName);
      const impacts = m.impacts || {};
      const impactOf = (orig, heb) => {
        if (orig in impacts) return Number(impacts[orig]);
        if (heb in impacts) return Number(impacts[heb]);
        return null;
      };
      winners.forEach((n, i) => addGame(n, true, impactOf(m.winners[i], n), m, losers, winners));
      losers.forEach((n, i) => addGame(n, false, impactOf(m.losers[i], n), m, winners, losers));
    });
  }

  function addGame(name, won, impact, match, opponents, partners) {
    if (!state.stats.has(name)) state.stats.set(name, { w: 0, l: 0, games: 0, impact: 0, history: [] });
    const s = state.stats.get(name);
    s.games++;
    if (won) s.w++; else s.l++;
    const imp = impact == null ? 0 : impact;
    s.impact += imp;
    s.history.push({
      match, won, impact: imp, cum: s.impact, date: match.date,
      opponents: opponents.slice(), partner: partners.filter((p) => p !== name)[0] || ""
    });
  }

  function rankedMembers() {
    return state.members.slice().sort((a, b) => (Number(b.doubles) || 0) - (Number(a.doubles) || 0));
  }
  function activePlayers() {
    return state.members
      .filter((m) => state.stats.get(m.hebrewName).games > 0)
      .sort((a, b) => state.stats.get(b.hebrewName).games - state.stats.get(a.hebrewName).games);
  }

  /* ---------- Tabs ---------- */
  function showTab(tab, opts) {
    state.tab = tab;
    document.querySelectorAll(".tab").forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    ["standings", "matches", "trends"].forEach((t) => {
      $("#panel-" + t).hidden = t !== tab;
    });
    if (tab === "trends") renderCharts();
    if (!(opts && opts.keepScroll)) window.scrollTo({ top: 0, behavior: "smooth" });
    try { history.replaceState(null, "", "#" + tab); } catch (e) { /* ignore */ }
  }

  /* ---------- Standings ---------- */
  function renderKpis() {
    const d = state.data;
    const upd = d.updatedAt ? fmtDate(String(d.updatedAt).slice(0, 10)) : "—";
    const items = [
      { v: state.members.length, l: "שחקנים במועדון", a: false },
      { v: state.matches.length, l: "משחקים בתקופה", a: true },
      { v: upd, l: "עדכון אחרון", a: false },
      { v: d.period || "—", l: "תקופה", a: true, small: true }
    ];
    $("#kpi-strip").innerHTML = items.map((k) =>
      '<div class="kpi' + (k.a ? " accent" : "") + '"><div class="kpi-value"' +
      (k.small ? ' style="font-size:1.05rem;padding-top:.25rem"' : "") + ">" + esc(k.v) +
      '</div><div class="kpi-label">' + esc(k.l) + "</div></div>"
    ).join("");
    $("#footer-updated").textContent = "עדכון אחרון: " + upd + " · " + (d.period || "");
    if (d.clubName) $("#club-title").textContent = d.clubName;
  }

  function relClass(r) {
    const n = Number(r) || 0;
    return n >= 70 ? "rel-high" : n >= 40 ? "rel-mid" : "rel-low";
  }

  function renderStandings() {
    const list = rankedMembers();
    $("#standings-list").innerHTML = list.map((m, i) => {
      const s = state.stats.get(m.hebrewName);
      const rankCls = i === 0 ? " gold" : i === 1 ? " silver" : i === 2 ? " bronze" : "";
      const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : String(i + 1);
      const played = s.games > 0;
      const winPct = played ? Math.round((s.w / s.games) * 100) + "%" : "—";
      const record = played ? "<bdi>" + s.w + "–" + s.l + "</bdi>" : "—";
      const singles = m.singles != null && m.singles !== "" ?
        '<span class="badge singles">יחידים ' + rating3(m.singles) + "</span>" : "";
      return '<button type="button" class="player-card' + (i < 3 ? " top" : "") + '" data-player="' + esc(m.hebrewName) +
        '" aria-label="' + esc(m.hebrewName) + ' – הצגת משחקים">' +
        '<span class="rank' + rankCls + '" aria-hidden="true">' + medal + "</span>" +
        '<span class="pc-main"><span class="pc-name">' + esc(m.hebrewName) + "</span>" +
        '<span class="pc-badges"><span class="badge ' + relClass(m.reliability) + '">אמינות ' + esc(m.reliability) + "%</span>" +
        singles + "</span></span>" +
        '<span class="pc-rating"><span class="num">' + rating3(m.doubles) + '</span><br><span class="lbl">DUPR זוגות</span></span>' +
        '<span class="pc-stats">' +
        '<span class="stat' + (played ? "" : " muted-stat") + '"><span class="v">' + record + '</span><br><span class="k">ניצחונות–הפסדים</span></span>' +
        '<span class="stat' + (played ? "" : " muted-stat") + '"><span class="v">' + winPct + '</span><br><span class="k">אחוז ניצחון' + (played ? " (" + s.games + ")" : "") + "</span></span>" +
        '<span class="stat' + (played ? "" : " muted-stat") + '"><span class="v">' + (played ? impactPill(s.impact) : "—") + '</span><br><span class="k">שינוי דירוג בתקופה</span></span>' +
        "</span></button>";
    }).join("");
  }

  /* ---------- Matches ---------- */
  function setupFilters() {
    const active = activePlayers();
    $("#player-chips").innerHTML = '<button type="button" class="chip" data-chip="">הכל</button>' +
      active.map((m) => '<button type="button" class="chip" data-chip="' + esc(m.hebrewName) + '">' +
        esc(m.hebrewName) + " <small>(" + state.stats.get(m.hebrewName).games + ")</small></button>").join("");

    const ranked = rankedMembers();
    $("#player-select").innerHTML = '<option value="">כל השחקנים</option>' +
      ranked.map((m) => '<option value="' + esc(m.hebrewName) + '">' + esc(m.hebrewName) +
        (state.stats.get(m.hebrewName).games ? "" : " (ללא משחקים בתקופה)") + "</option>").join("");

    const months = Array.from(new Set(state.matches.map((m) => monthKey(m.date)))).sort().reverse();
    $("#month-select").innerHTML = '<option value="">כל החודשים</option>' +
      months.map((k) => '<option value="' + k + '">' + esc(monthLabel(k)) + "</option>").join("");

    $("#trend-player-select").innerHTML = active.map((m) =>
      '<option value="' + esc(m.hebrewName) + '">' + esc(m.hebrewName) + "</option>").join("");
    const preferred = active.find((m) => m.hebrewName === "עידו יבנאי") || active[0];
    state.trendPlayer = preferred ? preferred.hebrewName : "";
    $("#trend-player-select").value = state.trendPlayer;
  }

  function matchHasPlayer(m, name) {
    return [...(m.winners || []), ...(m.losers || [])].map(hebName).includes(name);
  }

  function getImpact(m, origName) {
    const imp = m.impacts || {};
    if (origName in imp) return Number(imp[origName]);
    const h = hebName(origName);
    if (h in imp) return Number(imp[h]);
    return null;
  }

  function teamHtml(m, side, won) {
    const players = m[side] || [];
    return '<div class="team ' + (won ? "win" : "lose") + '">' +
      '<div class="team-title">' + (won ? "<span aria-hidden=\"true\">🏆</span> זוג מנצח" : "<span aria-hidden=\"true\">◦</span> זוג מפסיד") + "</div>" +
      '<div class="team-players">' + players.map((p) => {
        const n = hebName(p);
        const imp = getImpact(m, p);
        const hl = state.filterPlayer && n === state.filterPlayer ? " highlight" : "";
        return '<div class="tp' + hl + '"><span class="tp-name">' + esc(n) + "</span>" +
          (imp == null ? '<span class="impact neu">—</span>' : impactPill(imp)) + "</div>";
      }).join("") + "</div></div>";
  }

  function scoreHtml(m) {
    const ws = m.winnerScores || [], ls = m.loserScores || [];
    const games = ws.map((w, i) => '<span class="game">' + esc(w) + '<span class="l">–' + esc(ls[i] != null ? ls[i] : "?") + "</span></span>").join("");
    return '<div class="mc-score"><span class="score-label">תוצאה</span><span class="games">' + games + "</span></div>";
  }

  function renderMatches() {
    const fp = state.filterPlayer, fm = state.filterMonth;
    const list = state.matches.filter((m) => (!fp || matchHasPlayer(m, fp)) && (!fm || monthKey(m.date) === fm));

    $("#matches-list").innerHTML = list.length ? list.map((m) =>
      '<article class="match-card" data-match-id="' + esc(m.matchId) + '">' +
      '<div class="mc-head"><span class="mc-date">' + fmtDate(m.date) + "<small>" + weekday(m.date) + "</small></span>" +
      '<span class="mc-id" title="מזהה משחק">#' + esc(m.matchId) + "</span></div>" +
      '<div class="mc-body">' + teamHtml(m, "winners", true) + scoreHtml(m) + teamHtml(m, "losers", false) + "</div></article>"
    ).join("") : '<div class="empty">לא נמצאו משחקים עבור הסינון שנבחר.</div>';

    $("#match-counter").textContent = "מוצגים " + list.length + " מתוך " + state.matches.length + " משחקים";

    // chips / selects sync
    document.querySelectorAll("#player-chips .chip").forEach((c) => c.classList.toggle("active", c.dataset.chip === fp));
    $("#player-select").value = fp;
    $("#month-select").value = fm;

    const banner = $("#filter-banner");
    if (fp) {
      const s = state.stats.get(fp) || { w: 0, l: 0, games: 0, impact: 0 };
      const mem = state.byName.get(fp);
      banner.hidden = false;
      banner.innerHTML = '<div>🔎 מסונן לפי שחקן: <strong>' + esc(fp) + "</strong></div>" +
        '<button type="button" class="btn-clear" id="clear-filter">✕ נקה סינון</button>' +
        '<div class="fb-meta">' + (mem ? "דירוג זוגות " + rating3(mem.doubles) + " · " : "") +
        (s.games ? s.games + " משחקים · " + s.w + " ניצחונות, " + s.l + " הפסדים · שינוי מצטבר " + signed(s.impact)
          : "אין משחקים רשומים בתקופה") + "</div>";
    } else {
      banner.hidden = true;
      banner.innerHTML = "";
    }
  }

  function setPlayerFilter(name, goToMatches) {
    state.filterPlayer = name || "";
    renderMatches();
    if (goToMatches) showTab("matches");
  }

  /* ---------- Trends ---------- */
  function renderHighlights() {
    const active = activePlayers().map((m) => ({ m, s: state.stats.get(m.hebrewName) }));
    const gainers = active.slice().sort((a, b) => b.s.impact - a.s.impact).slice(0, 3);
    const winLeaders = active.filter((x) => x.s.games >= 5)
      .sort((a, b) => (b.s.w / b.s.games) - (a.s.w / a.s.games) || b.s.games - a.s.games).slice(0, 3);
    const mostActive = active.slice().sort((a, b) => b.s.games - a.s.games).slice(0, 3);
    const li = (rows, val) => rows.map((x) => "<li><span class=\"n\">" + esc(x.m.hebrewName) + '</span><span class="v">' + val(x) + "</span></li>").join("");
    $("#highlights").innerHTML =
      '<div class="hl"><h3>🚀 העלייה הגדולה בדירוג</h3><ol>' + li(gainers, (x) => impactPill(x.s.impact)) + "</ol></div>" +
      '<div class="hl"><h3>🏅 אחוז הניצחון הגבוה <small style="font-weight:600;color:var(--muted)">(5+ משחקים)</small></h3><ol>' +
        li(winLeaders, (x) => Math.round((x.s.w / x.s.games) * 100) + "% (" + x.s.w + "–" + x.s.l + ")") + "</ol></div>" +
      '<div class="hl"><h3>🔥 השחקנים הפעילים ביותר</h3><ol>' + li(mostActive, (x) => x.s.games + " משחקים") + "</ol></div>";
  }

  function niceStep(range, target) {
    const raw = range / target;
    const pow = Math.pow(10, Math.floor(Math.log10(raw)));
    const f = raw / pow;
    const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
    return nice * pow;
  }

  // Generic SVG line chart. series: [{name, color, points:[{x, y, ...}]}], xMax
  function lineChart(series, opts) {
    const W = opts.width, H = opts.height;
    const padL = 44, padR = 12, padT = 14, padB = 30;
    const iw = W - padL - padR, ih = H - padT - padB;
    const xMax = Math.max(1, opts.xMax);
    let yMin = 0, yMax = 0;
    series.forEach((s) => s.points.forEach((p) => { yMin = Math.min(yMin, p.y); yMax = Math.max(yMax, p.y); }));
    if (yMax - yMin < 0.02) { yMax += 0.01; yMin -= 0.01; }
    const step = niceStep(yMax - yMin, 5);
    yMin = Math.floor(yMin / step) * step;
    yMax = Math.ceil(yMax / step) * step;
    const X = (x) => padL + (x / xMax) * iw;
    const Y = (y) => padT + ((yMax - y) / (yMax - yMin)) * ih;
    let out = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(opts.label || "גרף") + '" xmlns="http://www.w3.org/2000/svg" direction="ltr">';
    out += '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="#fff"/>';
    for (let v = yMin; v <= yMax + 1e-9; v += step) {
      const y = Y(v);
      const zero = Math.abs(v) < 1e-9;
      out += '<line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '" stroke="' + (zero ? "#94a3b8" : "#e5e7eb") + '" stroke-width="' + (zero ? 1.4 : 1) + '"' + (zero ? "" : ' stroke-dasharray="3 3"') + "/>";
      out += '<text x="' + (padL - 6) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end" font-size="11" fill="#64748b" font-family="Heebo, Arial">' + (zero ? "0" : (v > 0 ? "+" : "−") + Math.abs(v).toFixed(step < 0.01 ? 3 : step < 0.1 ? 2 : 1)) + "</text>";
    }
    // x ticks: session dates
    (opts.xTicks || []).forEach((t) => {
      const x = X(t.x);
      out += '<line x1="' + x.toFixed(1) + '" x2="' + x.toFixed(1) + '" y1="' + padT + '" y2="' + (H - padB) + '" stroke="#f1f5f9"/>';
      out += '<text x="' + x.toFixed(1) + '" y="' + (H - padB + 16) + '" text-anchor="middle" font-size="' + (opts.tickFont || 10) + '" fill="#64748b" font-family="Heebo, Arial">' + esc(t.label) + "</text>";
    });
    out += '<text x="' + (padL + iw / 2) + '" y="' + (H - 2) + '" text-anchor="middle" font-size="10" fill="#94a3b8" font-family="Heebo, Arial">' + esc(opts.xTitle || "") + "</text>";
    series.forEach((s) => {
      const pts = [{ x: 0, y: 0 }].concat(s.points);
      const d = pts.map((p, i) => (i ? "L" : "M") + X(p.x).toFixed(1) + " " + Y(p.y).toFixed(1)).join(" ");
      out += '<path d="' + d + '" fill="none" stroke="' + s.color + '" stroke-width="' + (s.width || 2.4) + '" stroke-linejoin="round" stroke-linecap="round"/>';
      s.points.forEach((p) => {
        out += '<circle cx="' + X(p.x).toFixed(1) + '" cy="' + Y(p.y).toFixed(1) + '" r="' + (s.dot || 3) + '" fill="' + (p.fill || "#fff") + '" stroke="' + (p.stroke || s.color) + '" stroke-width="1.8">' +
          (p.title ? "<title>" + esc(p.title) + "</title>" : "") + "</circle>";
      });
    });
    out += "</svg>";
    return out;
  }

  function sessionDates() {
    return Array.from(new Set(state.matches.map((m) => m.date))).sort();
  }

  function renderAllChart() {
    const el = $("#chart-all");
    if (!el.clientWidth && el.offsetParent === null) return; // hidden
    const width = Math.max(300, Math.round(el.clientWidth || 340));
    const mobile = width < 560;
    const dates = sessionDates();
    const active = activePlayers();
    // x = chronological game index across all matches (1..N)
    const chrono = state.matches.slice().reverse();
    const xOf = new Map();
    chrono.forEach((m, i) => xOf.set(m.matchId, i + 1));
    const series = active.map((m, i) => {
      const s = state.stats.get(m.hebrewName);
      return {
        name: m.hebrewName,
        color: SERIES_COLORS[i % SERIES_COLORS.length],
        points: s.history.map((h) => ({
          x: xOf.get(h.match.matchId), y: h.cum,
          title: m.hebrewName + " · " + fmtDate(h.date) + " · " + signed(h.impact) + " · מצטבר " + signed(h.cum)
        })),
        final: s.impact
      };
    }).filter((s) => !state.hiddenSeries.has(s.name));
    const xTicks = dates.map((d) => {
      const first = chrono.findIndex((m) => m.date === d) + 1;
      return { x: first - 0.5, label: mobile ? fmtDate(d).slice(0, 5) : fmtDate(d) };
    });
    el.innerHTML = lineChart(series, {
      width, height: mobile ? 260 : 380, xMax: chrono.length + 0.5, xTicks,
      tickFont: mobile ? 9 : 11, xTitle: "משחקים לפי סדר כרונולוגי (קווים אנכיים = תחילת מפגש)", label: "שינוי דירוג מצטבר לשחקנים פעילים"
    });
    $("#legend-all").innerHTML = active.map((m, i) => {
      const n = m.hebrewName;
      const s = state.stats.get(n);
      return '<button type="button" class="lg' + (state.hiddenSeries.has(n) ? " off" : "") + '" data-series="' + esc(n) + '">' +
        '<span class="sw" style="background:' + SERIES_COLORS[i % SERIES_COLORS.length] + '"></span>' + esc(n) +
        ' <span class="impact ' + impactClass(s.impact) + '" style="font-size:.74rem">' + signed(s.impact) + "</span></button>";
    }).join("");
  }

  function renderPlayerChart() {
    const el = $("#chart-player");
    const name = state.trendPlayer;
    if (!name || (!el.clientWidth && el.offsetParent === null)) return;
    const s = state.stats.get(name);
    const width = Math.max(300, Math.round(el.clientWidth || 340));
    const mobile = width < 560;
    const points = s.history.map((h, i) => ({
      x: i + 1, y: h.cum,
      fill: h.won ? "#16a34a" : "#dc2626", stroke: h.won ? "#166534" : "#991b1b",
      title: "#" + (i + 1) + " · " + fmtDate(h.date) + " · " + (h.won ? "ניצחון" : "הפסד") + " · " + signed(h.impact) + " · מצטבר " + signed(h.cum)
    }));
    const ticks = [];
    const every = mobile ? Math.ceil(s.games / 6) : Math.ceil(s.games / 12);
    s.history.forEach((h, i) => {
      const newDate = i === 0 || h.date !== s.history[i - 1].date;
      if (newDate || (i + 1) % Math.max(1, every) === 0) {
        if (!ticks.length || (i + 1) - ticks[ticks.length - 1].x >= Math.max(1, every) * 0.8 || newDate && (i + 1) - ticks[ticks.length - 1].x >= 2) {
          ticks.push({ x: i + 1, label: newDate ? fmtDate(h.date).slice(0, 5) : String(i + 1) });
        }
      }
    });
    el.innerHTML = s.games ? lineChart([{ name, color: "#0f5132", points, dot: mobile ? 3.2 : 4, width: 2.6 }], {
      width, height: mobile ? 250 : 340, xMax: s.games + 0.5, xTicks: ticks,
      tickFont: mobile ? 9 : 11, xTitle: "מספר משחק (ירוק = ניצחון, אדום = הפסד)", label: "התקדמות מצטברת של " + name
    }) : '<div class="empty">אין משחקים לשחקן זה בתקופה.</div>';

    const mem = state.byName.get(name);
    $("#player-trend-summary").innerHTML = s.games ?
      '<span class="pts">דירוג נוכחי: <bdi>' + rating3(mem && mem.doubles) + "</bdi></span>" +
      '<span class="pts">משחקים: ' + s.games + "</span>" +
      '<span class="pts">' + s.w + " ניצחונות · " + s.l + " הפסדים</span>" +
      '<span class="pts">שינוי מצטבר: ' + impactPill(s.impact) + "</span>" : "";

    $("#progression-list").innerHTML = s.history.slice().reverse().map((h, idx) => {
      const num = s.history.length - idx;
      return '<div class="prog-row"><span class="pd">' + fmtDate(h.date) + '</span>' +
        '<span class="pp"><span class="' + (h.won ? "res-w" : "res-l") + '">' + (h.won ? "נ׳" : "ה׳") + "</span> עם " + esc(h.partner || "—") + " נגד " + esc(h.opponents.join(" ו")) + "</span>" +
        impactPill(h.impact) + '<span class="pc" title="מצטבר">Σ ' + signed(h.cum) + "</span></div>";
    }).join("");
  }

  function renderCharts() {
    renderAllChart();
    renderPlayerChart();
  }

  function renderExplainer() {
    $("#explainer").innerHTML =
      '<div class="ex"><h3>🎯 דירוג DUPR זוגות</h3>' +
      "<p>DUPR הוא מערכת דירוג עולמית לפיקלבול. דירוג הזוגות (Doubles) הוא מספר בין 2.000 ל־8.000 בקירוב, שמעריך את רמת המשחק של השחקן במשחקי זוגות. ככל שהמספר גבוה יותר – הרמה גבוהה יותר.</p>" +
      "<p>הדירוג מתעדכן אחרי כל משחק שנרשם במערכת, לפי התוצאה ולפי רמת היריבים והשותף.</p></div>" +
      '<div class="ex"><h3>🛡️ אמינות (Reliability)</h3>' +
      "<p>אחוז האמינות מראה עד כמה הדירוג משקף נאמנה את רמת השחקן. הוא עולה ככל שנרשמים יותר משחקים עדכניים, ויורד כשעובר זמן בלי משחקים.</p>" +
      "<ul><li><strong>70% ומעלה</strong> – דירוג אמין ויציב.</li><li><strong>40%–69%</strong> – דירוג בינוני, עשוי להשתנות.</li><li><strong>מתחת ל־40%</strong> – דירוג זמני, יכול לזוז משמעותית בכל משחק.</li></ul></div>" +
      '<div class="ex"><h3>⚖️ מה קובע את השפעת המשחק?</h3>' +
      "<p>ההשפעה של כל משחק על הדירוג (המספר הצבעוני ליד כל שחקן) תלויה בעיקר בשני גורמים:</p>" +
      "<ul><li><strong>דירוג היריבים והשותף:</strong> ניצחון על זוג חזק מהצפוי מעלה את הדירוג יותר, והפסד לזוג חלש מהצפוי מוריד אותו יותר.</li>" +
      "<li><strong>הפרש התוצאה:</strong> ניצחון בהפרש גדול מהצפוי מחזק את ההשפעה החיובית; ניצחון בהפרש קטן מהצפוי עשוי להשפיע פחות.</li>" +
      "<li><strong>אמינות:</strong> ככל שהאמינות נמוכה יותר, הדירוג זז יותר בכל משחק.</li></ul>" +
      "<p>לכן ייתכן ששחקן ינצח ובכל זאת יקבל השפעה שלילית קטנה, אם הניצחון היה צפוי ובהפרש קטן מהצפוי.</p></div>";
  }

  /* ---------- Events ---------- */
  function bindEvents() {
    document.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));

    $("#standings-list").addEventListener("click", (e) => {
      const card = e.target.closest(".player-card");
      if (card) setPlayerFilter(card.dataset.player, true);
    });
    $("#player-chips").addEventListener("click", (e) => {
      const c = e.target.closest(".chip");
      if (c) setPlayerFilter(c.dataset.chip, false);
    });
    $("#player-select").addEventListener("change", (e) => setPlayerFilter(e.target.value, false));
    $("#month-select").addEventListener("change", (e) => { state.filterMonth = e.target.value; renderMatches(); });
    $("#filter-banner").addEventListener("click", (e) => {
      if (e.target.closest("#clear-filter")) setPlayerFilter("", false);
    });
    $("#trend-player-select").addEventListener("change", (e) => { state.trendPlayer = e.target.value; renderPlayerChart(); });
    $("#legend-all").addEventListener("click", (e) => {
      const b = e.target.closest(".lg");
      if (!b) return;
      const n = b.dataset.series;
      if (state.hiddenSeries.has(n)) state.hiddenSeries.delete(n); else state.hiddenSeries.add(n);
      renderAllChart();
    });
    let rt;
    window.addEventListener("resize", () => {
      clearTimeout(rt);
      rt = setTimeout(() => { if (state.tab === "trends") renderCharts(); }, 150);
    });
  }

  async function init() {
    const status = $("#status");
    try {
      const res = await fetch(DATA_URL, { cache: "no-cache" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      prepare(data);
      renderKpis();
      renderStandings();
      setupFilters();
      renderMatches();
      renderHighlights();
      renderExplainer();
      bindEvents();
      status.classList.add("hidden");
      const hash = (location.hash || "").replace("#", "");
      showTab(["standings", "matches", "trends"].includes(hash) ? hash : "standings", { keepScroll: true });
      window.__duprReady = true;
    } catch (err) {
      console.error("DUPR data load failed:", err);
      status.classList.add("error");
      status.textContent = "לא ניתן לטעון את נתוני הדירוג. נסו לרענן את הדף.";
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
