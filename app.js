/* מועדון פיקלבול כפר הרואה – דירוג DUPR (Vanilla JS, no build step) */
(function () {
  "use strict";

  const DATA_URL = "./dupr-data.json";
  const PAGE = 50; // matches rendered initially / per "הצג עוד"
  const MONTHS_HE = {
    "01": "ינואר", "02": "פברואר", "03": "מרץ", "04": "אפריל", "05": "מאי", "06": "יוני",
    "07": "יולי", "08": "אוגוסט", "09": "ספטמבר", "10": "אוקטובר", "11": "נובמבר", "12": "דצמבר"
  };
  const WEEKDAYS_HE = ["יום א׳", "יום ב׳", "יום ג׳", "יום ד׳", "יום ה׳", "יום ו׳", "שבת"];
  const SERIES_COLORS = ["#0f5132", "#eab308", "#2563eb", "#dc2626", "#7c3aed", "#0891b2", "#ea580c", "#4d7c0f",
    "#be185d", "#0f766e", "#6d28d9", "#a16207", "#1d4ed8", "#4b5563"];

  const state = {
    data: null,
    members: [],
    byName: new Map(),
    matches: [],      // newest first, normalized (Hebrew names)
    chrono: [],       // oldest first
    years: [],
    year: "",         // "" = כל השנים (shared by דירוג / משחקים / מגמות)
    scope: "all",     // "all" = כל המשחקים | "club" = מועדון בלבד
    vstats: new Map(),// stats for the selected year
    filterPlayer: "",
    filterMonth: "",
    visibleCount: PAGE,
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
  function yearOf(iso) { return String(iso).slice(0, 4); }
  function monthKey(iso) { return String(iso).slice(0, 7); }
  function monthLabel(key, withYear) {
    const [y, m] = key.split("-");
    return (MONTHS_HE[m] || m) + (withYear ? " " + y : "");
  }
  function numOrNull(v) {
    if (v == null || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  function signed(v) {
    const n = numOrNull(v);
    if (n == null) return "—";
    if (Math.abs(n) < 0.0005) return "0.000";
    return (n > 0 ? "+" : "−") + Math.abs(n).toFixed(3);
  }
  function impactClass(v) {
    const n = numOrNull(v);
    if (n == null || Math.abs(n) < 0.0005) return "neu";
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
    if (m) return m.hebrewName;
    const map = state.data && state.data.playerNames;
    return (map && map[n]) || n;
  }
  function yearLabel() { return state.year ? "שנת " + state.year : "כל השנים"; }

  function newStat() { return { w: 0, l: 0, games: 0, impact: 0, missing: 0, history: [] }; }

  /* ---------- Data prep ---------- */
  function prepare(data) {
    state.data = data;
    state.members = (data.members || []).map((m) => Object.assign({}, m, {
      hebrewName: m.hebrewName || m.name
    }));
    state.byName = new Map();
    if (data.playerNames) Object.keys(data.playerNames).forEach((k) => {
      const h = data.playerNames[k];
      const mem = state.members.find((m) => m.hebrewName === h);
      if (mem) state.byName.set(k, mem);
    });
    state.members.forEach((m) => {
      state.byName.set(m.hebrewName, m);
      if (m.name) state.byName.set(m.name, m);
    });

    const raw = (data.matches || []).map((m, i) => {
      const isSingles = m.matchType === "singles" || ((m.winners || []).length === 1 && (m.losers || []).length === 1);
      return Object.assign({}, m, {
        _order: i,
        matchType: isSingles ? "singles" : "doubles",
        isClubMatch: m.isClubMatch !== false,
        winners: (m.winners || []).map(hebName),
        losers: (m.losers || []).map(hebName)
      });
    });
    state.matches = raw.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a._order - b._order));
    state.chrono = raw.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b._order - a._order));
    state.years = Array.from(new Set(scopedMatches().map((m) => yearOf(m.date)))).sort().reverse();
  }

  function inScope(m) { return state.scope === "club" ? !!m.isClubMatch : true; }
  function scopedMatches() { return state.matches.filter(inScope); }
  function matchesInYear(year) {
    const src = scopedMatches();
    return year ? src.filter((m) => yearOf(m.date) === year) : src;
  }
  function scopeLabel() { return state.scope === "club" ? "מועדון בלבד" : "כל המשחקים"; }
  function refreshView() {
    state.years = Array.from(new Set(scopedMatches().map((m) => yearOf(m.date)))).sort().reverse();
    if (state.year && !state.years.includes(state.year)) state.year = "";
    if (state.filterMonth && state.year && state.filterMonth.slice(0, 4) !== state.year) state.filterMonth = "";
    state.vstats = computeStats(state.year);
  }

  function getImpact(m, name) {
    const imp = m.impacts || {};
    if (name in imp) return numOrNull(imp[name]);
    for (const k of Object.keys(imp)) if (hebName(k) === name) return numOrNull(imp[k]);
    return null;
  }

  function computeStats(year) {
    const stats = new Map();
    state.members.forEach((m) => stats.set(m.hebrewName, newStat()));
    const chrono = state.chrono.filter((m) => inScope(m) && (!year || yearOf(m.date) === year));
    const add = (name, won, match, opponents, partners) => {
      if (!stats.has(name)) stats.set(name, newStat());
      const s = stats.get(name);
      const impact = getImpact(match, name);
      s.games++;
      if (won) s.w++; else s.l++;
      if (impact == null) s.missing++; else s.impact += impact;
      s.history.push({
        match, won, impact, missing: impact == null, cum: s.impact, date: match.date,
        opponents: opponents.slice(), partner: partners.filter((p) => p !== name)[0] || ""
      });
    };
    chrono.forEach((m) => {
      m.winners.forEach((n) => add(n, true, m, m.losers, m.winners));
      m.losers.forEach((n) => add(n, false, m, m.winners, m.losers));
    });
    return stats;
  }

  function statOf(name) { return state.vstats.get(name) || newStat(); }

  function rankedMembers() {
    return state.members.slice().sort((a, b) => (Number(b.doubles) || 0) - (Number(a.doubles) || 0));
  }
  function activePlayers() {
    return state.members
      .filter((m) => statOf(m.hebrewName).games > 0)
      .sort((a, b) => statOf(b.hebrewName).games - statOf(a.hebrewName).games);
  }

  /* ---------- Year filter ---------- */
  function renderYearFilters() {
    const inYear = matchesInYear(state.year);
    const scoped = scopedMatches();
    document.querySelectorAll(".scope-btn").forEach((b) => {
      const on = b.dataset.scope === state.scope;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    document.querySelectorAll(".year-filter").forEach((box) => {
      const pills = box.querySelector(".year-pills");
      const opts = [{ v: "", l: "כל השנים", n: scoped.length }].concat(
        state.years.map((y) => ({ v: y, l: y, n: matchesInYear(y).length })));
      pills.innerHTML = opts.map((o) =>
        '<button type="button" class="ypill' + (o.v === state.year ? " active" : "") + '" data-year="' + esc(o.v) +
        '" aria-pressed="' + (o.v === state.year ? "true" : "false") + '">' + esc(o.l) +
        ' <small>(' + o.n + ")</small></button>").join("");
      const info = box.querySelector(".yf-info");
      if (info) {
        if (!inYear.length) { info.textContent = ""; return; }
        const ds = inYear.map((m) => m.date).sort();
        const singles = inYear.filter((m) => m.matchType === "singles").length;
        info.textContent = inYear.length + " משחקים · " + fmtDate(ds[0]) + " עד " + fmtDate(ds[ds.length - 1]) +
          (singles ? " · כולל " + singles + " משחקי יחידים" : "");
      }
    });
  }

  function setScope(scope) {
    const sc = scope === "club" ? "club" : "all";
    if (sc === state.scope) return;
    state.scope = sc;
    state.visibleCount = PAGE;
    refreshView();
    renderYearFilters();
    renderKpis();
    renderStandings();
    refreshMonthOptions();
    renderMatches();
    renderTrendPlayerOptions();
    renderHighlights();
    if (state.tab === "trends") renderCharts();
  }

  function setYear(year) {
    state.year = year || "";
    state.visibleCount = PAGE;
    refreshView();
    renderYearFilters();
    renderKpis();
    renderStandings();
    refreshMonthOptions();
    renderMatches();
    renderTrendPlayerOptions();
    renderHighlights();
    if (state.tab === "trends") renderCharts();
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
    const inYear = matchesInYear(state.year);
    const ds = inYear.map((m) => m.date).sort();
    const singles = inYear.filter((m) => m.matchType === "singles").length;
    const period = inYear.length ? fmtDate(ds[0]) + " – " + fmtDate(ds[ds.length - 1]) : "—";
    const items = [
      { v: state.members.length, l: "שחקנים במועדון", a: false },
      { v: inYear.length, l: (state.scope === "club" ? "משחקי מועדון" : "משחקים") + " · " + yearLabel(), a: true, sub: singles ? "כולל " + singles + " יחידים" : "" },
      { v: upd, l: "עדכון אחרון", a: false },
      { v: period, l: "טווח תאריכים · " + yearLabel(), a: true, small: true, ltr: true }
    ];
    $("#kpi-strip").innerHTML = items.map((k) =>
      '<div class="kpi' + (k.a ? " accent" : "") + '"><div class="kpi-value"' +
      (k.ltr ? ' dir="ltr" style="font-size:.98rem;padding-top:.3rem"' : "") + ">" + esc(k.v) +
      '</div><div class="kpi-label">' + esc(k.l) + (k.sub ? " · " + esc(k.sub) : "") + "</div></div>"
    ).join("");
    $("#footer-updated").textContent = "עדכון אחרון: " + upd + " · " + (d.period || "");
    if (d.clubName) $("#club-title").textContent = d.clubName;
  }

  function relClass(r) {
    const n = Number(r) || 0;
    return n >= 70 ? "rel-high" : n >= 40 ? "rel-mid" : "rel-low";
  }

  function overallLine(m) {
    const o = m.overallDupWL;
    if (!o) return "";
    const w = Array.isArray(o) ? o[0] : o.wins;
    const l = Array.isArray(o) ? o[1] : o.losses;
    if (w == null || l == null) return "";
    return '<span class="pc-overall">מאזן זוגות רשמי ב־DUPR: <b>' + esc(w) + "</b> ניצחונות · <b>" + esc(l) + "</b> הפסדים</span>";
  }

  function lastMatchDate(m) {
    if (state.year) {
      // latest match of this player within the selected year + scope
      const h = statOf(m.hebrewName).history;
      return h.length ? h[h.length - 1].date : null;
    }
    const sc = state.scope === "club";
    if (sc && m.lastClubMatchDate) return m.lastClubMatchDate;
    if (!sc && m.lastMatchDate) return m.lastMatchDate;
    const mine = scopedMatches().filter((x) => matchHasPlayer(x, m.hebrewName));
    return mine.length ? mine[0].date : null;
  }

  function renderStandings() {
    const list = rankedMembers();
    const viewLabel = scopeLabel() + " · " + (state.year || "כל השנים");
    $("#standings-list").innerHTML = list.map((m, i) => {
      const s = statOf(m.hebrewName);
      const rankCls = i === 0 ? " gold" : i === 1 ? " silver" : i === 2 ? " bronze" : "";
      const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : String(i + 1);
      const played = s.games > 0;
      const winPct = played ? Math.round((s.w / s.games) * 100) + "%" : "—";
      const last = lastMatchDate(m);
      let lastHtml;
      if (last) {
        lastHtml = '<span class="pc-last"><span class="pl-k">משחק אחרון:</span> <bdi class="pl-d">' + fmtDate(last) + "</bdi></span>";
      } else {
        const overallLast = (state.scope === "club" ? m.lastClubMatchDate : m.lastMatchDate) || null;
        lastHtml = '<span class="pc-last none"><span class="pl-k">אין משחקים ב־' + esc(state.year || "") + "</span>" +
          (overallLast ? ' <span class="pl-sub">(משחק אחרון: <bdi class="pl-d">' + fmtDate(overallLast) + "</bdi>)</span>" : "") + "</span>";
      }
      const singles = m.singles != null && m.singles !== "" ?
        '<span class="badge singles">יחידים ' + rating3(m.singles) + "</span>" : "";
      return '<button type="button" class="player-card' + (i < 3 ? " top" : "") + '" data-player="' + esc(m.hebrewName) +
        '" aria-label="' + esc(m.hebrewName) + " – " + s.w + " ניצחונות, " + s.l + ' הפסדים – הצגת המשחקים">' +
        '<span class="rank' + rankCls + '" aria-hidden="true">' + medal + "</span>" +
        '<span class="pc-main"><span class="pc-name">' + esc(m.hebrewName) + "</span>" +
        '<span class="pc-badges"><span class="badge ' + relClass(m.reliability) + '">אמינות ' + esc(m.reliability) + "%</span>" +
        singles + "</span></span>" +
        '<span class="pc-rating"><span class="num">' + rating3(m.doubles) + '</span><span class="lbl">DUPR זוגות</span></span>' +
        '<span class="pc-stats">' +
          '<span class="wl-block' + (played ? "" : " muted") + '">' +
            '<span class="wl-scope">' + esc(viewLabel) + "</span>" +
            (played ?
              '<span class="wl-pair">' +
                '<span class="wl-item win"><b>' + s.w + "</b> " + (s.w === 1 ? "ניצחון" : "ניצחונות") + "</span>" +
                '<span class="wl-sep" aria-hidden="true">·</span>' +
                '<span class="wl-item loss"><b>' + s.l + "</b> " + (s.l === 1 ? "הפסד" : "הפסדים") + "</span>" +
              "</span>" +
              '<span class="wl-meta">' + s.games + " משחקים · " + winPct + " ניצחון</span>"
              : '<span class="wl-pair"><span class="wl-item">אין משחקים</span></span>') +
          "</span>" +
          '<span class="impact-block' + (played ? "" : " muted") + '"><span class="wl-scope">שינוי דירוג</span>' +
            '<span class="ib-v">' + (played ? impactPill(s.impact) : "—") + "</span></span>" +
        "</span>" +
        lastHtml +
        overallLine(m) +
        "</button>";
    }).join("");
  }

  /* ---------- Matches ---------- */
  function setupFilters() {
    const ranked = rankedMembers();
    $("#player-select").innerHTML = '<option value="">כל השחקנים</option>' +
      ranked.map((m) => '<option value="' + esc(m.hebrewName) + '">' + esc(m.hebrewName) + "</option>").join("");
    refreshMonthOptions();
    renderTrendPlayerOptions();
  }

  function refreshMonthOptions() {
    const src = matchesInYear(state.year);
    const months = Array.from(new Set(src.map((m) => monthKey(m.date)))).sort().reverse();
    if (state.filterMonth && !months.includes(state.filterMonth)) state.filterMonth = "";
    const multiYear = !state.year && state.years.length > 1;
    $("#month-select").innerHTML = '<option value="">כל החודשים</option>' +
      months.map((k) => '<option value="' + k + '">' + esc(monthLabel(k, multiYear || true)) + "</option>").join("");
    $("#month-select").value = state.filterMonth;
  }

  function renderTrendPlayerOptions() {
    const all = rankedMembers();
    const prev = state.trendPlayer;
    $("#trend-player-select").innerHTML = all.map((m) =>
      '<option value="' + esc(m.hebrewName) + '">' + esc(m.hebrewName) +
      (statOf(m.hebrewName).games ? "" : " (ללא משחקים)") + "</option>").join("");
    if (prev && all.some((m) => m.hebrewName === prev)) state.trendPlayer = prev;
    else {
      const active = activePlayers();
      const preferred = all.find((m) => m.hebrewName === "עידו יבנאי") || active[0] || all[0];
      state.trendPlayer = preferred ? preferred.hebrewName : "";
    }
    $("#trend-player-select").value = state.trendPlayer;
  }

  function matchHasPlayer(m, name) {
    return m.winners.includes(name) || m.losers.includes(name);
  }

  function teamHtml(m, side, won) {
    const players = m[side] || [];
    const singles = m.matchType === "singles";
    const title = won ? (singles ? "מנצח" : "זוג מנצח") : (singles ? "מפסיד" : "זוג מפסיד");
    return '<div class="team ' + (won ? "win" : "lose") + (singles ? " single" : "") + '">' +
      '<div class="team-title">' + (won ? "<span aria-hidden=\"true\">🏆</span> " : "<span aria-hidden=\"true\">◦</span> ") + title + "</div>" +
      '<div class="team-players">' + players.map((p) => {
        const n = hebName(p);
        const member = state.byName.has(n);
        const imp = member ? getImpact(m, n) : null;
        const hl = state.filterPlayer && n === state.filterPlayer ? " highlight" : "";
        return '<div class="tp' + hl + (member ? "" : " ext") + '"><span class="tp-name">' + esc(n) + "</span>" +
          (!member ? "" : (imp == null ? '<span class="impact neu" title="אין נתון השפעה ב-DUPR">—</span>' : impactPill(imp))) + "</div>";
      }).join("") + "</div></div>";
  }

  function scoreHtml(m) {
    const ws = m.winnerScores || [], ls = m.loserScores || [];
    const games = ws.map((w, i) => '<span class="game">' + esc(w) + '<span class="l">–' + esc(ls[i] != null ? ls[i] : "?") + "</span></span>").join("");
    return '<div class="mc-score"><span class="score-label">תוצאה</span><span class="games">' + games + "</span></div>";
  }

  function sourceBadge(m) {
    if (m.isClubMatch) return '<span class="src-badge club">מועדון</span>';
    const ev = m.eventName ? String(m.eventName).trim() : "";
    return '<span class="src-badge ext" title="' + esc(ev || "משחק אישי / חוץ") + '">אישי / חוץ' +
      (ev ? ' · <bdi class="src-ev">' + esc(ev) + "</bdi>" : "") + "</span>";
  }

  function matchCard(m) {
    const singles = m.matchType === "singles";
    return '<article class="match-card' + (singles ? " singles-match" : "") + (m.isClubMatch ? "" : " external") + '" data-match-id="' + esc(m.matchId) + '" data-type="' + m.matchType + '" data-club="' + (m.isClubMatch ? "1" : "0") + '">' +
      '<div class="mc-head"><span class="mc-date">' + fmtDate(m.date) + "<small>" + weekday(m.date) + "</small>" +
      (singles ? '<span class="type-badge">יחידים</span>' : "") + sourceBadge(m) + "</span>" +
      '<span class="mc-id" title="מזהה משחק">#' + esc(m.matchId) + "</span></div>" +
      '<div class="mc-body">' + teamHtml(m, "winners", true) + scoreHtml(m) + teamHtml(m, "losers", false) + "</div></article>";
  }

  function filteredMatches() {
    const fp = state.filterPlayer, fm = state.filterMonth, fy = state.year;
    return state.matches.filter((m) =>
      inScope(m) && (!fy || yearOf(m.date) === fy) && (!fp || matchHasPlayer(m, fp)) && (!fm || monthKey(m.date) === fm));
  }

  function renderMatches() {
    const fp = state.filterPlayer, fm = state.filterMonth;
    const list = filteredMatches();
    const shown = list.slice(0, state.visibleCount);

    $("#matches-list").innerHTML = list.length ? shown.map(matchCard).join("")
      : '<div class="empty">לא נמצאו משחקים עבור הסינון שנבחר.</div>';

    const scopeTotal = matchesInYear(state.year).length;
    $("#match-counter").textContent = "מציג " + shown.length + " מתוך " + list.length + " משחקים" +
      (list.length !== scopeTotal ? " (מתוך " + scopeTotal + " ב" + (state.year ? "שנת " + state.year : "כל השנים") + ")" : "");

    const more = $("#more-wrap");
    if (list.length > shown.length) {
      more.hidden = false;
      $("#more-count").textContent = "מציג " + shown.length + " מתוך " + list.length + " משחקים";
      $("#btn-more").textContent = "הצג עוד משחקים (" + Math.min(PAGE, list.length - shown.length) + ")";
    } else {
      more.hidden = true;
    }

    // chips (counts within selected year)
    const chipPlayers = state.members
      .filter((m) => statOf(m.hebrewName).games > 0)
      .sort((a, b) => statOf(b.hebrewName).games - statOf(a.hebrewName).games);
    if (fp && !chipPlayers.some((m) => m.hebrewName === fp)) {
      const mem = state.byName.get(fp);
      if (mem) chipPlayers.push(mem);
    }
    $("#player-chips").innerHTML = '<button type="button" class="chip" data-chip="">הכל</button>' +
      chipPlayers.map((m) => '<button type="button" class="chip" data-chip="' + esc(m.hebrewName) + '">' +
        esc(m.hebrewName) + " <small>(" + statOf(m.hebrewName).games + ")</small></button>").join("");

    document.querySelectorAll("#player-chips .chip").forEach((c) => c.classList.toggle("active", c.dataset.chip === fp));
    $("#player-select").value = fp;
    $("#month-select").value = fm;

    const banner = $("#filter-banner");
    if (fp) {
      const s = statOf(fp);
      const mem = state.byName.get(fp);
      banner.hidden = false;
      banner.innerHTML = '<div>🔎 מסונן לפי שחקן: <strong>' + esc(fp) + "</strong> · " + esc(yearLabel()) + "</div>" +
        '<button type="button" class="btn-clear" id="clear-filter">✕ נקה סינון</button>' +
        '<div class="fb-meta">' + (mem ? "דירוג זוגות " + rating3(mem.doubles) + " · " : "") +
        (s.games ? s.games + " משחקים · " + s.w + " ניצחונות, " + s.l + " הפסדים · שינוי מצטבר " + signed(s.impact)
          : "אין משחקים רשומים ב" + yearLabel()) + "</div>";
    } else {
      banner.hidden = true;
      banner.innerHTML = "";
    }
  }

  function setPlayerFilter(name, goToMatches) {
    state.filterPlayer = name || "";
    state.visibleCount = PAGE;
    renderMatches();
    if (goToMatches) showTab("matches");
  }

  /* ---------- Trends ---------- */
  function renderHighlights() {
    const active = activePlayers().map((m) => ({ m, s: statOf(m.hebrewName) }));
    $("#hl-title").textContent = "הישגים · " + yearLabel();
    const gainers = active.slice().sort((a, b) => b.s.impact - a.s.impact).slice(0, 3);
    const winLeaders = active.filter((x) => x.s.games >= 5)
      .sort((a, b) => (b.s.w / b.s.games) - (a.s.w / a.s.games) || b.s.games - a.s.games).slice(0, 3);
    const mostActive = active.slice().sort((a, b) => b.s.games - a.s.games).slice(0, 3);
    const li = (rows, val, vcls) => rows.map((x) => "<li><span class=\"n\">" + esc(x.m.hebrewName) + '</span><span class="v' + (vcls ? " " + vcls : "") + '">' + val(x) + "</span></li>").join("");
    $("#highlights").innerHTML = active.length ?
      '<div class="hl"><h3>🚀 העלייה הגדולה בדירוג</h3><ol>' + li(gainers, (x) => impactPill(x.s.impact)) + "</ol></div>" +
      '<div class="hl"><h3>🏅 אחוז הניצחון הגבוה <small style="font-weight:600;color:var(--muted)">(5+ משחקים)</small></h3><ol>' +
        li(winLeaders, (x) => '<bdi dir="ltr">' + Math.round((x.s.w / x.s.games) * 100) + "%</bdi> (" + x.s.w + " ניצחונות · " + x.s.l + " הפסדים)", "wl-text") + "</ol></div>" +
      '<div class="hl"><h3>🔥 השחקנים הפעילים ביותר</h3><ol>' + li(mostActive, (x) => x.s.games + " משחקים") + "</ol></div>"
      : '<div class="empty">אין משחקים ב' + esc(yearLabel()) + ".</div>";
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
        out += '<circle cx="' + X(p.x).toFixed(1) + '" cy="' + Y(p.y).toFixed(1) + '" r="' + (p.missing ? (s.dot || 3) + 0.6 : (s.dot || 3)) + '" fill="' + (p.missing ? "#fff" : (p.fill || "#fff")) + '" stroke="' + (p.missing ? "#94a3b8" : (p.stroke || s.color)) + '" stroke-width="1.8"' +
          (p.missing ? ' stroke-dasharray="2 1.5"' : "") + ">" +
          (p.title ? "<title>" + esc(p.title) + "</title>" : "") + "</circle>";
      });
    });
    out += "</svg>";
    return out;
  }

  function sessionDates(list) {
    return Array.from(new Set(list.map((m) => m.date))).sort();
  }
  function thin(arr, max) {
    if (arr.length <= max) return arr;
    const step = Math.ceil(arr.length / max);
    const out = arr.filter((_, i) => i % step === 0);
    if (out[out.length - 1] !== arr[arr.length - 1]) out.push(arr[arr.length - 1]);
    return out;
  }

  function chronoInYear() {
    return state.chrono.filter((m) => inScope(m) && (!state.year || yearOf(m.date) === state.year));
  }

  function renderAllChart() {
    const el = $("#chart-all");
    if (!el.clientWidth && el.offsetParent === null) return; // hidden
    const width = Math.max(300, Math.round(el.clientWidth || 340));
    const mobile = width < 560;
    const chrono = chronoInYear();
    const dates = sessionDates(chrono);
    const active = activePlayers();
    const xOf = new Map();
    chrono.forEach((m, i) => xOf.set(m.matchId, i + 1));
    const series = active.map((m, i) => {
      const s = statOf(m.hebrewName);
      return {
        name: m.hebrewName,
        color: SERIES_COLORS[i % SERIES_COLORS.length],
        points: s.history.map((h) => ({
          x: xOf.get(h.match.matchId), y: h.cum, missing: h.missing,
          title: m.hebrewName + " · " + fmtDate(h.date) + " · " + (h.missing ? "אין נתון השפעה" : signed(h.impact)) + " · מצטבר " + signed(h.cum)
        })),
        final: s.impact
      };
    }).filter((s) => !state.hiddenSeries.has(s.name));
    const tickDates = thin(dates, mobile ? 6 : 12);
    const xTicks = tickDates.map((d) => {
      const first = chrono.findIndex((m) => m.date === d) + 1;
      return { x: first - 0.5, label: fmtDate(d).slice(0, 5) };
    });
    el.innerHTML = chrono.length ? lineChart(series, {
      width, height: mobile ? 260 : 380, xMax: chrono.length + 0.5, xTicks,
      tickFont: mobile ? 9 : 11, xTitle: "משחקים לפי סדר כרונולוגי · " + yearLabel() + " (קווים אנכיים = תחילת מפגש)", label: "שינוי דירוג מצטבר לשחקנים פעילים"
    }) : '<div class="empty">אין משחקים ב' + esc(yearLabel()) + ".</div>";
    $("#legend-all").innerHTML = active.map((m, i) => {
      const n = m.hebrewName;
      const s = statOf(n);
      return '<button type="button" class="lg' + (state.hiddenSeries.has(n) ? " off" : "") + '" data-series="' + esc(n) + '">' +
        '<span class="sw" style="background:' + SERIES_COLORS[i % SERIES_COLORS.length] + '"></span>' + esc(n) +
        ' <span class="impact ' + impactClass(s.impact) + '" style="font-size:.74rem">' + signed(s.impact) + "</span></button>";
    }).join("");
  }

  function renderPlayerChart() {
    const el = $("#chart-player");
    const name = state.trendPlayer;
    if (!name || (!el.clientWidth && el.offsetParent === null)) return;
    const s = statOf(name);
    const width = Math.max(300, Math.round(el.clientWidth || 340));
    const mobile = width < 560;
    const points = s.history.map((h, i) => ({
      x: i + 1, y: h.cum, missing: h.missing,
      fill: h.missing ? "#fff" : (h.won ? "#16a34a" : "#dc2626"),
      stroke: h.won ? "#166534" : "#991b1b",
      title: "#" + (i + 1) + " · " + fmtDate(h.date) + " · " + (h.won ? "ניצחון" : "הפסד") + " · " +
        (h.missing ? "אין נתון השפעה" : signed(h.impact)) + " · מצטבר " + signed(h.cum)
    }));
    const ticks = [];
    const every = Math.max(1, mobile ? Math.ceil(s.games / 6) : Math.ceil(s.games / 12));
    s.history.forEach((h, i) => {
      const newDate = i === 0 || h.date !== s.history[i - 1].date;
      if (i === 0 || i === s.history.length - 1 || (newDate && ticks.length && (i + 1) - ticks[ticks.length - 1].x >= every) ||
          (!newDate && (i + 1) % every === 0 && ticks.length && (i + 1) - ticks[ticks.length - 1].x >= every)) {
        ticks.push({ x: i + 1, label: newDate || i === 0 ? fmtDate(h.date).slice(0, 5) : String(i + 1) });
      }
    });
    el.innerHTML = s.games ? lineChart([{ name, color: "#0f5132", points, dot: mobile ? 3.2 : 4, width: 2.6 }], {
      width, height: mobile ? 250 : 340, xMax: s.games + 0.5, xTicks: ticks,
      tickFont: mobile ? 9 : 11, xTitle: "מספר משחק (ירוק = ניצחון, אדום = הפסד) · " + yearLabel(), label: "התקדמות מצטברת של " + name
    }) : '<div class="empty">אין משחקים לשחקן זה ב' + esc(yearLabel()) + ".</div>";

    const mem = state.byName.get(name);
    $("#player-trend-summary").innerHTML = s.games ?
      '<span class="pts">דירוג נוכחי: <bdi>' + rating3(mem && mem.doubles) + "</bdi></span>" +
      '<span class="pts">' + esc(yearLabel()) + "</span>" +
      '<span class="pts">משחקים: ' + s.games + "</span>" +
      '<span class="pts">' + s.w + " ניצחונות · " + s.l + " הפסדים</span>" +
      '<span class="pts">שינוי מצטבר: ' + impactPill(s.impact) + "</span>" +
      (s.missing ? '<span class="pts">' + s.missing + " משחקים ללא נתון השפעה</span>" : "") : "";

    $("#progression-list").innerHTML = s.history.slice().reverse().map((h, idx) => {
      const num = s.history.length - idx;
      const singles = h.match.matchType === "singles";
      const who = singles ? "יחידים נגד " + esc(h.opponents.join(" ו"))
        : "עם " + esc(h.partner || "—") + " נגד " + esc(h.opponents.join(" ו"));
      return '<div class="prog-row"><span class="pd"><bdi>#' + num + "</bdi> " + fmtDate(h.date) + '</span>' +
        '<span class="pp"><span class="' + (h.won ? "res-w" : "res-l") + '">' + (h.won ? "נ׳" : "ה׳") + "</span> " + who + "</span>" +
        (h.missing ? '<span class="impact neu" title="אין נתון השפעה ב-DUPR">—</span>' : impactPill(h.impact)) +
        '<span class="pc" title="מצטבר">Σ ' + signed(h.cum) + "</span></div>";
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
      "<p>לכן ייתכן ששחקן ינצח ובכל זאת יקבל השפעה שלילית קטנה, אם הניצחון היה צפוי ובהפרש קטן מהצפוי.</p>" +
      "<p>סימן <strong>—</strong> ליד שחקן פירושו ש-DUPR לא מציג נתון השפעה עבורו במשחק הזה; הניצחון או ההפסד עדיין נספרים.</p></div>" +
      '<div class="ex"><h3>📊 ניצחונות, הפסדים ומשחק אחרון</h3>' + '<p>כרטיסי השחקנים מציגים את הניצחונות וההפסדים לפי הסינון שנבחר: <strong>כל המשחקים</strong> (משחקי המועדון וגם משחקים אישיים וחיצוניים של חברי המועדון, בכל השנים) או <strong>מועדון בלבד</strong>, ובנוסף לפי השנה שנבחרה. נספרים רק משחקים מאומתים ב-DUPR, כולל משחקי יחידים.</p>' + '<p>״משחק אחרון״ מראה מתי השחקן שיחק לאחרונה לפי הסינון, כדי לדעת מי פעיל לאחרונה.</p>' + '<p>השורה ״מאזן זוגות רשמי ב־DUPR״ מציגה את מאזן הזוגות שמופיע בפרופיל DUPR של השחקן (משחקי זוגות מאומתים בלבד). הדירוג עצמו הוא הדירוג הכללי העדכני.</p></div>';
  }

  /* ---------- Events ---------- */
  function bindEvents() {
    document.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));

    document.querySelectorAll(".year-filter").forEach((box) => box.addEventListener("click", (e) => {
      const b = e.target.closest(".ypill");
      if (b) setYear(b.dataset.year);
    }));
    document.querySelectorAll(".scope-toggle").forEach((box) => box.addEventListener("click", (e) => {
      const b = e.target.closest(".scope-btn");
      if (b) setScope(b.dataset.scope);
    }));

    $("#standings-list").addEventListener("click", (e) => {
      const card = e.target.closest(".player-card");
      if (card) setPlayerFilter(card.dataset.player, true);
    });
    $("#player-chips").addEventListener("click", (e) => {
      const c = e.target.closest(".chip");
      if (c) setPlayerFilter(c.dataset.chip, false);
    });
    $("#player-select").addEventListener("change", (e) => setPlayerFilter(e.target.value, false));
    $("#month-select").addEventListener("change", (e) => { state.filterMonth = e.target.value; state.visibleCount = PAGE; renderMatches(); });
    $("#btn-more").addEventListener("click", () => { state.visibleCount += PAGE; renderMatches(); });
    $("#btn-all").addEventListener("click", () => { state.visibleCount = Infinity; renderMatches(); });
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
      state.vstats = computeStats(state.year);
      renderYearFilters();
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
      window.__duprState = () => ({ scope: state.scope, year: state.year, years: state.years.slice(), filterPlayer: state.filterPlayer, filterMonth: state.filterMonth });
    } catch (err) {
      console.error("DUPR data load failed:", err);
      status.classList.add("error");
      status.textContent = "לא ניתן לטעון את נתוני הדירוג. נסו לרענן את הדף.";
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
