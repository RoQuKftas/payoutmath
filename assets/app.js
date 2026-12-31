/* PayoutMath - calculator, rate editor and quote table.
   Runs entirely in the browser. No network calls, no storage, no third parties. */

(function () {
  "use strict";

  var PM = null;
  var dataEl = document.getElementById("pm-data");
  if (dataEl) {
    try { PM = JSON.parse(dataEl.textContent); } catch (e) { PM = null; }
  }

  var usdFmt = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });

  function money(n) {
    if (!isFinite(n)) { return "-"; }
    return usdFmt.format(n);
  }

  function pct(n) {
    if (!isFinite(n)) { return "-"; }
    return n.toFixed(1) + "%";
  }

  function num(value, fallback) {
    var n = parseFloat(value);
    return isFinite(n) ? n : fallback;
  }

  function flatFee(route) {
    if (!route) { return 0; }
    if (route.fixed === null || route.fixed === undefined) { return num(route.assumed, 0); }
    return num(route.fixed, 0);
  }

  function compute(amount, feePct, route, withdrawFee, fxPct, feeFloor, withdrawPct) {
    var platformFee = amount * feePct / 100;
    if (feeFloor) { platformFee = Math.max(platformFee, feeFloor); }
    var afterPlatform = amount - platformFee;
    var ratePct = (withdrawPct === undefined || withdrawPct === null) ? num(route && route.pct, 0) : withdrawPct;
    var pctFee = afterPlatform * (ratePct / 100);
    var payoutCost = withdrawFee + pctFee;
    var afterPayout = afterPlatform - payoutCost;
    var conversion = Math.max(afterPayout, 0) * (fxPct / 100);
    var net = afterPayout - conversion;
    return {
      amount: amount,
      platformFee: platformFee,
      afterPlatform: afterPlatform,
      payoutCost: payoutCost,
      afterPayout: afterPayout,
      conversion: conversion,
      net: net,
      netRate: amount > 0 ? net / amount * 100 : 0,
      payoutShare: afterPlatform > 0 ? payoutCost / afterPlatform * 100 : 0,
      platformPct: amount > 0 ? platformFee / amount * 100 : 0,
      conversionPct: amount > 0 ? conversion / amount * 100 : 0
    };
  }

  /* The invoice that leaves target in the bank through this route.
     withdrawPct mirrors the editable "Withdrawal fee (%)" field: when it is given it
     replaces the route's own percentage, exactly as compute() does for the net column. */
  function quoteForNet(target, feePct, route, withdrawFee, fxPct, feeFloor, withdrawPct) {
    var fee = feePct / 100;
    var ratePct = (withdrawPct === undefined || withdrawPct === null)
      ? num(route && route.pct, 0)
      : withdrawPct;
    var routePct = ratePct / 100;
    var needAfterFx = target / (1 - fxPct / 100);
    var needAfterPayout = needAfterFx + withdrawFee;
    var denominator = (1 - fee) * (1 - routePct);
    if (denominator <= 0) { return 0; }
    var quote = needAfterPayout / denominator;
    if (feeFloor) {
      /* When the minimum fee dominates: invoice = floor + what the payout must still clear. */
      quote = Math.max(quote, feeFloor + needAfterPayout / (1 - routePct));
    }
    return quote;
  }

  function fmtLocal(amount, currency, symbol) {
    var digits = (currency === "IDR" || currency === "VND") ? 0 : 2;
    var value = amount.toFixed(digits).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return (symbol || "") + value;
  }

  /* ---------------------------------------------------------------- calculator */
  function initCalculator() {
    var form = document.getElementById("calc-form");
    var platformSel = document.getElementById("platform");
    var routeSel = document.getElementById("route");
    var feeInput = document.getElementById("fee");
    var amountInput = document.getElementById("amount");
    var wdInput = document.getElementById("wdfee");
    var wdPctInput = document.getElementById("wdpct");
    var fxInput = document.getElementById("fx");
    var countrySel = document.getElementById("country");
    var routeNote = document.getElementById("route-note");
    var feeNote = document.getElementById("fee-note");
    var chips = document.getElementById("fee-chips");
    if (!form || !platformSel || !routeSel || !feeInput || !amountInput || !wdInput || !fxInput) { return; }

    var platform = null;
    var route = null;

    function platforms() { return PM.platforms || []; }

    function findPlatform(slug) {
      var list = platforms();
      for (var i = 0; i < list.length; i++) { if (list[i].slug === slug) { return list[i]; } }
      return null;
    }

    function findRoute(p, id) {
      if (!p || !p.routes) { return null; }
      for (var i = 0; i < p.routes.length; i++) { if (p.routes[i].id === id) { return p.routes[i]; } }
      return null;
    }

    function fillRoutes(p, preferred) {
      routeSel.innerHTML = "";
      var chosen = null;
      for (var i = 0; i < p.routes.length; i++) {
        var r = p.routes[i];
        var opt = document.createElement("option");
        opt.value = r.id;
        opt.textContent = r.label;
        routeSel.appendChild(opt);
        if (r.id === preferred) { chosen = r; }
      }
      if (!chosen && p.routes.length) { chosen = p.routes[0]; }
      if (chosen) { routeSel.value = chosen.id; }
      return chosen;
    }

    function showRoute(r) {
      route = r;
      if (!r) { return; }
      wdInput.value = flatFee(r).toString();
      if (wdPctInput) { wdPctInput.value = num(r.pct, 0).toString(); }
      fxInput.value = num(r.fx_pct, 0).toString();
      if (routeNote) {
        var label = r.fixed === null || r.fixed === undefined
          ? "The fee on this route is not published by the platform. " + money(flatFee(r)) + " is our placeholder - replace it with the figure on your withdrawal screen."
          : "";
        routeNote.textContent = (label + " " + (r.note || "")).trim();
      }
    }

    function syncChips() {
      if (!chips) { return; }
      var buttons = chips.getElementsByTagName("button");
      var value = num(feeInput.value, 0);
      for (var i = 0; i < buttons.length; i++) {
        var b = buttons[i];
        if (num(b.getAttribute("data-fee"), -1) === value) { b.className = "on"; } else { b.className = ""; }
      }
    }

    function render() {
      if (!platform || !route) { return; }
      var amount = num(amountInput.value, 0);
      var feePct = num(feeInput.value, 0);
      var withdrawFee = num(wdInput.value, 0);
      var withdrawPct = wdPctInput ? num(wdPctInput.value, 0) : num(route.pct, 0);
      var fxPct = num(fxInput.value, 0);
      /* A negative fee, or a 100% cut that leaves nothing to pay out, is not a real
         fee: say what to type instead of printing a negative payout or
         "platform takes -$100". */
      var badInput = null;
      if (feePct < 0 || feePct >= 100) {
        badInput = "The platform fee has to be between 0% and 100% (less than 100%).";
      } else if (withdrawFee < 0) {
        badInput = "The withdrawal fee cannot be negative - enter 0 or more.";
      } else if (withdrawPct < 0 || withdrawPct >= 100) {
        badInput = "The withdrawal percentage has to be between 0% and 100% (less than 100%).";
      } else if (fxPct < 0 || fxPct >= 100) {
        badInput = "The conversion rate has to be between 0% and 100% (less than 100%).";
      }
      var res = compute(amount, feePct, route, withdrawFee, fxPct, platform.fee_floor, withdrawPct);

      if (!isFinite(amount) || amount <= 0) {
        var blanks = ["out-net", "out-rate", "out-platform", "out-payout", "out-conv"];
        for (var bi = 0; bi < blanks.length; bi++) { document.getElementById(blanks[bi]).textContent = "—"; }
        document.getElementById("out-local").textContent = "";
        var emptyVerdict = document.getElementById("verdict");
        emptyVerdict.className = "verdict info";
        emptyVerdict.textContent = "Enter the amount the client pays (more than $0) to see what actually lands in your bank.";
        document.getElementById("out-detail").textContent = "Enter an invoice amount above $0 to see the platform fee, the withdrawal fee and the conversion cost.";
        var emptyTable = document.getElementById("calc-table");
        if (emptyTable && emptyTable.tBodies.length) {
          emptyTable.tBodies[0].innerHTML = '<tr><td colspan="6" class="muted">Enter an amount above $0 to compare every fee rate side by side.</td></tr>';
        }
        track("calc_run");
        return;
      }

      if (badInput) {
        var badBlanks = ["out-net", "out-rate", "out-platform", "out-payout", "out-conv"];
        for (var bk = 0; bk < badBlanks.length; bk++) { document.getElementById(badBlanks[bk]).textContent = "—"; }
        document.getElementById("out-local").textContent = "";
        var badVerdict = document.getElementById("verdict");
        badVerdict.className = "verdict info";
        badVerdict.textContent = badInput;
        document.getElementById("out-detail").textContent = "The fee fields take numbers within their stated range (percentages 0% to under 100%, withdrawal fee 0 or more). Fix the field above to see what lands in your bank.";
        var badTable = document.getElementById("calc-table");
        if (badTable && badTable.tBodies.length) {
          badTable.tBodies[0].innerHTML = '<tr><td colspan="6" class="muted">Fix the fee above to compare every fee rate side by side.</td></tr>';
        }
        track("calc_run");
        return;
      }

      document.getElementById("out-net").textContent = money(res.net);
      document.getElementById("out-rate").textContent = pct(res.netRate);
      document.getElementById("out-platform").textContent = pct(res.platformPct);
      document.getElementById("out-payout").textContent = pct(res.payoutCost / (amount || 1) * 100);
      document.getElementById("out-conv").textContent = pct(res.conversionPct);

      var localEl = document.getElementById("out-local");
      var countrySlug = countrySel ? countrySel.value : "";
      var country = null;
      for (var i = 0; i < (PM.countries || []).length; i++) {
        if (PM.countries[i].slug === countrySlug) { country = PM.countries[i]; }
      }
      if (country) {
        localEl.textContent = "about " + fmtLocal(res.net * country.fx, country.currency, country.symbol) +
          " at " + country.fx + " " + country.currency + " per USD";
      } else {
        localEl.textContent = "";
      }

      /* Payout size at which the whole withdrawal cost (the flat fee plus the
         percentage, using the fields as edited) is 5% of the payout - the same
         rule as threshold_payout() in build.py. null: the percentage alone is
         already at or over 5%, so no payout size passes; 0: no flat fee at all. */
      var withdrawShare = withdrawPct / 100;
      var threshold = withdrawShare >= 0.05
        ? null
        : (withdrawFee > 0 ? withdrawFee / (0.05 - withdrawShare) : 0);
      var verdict = document.getElementById("verdict");
      var share = res.payoutShare;
      var cls = share <= 5 ? "pass" : (share <= 10 ? "warn" : "fail");
      var underLimit = threshold === null
        ? (share <= 5
          ? "The " + pct(withdrawPct) + " percentage fee sits exactly at the 5% limit - only a cheaper route gets further under it."
          : "The " + pct(withdrawPct) + " percentage fee alone is over 5%, so batching cannot get this route under 5%.")
        : (threshold > 0
          ? "Any payout above " + money(threshold) + " keeps it under 5%."
          : "There is no flat withdrawal fee, so every payout stays under 5%.");
      var text = "";

      if (route.min && res.afterPlatform < route.min) {
        cls = "warn";
        text = "Below this route's minimum withdrawal of " + money(route.min) + ". You cannot pay out yet - " +
          "batch until the payout reaches " + money(route.min) + ", which also improves the fee ratio.";
      } else if (share <= 5) {
        text = "Passes the $20 test: the withdrawal fee is " + pct(share) + " of the " + money(res.afterPlatform) +
          " you are withdrawing. " + underLimit;
      } else if (share <= 10) {
        text = "Borderline: the withdrawal fee is " + pct(share) + " of the " + money(res.afterPlatform) +
          " you are withdrawing. " + (threshold === null ? underLimit : "The threshold on this route is " + money(threshold) + " - batching gets you there.");
      } else {
        text = "Fails the $20 test: the withdrawal fee is " + pct(share) + " of the " + money(res.afterPlatform) +
          " you are withdrawing. " + (threshold === null ? underLimit + " Switch route before you accept more work at this size." : "Batch to " + money(threshold) + " or switch route before you accept more work at this size.");
      }
      verdict.className = "verdict " + cls;
      verdict.textContent = text;

      document.getElementById("out-detail").textContent =
        "Platform takes " + money(res.platformFee) + " - withdrawal " + money(res.payoutCost) +
        " - conversion " + money(res.conversion) + ". Total lost " + money(amount - res.net) +
        " of " + money(amount) + " invoiced (" + pct(amount > 0 ? (amount - res.net) / amount * 100 : 0) + ").";

      renderMatrix(amount, route, withdrawFee, fxPct, feePct, withdrawPct);
      track("calc_run");
    }

    function renderMatrix(amount, r, withdrawFee, fxPct, feePct, withdrawPct) {
      var table = document.getElementById("calc-table");
      if (!table || !table.tBodies || !table.tBodies.length) { return; }
      var tbody = table.tBodies[0];
      var fees = [0, 5, 10, 15];
      if (fees.indexOf(feePct) === -1) { fees.push(feePct); }
      fees.sort(function (a, b) { return a - b; });
      var html = "";
      for (var i = 0; i < fees.length; i++) {
        var f = fees[i];
        var res = compute(amount, f, r, withdrawFee, fxPct, platform.fee_floor, withdrawPct);
        var quote = quoteForNet(amount, f, r, withdrawFee, fxPct, platform.fee_floor, withdrawPct);
        html += "<tr" + (f === feePct ? ' class="is-current"' : "") + ">" +
          "<td>" + f + "%</td>" +
          '<td class="num">' + money(res.platformFee) + "</td>" +
          '<td class="num">' + money(res.afterPlatform) + "</td>" +
          '<td class="num"><strong>' + money(res.net) + "</strong></td>" +
          '<td class="num">' + pct(res.netRate) + "</td>" +
          '<td class="num">' + money(quote) + "</td>" +
          "</tr>";
      }
      tbody.innerHTML = html;
    }

    platformSel.addEventListener("change", function () {
      platform = findPlatform(platformSel.value);
      if (!platform) { return; }
      feeInput.value = num(platform.default_fee, 0).toString();
      if (feeNote) { feeNote.textContent = platform.fee_note || ""; }
      var r = fillRoutes(platform, platform.default_route);
      showRoute(r);
      syncChips();
      render();
    });

    routeSel.addEventListener("change", function () {
      var r = findRoute(platform, routeSel.value);
      showRoute(r);
      render();
    });

    if (chips) {
      chips.addEventListener("click", function (event) {
        var target = event.target;
        if (target && target.getAttribute && target.getAttribute("data-fee") !== null) {
          feeInput.value = target.getAttribute("data-fee");
          syncChips();
          render();
        }
      });
    }

    var inputs = [amountInput, feeInput, wdInput, fxInput];
    if (wdPctInput) { inputs.push(wdPctInput); }
    for (var i = 0; i < inputs.length; i++) {
      inputs[i].addEventListener("input", function () { syncChips(); render(); });
    }
    if (countrySel) { countrySel.addEventListener("change", render); }
    form.addEventListener("submit", function (e) { e.preventDefault(); render(); });

    /* first paint */
    platform = findPlatform(platformSel.value) || platforms()[0];
    if (platform) {
      platformSel.value = platform.slug;
      if (feeNote) { feeNote.textContent = platform.fee_note || ""; }
      var initial = fillRoutes(platform, platform.default_route);
      showRoute(initial);
      feeInput.value = num(platform.default_fee, 0).toString();
      syncChips();
      render();
    }
  }

  /* ------------------------------------------------------------- fx rate editor */
  function initFxEditor() {
    var input = document.getElementById("fx-rate");
    if (!input) { return; }
    var nodes = document.querySelectorAll(".fx-conv");
    if (!nodes.length) { return; }

    function apply() {
      var rate = num(input.value, 0);
      for (var i = 0; i < nodes.length; i++) {
        if (!(rate > 0)) { nodes[i].textContent = "—"; continue; }
        var n = nodes[i];
        var usd = num(n.getAttribute("data-usd"), 0);
        var cur = n.getAttribute("data-cur") || "";
        var sym = n.getAttribute("data-symbol") || "";
        var dec = n.getAttribute("data-dec");
        n.textContent = dec === "0" ? (sym + Math.round(usd * rate).toLocaleString("en-US")) : fmtLocal(usd * rate, cur, sym);
      }
    }
    input.addEventListener("input", apply);
    input.addEventListener("change", apply);
  }

  /* ---------------------------------------------------------------- quote table */
  function initQuoteTable() {
    var table = document.getElementById("quote-table");
    var floor = document.getElementById("quote-floor");
    var hours = document.getElementById("quote-hours");
    if (!table || !floor || !hours) { return; }
    var fixed = num(table.getAttribute("data-fixed"), 0);
    var routePct = num(table.getAttribute("data-pct"), 0);
    var fxPct = num(table.getAttribute("data-fx"), 0);
    var feeFloor = num(table.getAttribute("data-floor"), 0);
    var currency = table.getAttribute("data-currency") || "";
    var symbol = table.getAttribute("data-symbol") || "";
    var rate = num(table.getAttribute("data-rate"), 0);

    function apply() {
      var floorValue = num(floor.value, 0);
      var hoursValue = num(hours.value, 0);
      var target = floorValue * hoursValue;
      var targetOk = floorValue > 0 && hoursValue > 0 && isFinite(target) && target > 0;
      var rows = table.tBodies[0].rows;
      for (var i = 0; i < rows.length; i++) {
        var row = rows[i];
        if (!targetOk) {
          setCell(row, "after", "—"); setCell(row, "net", "—"); setCell(row, "rate", "—");
          setCell(row, "quote", "—"); setCell(row, "quotelocal", "—");
          continue;
        }
        var fee = num(row.getAttribute("data-fee"), NaN);
        if (!isFinite(fee)) {
          var feeCell = row.cells && row.cells[0];
          fee = num(feeCell ? feeCell.textContent : "", 0);
        }
        var after = target - Math.max(target * fee / 100, feeFloor);
        var res = compute(target, fee, { pct: routePct }, fixed, fxPct, feeFloor);
        var quote = quoteForNet(target, fee, { pct: routePct }, fixed, fxPct, feeFloor);
        setCell(row, "after", money(after));
        setCell(row, "net", money(res.net));
        setCell(row, "rate", pct(res.netRate));
        setCell(row, "quote", money(quote));
        setCell(row, "quotelocal", rate > 0 ? fmtLocal(quote * rate, currency, symbol) : "-");
      }
    }

    function setCell(row, name, value) {
      var cell = row.querySelector('[data-cell="' + name + '"]');
      if (cell) { cell.textContent = value; }
    }

    floor.addEventListener("input", apply);
    hours.addEventListener("input", apply);
  }

  /* ------------------------------------------------------------------ analytics */
  var lastTrack = 0;
  function track(name) {
    var now = Date.now();
    if (now - lastTrack < 1500) { return; }
    lastTrack = now;
    if (window.dataLayer && typeof window.dataLayer.push === "function") {
      window.dataLayer.push({ event: name });
    }
  }

  function start() {
    if (PM) { initCalculator(); }
    initFxEditor();
    initQuoteTable();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
