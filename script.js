(function () {
  "use strict";

  var READING_DURATION_MS = 7000;
  var OPEN_SETTLE_DELAY_MS = 560;
  var TARGET_EPOCH_MS = Date.parse("2027-01-01T00:00:00+02:00");
  var RESYNC_INTERVAL_MS = 10 * 60 * 1000;

  var TIME_ENDPOINTS = [
    "https://time.now/developer/api/timezone/Africa/Cairo",
    "https://www.worldclock.com/?wc_api=time&tz=Africa/Cairo"
  ];

  var stage = document.getElementById("stage");
  var envelopeBtn = document.getElementById("envelopeBtn");
  var paperScene = document.getElementById("paperScene");
  var progressFill = document.getElementById("progressFill");
  var countdownGrid = document.getElementById("countdownGrid");
  var arrivedMessage = document.getElementById("arrivedMessage");
  var paperFooter = document.getElementById("paperFooter");

  var cdDays = document.getElementById("cdDays");
  var cdHours = document.getElementById("cdHours");
  var cdMinutes = document.getElementById("cdMinutes");
  var cdSeconds = document.getElementById("cdSeconds");

  var hasOpened = false;
  var syncedBaseUtcMs = null;
  var syncedBasePerfMs = null;
  var tickTimerId = null;

  function parseIsoTimestamp(raw) {
    if (typeof raw !== "string") {
      return NaN;
    }
    var normalized = raw.replace(/(\.\d{3})\d+/, "$1");
    return Date.parse(normalized);
  }

  function extractServerUtcMs(payload) {
    if (!payload || typeof payload !== "object") {
      return NaN;
    }
    if (typeof payload.utc_datetime === "string") {
      var utcParsed = parseIsoTimestamp(payload.utc_datetime);
      if (!Number.isNaN(utcParsed)) {
        return utcParsed;
      }
    }
    if (typeof payload.datetime === "string") {
      var localParsed = parseIsoTimestamp(payload.datetime);
      if (!Number.isNaN(localParsed)) {
        return localParsed;
      }
    }
    if (typeof payload.unixtime === "number" && Number.isFinite(payload.unixtime)) {
      return payload.unixtime * 1000;
    }
    return NaN;
  }

  function fetchEndpointTime(url) {
    var controller = typeof AbortController === "function" ? new AbortController() : null;
    var timeoutId = window.setTimeout(function () {
      if (controller) {
        controller.abort();
      }
    }, 6000);

    var reqStart = performance.now();

    return fetch(url, {
      method: "GET",
      cache: "no-store",
      signal: controller ? controller.signal : undefined
    })
      .then(function (response) {
        if (!response.ok) {
          throw new Error("HTTP " + response.status);
        }
        return response.json();
      })
      .then(function (data) {
        var reqEnd = performance.now();
        var serverUtcMs = extractServerUtcMs(data);
        if (Number.isNaN(serverUtcMs)) {
          throw new Error("Invalid time payload");
        }
        return {
          utcMs: serverUtcMs,
          perfMs: (reqStart + reqEnd) / 2
        };
      })
      .finally(function () {
        window.clearTimeout(timeoutId);
      });
  }

  function syncClock() {
    var index = 0;

    function tryNext() {
      if (index >= TIME_ENDPOINTS.length) {
        return Promise.resolve();
      }
      var url = TIME_ENDPOINTS[index];
      index += 1;

      return fetchEndpointTime(url)
        .then(function (sample) {
          syncedBaseUtcMs = sample.utcMs;
          syncedBasePerfMs = sample.perfMs;
          renderCountdown();
        })
        .catch(function () {
          return tryNext();
        });
    }

    return tryNext();
  }

  function getNowUtcMs() {
    if (syncedBaseUtcMs !== null && syncedBasePerfMs !== null) {
      return syncedBaseUtcMs + (performance.now() - syncedBasePerfMs);
    }
    return Date.now();
  }

  function padTwo(value) {
    return value < 10 ? "0" + String(value) : String(value);
  }

  function renderCountdown() {
    var remainingMs = TARGET_EPOCH_MS - getNowUtcMs();

    if (remainingMs <= 0) {
      countdownGrid.hidden = true;
      arrivedMessage.hidden = false;
      paperFooter.textContent = "Happy new year";
      if (tickTimerId !== null) {
        window.clearTimeout(tickTimerId);
        tickTimerId = null;
      }
      return;
    }

    countdownGrid.hidden = false;
    arrivedMessage.hidden = true;
    paperFooter.textContent = "Until the new year";

    var totalSeconds = Math.floor(remainingMs / 1000);
    var days = Math.floor(totalSeconds / 86400);
    var hours = Math.floor((totalSeconds % 86400) / 3600);
    var minutes = Math.floor((totalSeconds % 3600) / 60);
    var seconds = totalSeconds % 60;

    cdDays.textContent = padTwo(days);
    cdHours.textContent = padTwo(hours);
    cdMinutes.textContent = padTwo(minutes);
    cdSeconds.textContent = padTwo(seconds);
  }

  function scheduleNextTick() {
    if (tickTimerId !== null) {
      window.clearTimeout(tickTimerId);
    }
    var remainingMs = TARGET_EPOCH_MS - getNowUtcMs();
    if (remainingMs <= 0) {
      renderCountdown();
      return;
    }
    renderCountdown();
    var delay = (remainingMs % 1000) || 1000;
    tickTimerId = window.setTimeout(scheduleNextTick, delay + 16);
  }

  function openLetter() {
    if (hasOpened) {
      return;
    }
    hasOpened = true;
    envelopeBtn.disabled = true;
    stage.setAttribute("data-state", "opening");

    window.setTimeout(function () {
      stage.setAttribute("data-state", "reading");
      paperScene.setAttribute("aria-hidden", "false");

      window.requestAnimationFrame(function () {
        window.requestAnimationFrame(function () {
          progressFill.classList.add("is-running");
        });
      });

      window.setTimeout(function () {
        renderCountdown();
        stage.setAttribute("data-state", "flipped");
      }, READING_DURATION_MS);
    }, OPEN_SETTLE_DELAY_MS);
  }

  envelopeBtn.addEventListener("click", openLetter);

  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) {
      syncClock();
      scheduleNextTick();
    }
  });

  // Always start closed on page load and begin silent clock sync immediately.
  renderCountdown();
  syncClock();
  scheduleNextTick();
  window.setInterval(syncClock, RESYNC_INTERVAL_MS);

  // Subtle snowfall canvas
  function initSnow() {
    var canvas = document.getElementById("snow");
    if (!canvas) {
      return;
    }
    var ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }

    var prefersReduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var width = 0;
    var height = 0;
    var flakes = [];
    var rafId = null;
    var lastTime = performance.now();

    function createFlake(initial) {
      var depth = Math.random();
      return {
        x: Math.random() * width,
        y: initial ? Math.random() * height : -10 - Math.random() * 40,
        r: 0.75 + depth * 1.9,
        speedY: 16 + depth * 32,
        driftAmp: 8 + depth * 18,
        driftFreq: 0.35 + Math.random() * 0.45,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.14 + depth * 0.46
      };
    }

    function resize() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      var targetCount = Math.max(36, Math.min(96, Math.round((width * height) / 14000)));
      while (flakes.length < targetCount) {
        flakes.push(createFlake(true));
      }
      if (flakes.length > targetCount) {
        flakes.length = targetCount;
      }
    }

    function drawStatic() {
      ctx.clearRect(0, 0, width, height);
      for (var i = 0; i < flakes.length; i += 1) {
        var f = flakes[i];
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(246, 245, 241, " + f.alpha.toFixed(3) + ")";
        ctx.fill();
      }
    }

    function frame(now) {
      var dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      var elapsed = now / 1000;

      ctx.clearRect(0, 0, width, height);

      for (var i = 0; i < flakes.length; i += 1) {
        var f = flakes[i];
        f.y += f.speedY * dt;
        var swayX = f.x + Math.sin(elapsed * f.driftFreq + f.phase) * f.driftAmp;

        if (f.y > height + 12) {
          var next = createFlake(false);
          f.x = next.x;
          f.y = next.y;
          f.r = next.r;
          f.speedY = next.speedY;
          f.driftAmp = next.driftAmp;
          f.driftFreq = next.driftFreq;
          f.phase = next.phase;
          f.alpha = next.alpha;
        }

        ctx.beginPath();
        ctx.arc(swayX, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(246, 245, 241, " + f.alpha.toFixed(3) + ")";
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(frame);
    }

    resize();
    window.addEventListener("resize", resize);

    if (prefersReduced) {
      drawStatic();
      return;
    }

    lastTime = performance.now();
    rafId = window.requestAnimationFrame(frame);

    document.addEventListener("visibilitychange", function () {
      if (document.hidden && rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      } else if (!document.hidden && rafId === null) {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(frame);
      }
    });
  }

  initSnow();
})();
