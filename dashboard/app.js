// Token Radar dashboard — app.js.
//
// This page is static and uses no network: main.ts writes data.js
// beside the page (window.RADAR_DATA), and this file renders it.
// Three things to know before reading on:
//   1. The board is the pre-token ranking; the live view is the 24
//      largest live-token protocols by market cap, shown only as
//      comparables, never ranked into the board.
//   2. Filtering and sorting happen in the browser, on the data as
//      written — the page never re-sorts the board's ranks, it only
//      chooses which rows to show and in which order to display them.
//   3. Every number is formatted here, in one place, so the table,
//      the drawer and the live view always agree with each other.

(function () {
  "use strict";

  var data = window.RADAR_DATA || { meta: {}, rows: [], live: [] };
  var rows = data.rows || [];
  var live = data.live || [];
  var meta = data.meta || {};

  var searchBox = document.getElementById("searchBox");
  var categoryBox = document.getElementById("categoryBox");
  var sortBox = document.getElementById("sortBox");
  var viewBoardBtn = document.getElementById("viewBoard");
  var viewLiveBtn = document.getElementById("viewLive");
  var countLine = document.getElementById("countLine");
  var boardTable = document.getElementById("boardTable");
  var liveTable = document.getElementById("liveTable");
  var boardBody = document.getElementById("boardBody");
  var liveBody = document.getElementById("liveBody");
  var drawer = document.getElementById("drawer");

  var currentView = "board";

  // -- formatting ---------------------------------------------------------

  function dollars(value) {
    if (value >= 1e9) return "$" + (value / 1e9).toFixed(2) + "B";
    if (value >= 1e6) return "$" + (value / 1e6).toFixed(1) + "M";
    if (value >= 1e3) return "$" + (value / 1e3).toFixed(1) + "K";
    return "$" + Math.round(value);
  }

  function dollarsFull(value) {
    return "$" + Math.round(value).toLocaleString("en-US");
  }

  function pct(value) {
    if (value === null || value === undefined) return "—";
    var sign = value > 0 ? "+" : "";
    return sign + value.toFixed(1) + "%";
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // -- page header ---------------------------------------------------------

  function fillMeta() {
    document.getElementById("metaAsOf").textContent = meta.asOf || "—";
    document.getElementById("metaTotal").textContent = String(meta.totalProtocols || rows.length);
    document.getElementById("metaWatch").textContent = String(meta.watchlistSize || 0);
    document.getElementById("metaRows").textContent = String(rows.length);
  }

  function fillCategories() {
    var seen = {};
    rows.forEach(function (row) {
      if (row.category) seen[row.category] = true;
    });
    Object.keys(seen)
      .sort()
      .forEach(function (category) {
        var option = document.createElement("option");
        option.value = category;
        option.textContent = category;
        categoryBox.appendChild(option);
      });
  }

  // -- filtering and sorting ----------------------------------------------

  function visibleRows() {
    var query = searchBox.value.trim().toLowerCase();
    var category = categoryBox.value;
    var out = rows.filter(function (row) {
      if (category && row.category !== category) return false;
      if (query) {
        var hay = (row.name + " " + row.slug + " " + (row.category || "")).toLowerCase();
        if (hay.indexOf(query) === -1) return false;
      }
      return true;
    });
    var mode = sortBox.value;
    out.sort(function (a, b) {
      if (mode === "tvl") return b.tvl_usd - a.tvl_usd;
      if (mode === "growth") return (b.change_7d || 0) - (a.change_7d || 0);
      if (mode === "age") return b.age_days - a.age_days;
      if (mode === "name") return a.name.localeCompare(b.name);
      return b.implied_value_usd - a.implied_value_usd;
    });
    return out;
  }

  // -- rendering -----------------------------------------------------------

  function renderBoard() {
    var shown = visibleRows();
    countLine.textContent =
      "Showing " + shown.length + " of " + rows.length + " board rows" +
      (shown.length !== rows.length ? " — clear the search or category to see the rest." : ".");
    boardBody.innerHTML = shown
      .map(function (row) {
        var changeClass = (row.change_7d || 0) >= 0 ? "pos" : "neg";
        var flag = row.on_watchlist ? '<span class="watch-flag">WATCHLIST</span>' : "";
        var firstStep = row.farm_steps && row.farm_steps[0] ? escapeHtml(row.farm_steps[0]) : "";
        return (
          '<tr data-slug="' + escapeHtml(row.slug) + '">' +
          '<td class="rank">' + row.rank + "</td>" +
          '<td class="name-cell"><strong>' + escapeHtml(row.name) + "</strong>" +
          "<small>" + escapeHtml(row.slug) + "</small>" + flag + "</td>" +
          "<td>" + escapeHtml(row.category || "—") + "</td>" +
          "<td>" + escapeHtml((row.chains || []).join(", ")) + "</td>" +
          '<td class="num">' + dollars(row.tvl_usd) + "</td>" +
          '<td class="num ' + changeClass + '">' + pct(row.change_7d) + "</td>" +
          '<td class="num"><strong>' + dollars(row.implied_value_usd) + "</strong></td>" +
          '<td class="plan-preview">' + firstStep + "</td>" +
          "</tr>"
        );
      })
      .join("");
  }

  function renderLive() {
    countLine.textContent =
      "Live comparables: the " + live.length + " largest live-token protocols by market cap. They are the board's yardstick, not board rows.";
    liveBody.innerHTML = live
      .map(function (row, index) {
        return (
          "<tr>" +
          "<td class=\"rank\">" + (index + 1) + "</td>" +
          '<td class="name-cell"><strong>' + escapeHtml(row.name) + "</strong>" +
          "<small>" + escapeHtml(row.slug) + "</small></td>" +
          "<td>" + escapeHtml(row.category || "—") + "</td>" +
          '<td class="num">' + dollars(row.tvl_usd) + "</td>" +
          '<td class="num">' + dollars(row.mcap_usd) + "</td>" +
          '<td class="num">' + row.mcap_tvl.toFixed(3) + "</td>" +
          "</tr>"
        );
      })
      .join("");
  }

  function showView(view) {
    currentView = view;
    var board = view === "board";
    boardTable.hidden = !board;
    liveTable.hidden = board;
    viewBoardBtn.classList.toggle("active", board);
    viewLiveBtn.classList.toggle("active", !board);
    if (board) renderBoard();
    else renderLive();
  }

  // -- detail drawer -------------------------------------------------------

  function fact(label, value) {
    return "<div><dt>" + escapeHtml(label) + "</dt><dd>" + escapeHtml(value) + "</dd></div>";
  }

  function openDetail(slug) {
    var row = null;
    for (var i = 0; i < rows.length; i += 1) {
      if (rows[i].slug === slug) row = rows[i];
    }
    if (!row) return;
    document.getElementById("drawerName").textContent = row.name;
    document.getElementById("drawerSub").textContent =
      "Rank " + row.rank + " · " + (row.category || "Uncategorised") + " · " +
      (row.chains || []).join(", ") + (row.on_watchlist ? " · on the watchlist" : "");
    var compNote =
      row.comp_sample > 0
        ? row.comp_multiple.toFixed(3) + " (n=" + row.comp_sample + ")"
        : row.comp_multiple.toFixed(3) + " (overall median — too few comps in this category)";
    document.getElementById("drawerFacts").innerHTML =
      fact("Implied value", dollarsFull(row.implied_value_usd)) +
      fact("TVL", dollarsFull(row.tvl_usd)) +
      fact("Comp multiple", compNote) +
      fact("Growth × maturity", row.growth_mult.toFixed(3) + " × " + row.maturity_mult.toFixed(3)) +
      fact("7-day change", pct(row.change_7d)) +
      fact("Age, no token", row.age_days + " days");
    var steps = document.getElementById("drawerSteps");
    steps.innerHTML = "";
    (row.farm_steps || []).forEach(function (step) {
      var li = document.createElement("li");
      li.textContent = step;
      steps.appendChild(li);
    });
    drawer.hidden = false;
  }

  // -- wiring ---------------------------------------------------------------

  searchBox.addEventListener("input", function () {
    if (currentView === "board") renderBoard();
  });
  categoryBox.addEventListener("change", function () {
    if (currentView === "board") renderBoard();
  });
  sortBox.addEventListener("change", function () {
    if (currentView === "board") renderBoard();
  });
  viewBoardBtn.addEventListener("click", function () { showView("board"); });
  viewLiveBtn.addEventListener("click", function () { showView("live"); });
  boardBody.addEventListener("click", function (event) {
    var tr = event.target.closest("tr");
    if (tr && tr.getAttribute("data-slug")) openDetail(tr.getAttribute("data-slug"));
  });
  document.getElementById("drawerClose").addEventListener("click", function () {
    drawer.hidden = true;
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") drawer.hidden = true;
  });

  fillMeta();
  fillCategories();
  showView("board");
})();
