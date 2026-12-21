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
  var isOnCountdownSide = false;
  var syncedBaseUtcMs = null;
  var syncedBasePerfMs = null;
  var tickTimerId = null;
  var fireworksController = null;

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
      if (isOnCountdownSide && fireworksController) {
        fireworksController.start();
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
        isOnCountdownSide = true;
        stage.setAttribute("data-state", "flipped");
        renderCountdown();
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

  // Subtle fireworks canvas triggered on arrival at zero while on the countdown side
  function initFireworks() {
    var canvas = document.getElementById("fireworks");
    if (!canvas) {
      return null;
    }
    var ctx = canvas.getContext("2d");
    if (!ctx) {
      return null;
    }

    var prefersReduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var PALETTE = [
      [248, 247, 243],
      [238, 224, 194],
      [219, 197, 152],
      [208, 210, 216]
    ];

    var width = 0;
    var height = 0;
    var rockets = [];
    var sparks = [];
    var running = false;
    var rafId = null;
    var launchTimerId = null;
    var volleyTimers = [];
    var lastTime = 0;

    function resize() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function pickColor() {
      return PALETTE[Math.floor(Math.random() * PALETTE.length)];
    }

    function pickTargetPoint() {
      // Frame bursts around the upper sky and sides so they remain visible around the card.
      var useSide = width >= 640 && Math.random() < 0.55;
      var targetX;
      var targetY;

      if (useSide) {
        var onLeft = Math.random() < 0.5;
        targetX = onLeft
          ? width * (0.1 + Math.random() * 0.2)
          : width * (0.7 + Math.random() * 0.2);
        targetY = height * (0.16 + Math.random() * 0.42);
      } else {
        targetX = width * (0.12 + Math.random() * 0.76);
        targetY = height * (0.08 + Math.random() * 0.22);
      }

      return { x: targetX, y: targetY };
    }

    function launchRocket() {
      var target = pickTargetPoint();
      var startX = target.x + (Math.random() - 0.5) * Math.min(90, width * 0.14);
      startX = Math.max(24, Math.min(width - 24, startX));
      var startY = height + 8;
      var duration = 0.58 + Math.random() * 0.26;
      var gravity = 280;
      var vy = (target.y - startY - 0.5 * gravity * duration * duration) / duration;
      var vx = (target.x - startX) / duration;

      rockets.push({
        x: startX,
        y: startY,
        vx: vx,
        vy: vy,
        gravity: gravity,
        age: 0,
        fuse: duration,
        color: pickColor(),
        trail: []
      });
    }

    function spawnBurst(x, y, baseColor) {
      var roll = Math.random();
      var isDouble = roll < 0.28;
      var isWillow = roll >= 0.28 && roll < 0.56;
      var count = isWillow ? 34 : 42;
      if (width >= 768) {
        count += 14;
      }
      var maxSpeed = Math.min(width, height) * (isWillow ? 0.22 : 0.27);
      maxSpeed = Math.max(90, Math.min(maxSpeed, 210));
      var secondaryColor = pickColor();

      for (var i = 0; i < count; i += 1) {
        var angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.14;
        var speed = maxSpeed * (isWillow ? 0.48 + Math.random() * 0.52 : 0.65 + Math.random() * 0.35);
        sparks.push({
          x: x,
          y: y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          drag: isWillow ? 0.962 : 0.948,
          gravity: isWillow ? 150 : 112,
          life: 0,
          maxLife: isWillow ? 1.55 + Math.random() * 0.55 : 0.95 + Math.random() * 0.45,
          size: isWillow ? 1.35 + Math.random() * 0.9 : 1.5 + Math.random() * 1.1,
          color: baseColor,
          trail: []
        });
      }

      if (isDouble) {
        var innerCount = Math.round(count * 0.45);
        for (var j = 0; j < innerCount; j += 1) {
          var innerAngle = (Math.PI * 2 * j) / innerCount + (Math.random() - 0.5) * 0.18;
          var innerSpeed = maxSpeed * (0.34 + Math.random() * 0.16);
          sparks.push({
            x: x,
            y: y,
            vx: Math.cos(innerAngle) * innerSpeed,
            vy: Math.sin(innerAngle) * innerSpeed,
            drag: 0.944,
            gravity: 100,
            life: 0,
            maxLife: 0.8 + Math.random() * 0.3,
            size: 1.3 + Math.random() * 0.7,
            color: secondaryColor,
            trail: []
          });
        }
      }
    }

    function drawStaticCelebration() {
      ctx.clearRect(0, 0, width, height);
      var centers = [
        { x: width * 0.2, y: height * 0.18, r: Math.min(width * 0.14, 72) },
        { x: width * 0.8, y: height * 0.2, r: Math.min(width * 0.14, 68) }
      ];
      for (var c = 0; c < centers.length; c += 1) {
        var center = centers[c];
        var dots = 18;
        var col = PALETTE[c % PALETTE.length];
        for (var i = 0; i < dots; i += 1) {
          var a = (Math.PI * 2 * i) / dots;
          var dx = center.x + Math.cos(a) * center.r;
          var dy = center.y + Math.sin(a) * center.r;
          ctx.beginPath();
          ctx.arc(dx, dy, 1.5, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(" + col[0] + "," + col[1] + "," + col[2] + ",0.55)";
          ctx.fill();
        }
      }
    }

    function scheduleNextLaunch() {
      if (!running || document.hidden) {
        return;
      }
      var wait = 950 + Math.random() * 900;
      launchTimerId = window.setTimeout(function () {
        if (!running || document.hidden) {
          return;
        }
        launchRocket();
        if (Math.random() < 0.32) {
          var pairTimer = window.setTimeout(function () {
            if (running && !document.hidden) {
              launchRocket();
            }
          }, 220 + Math.random() * 180);
          volleyTimers.push(pairTimer);
        }
        scheduleNextLaunch();
      }, wait);
    }

    function frame(now) {
      var dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      ctx.clearRect(0, 0, width, height);

      // Update and draw rockets
      for (var r = rockets.length - 1; r >= 0; r -= 1) {
        var rocket = rockets[r];
        rocket.trail.push({ x: rocket.x, y: rocket.y });
        if (rocket.trail.length > 6) {
          rocket.trail.shift();
        }

        rocket.age += dt;
        rocket.vy += rocket.gravity * dt;
        rocket.x += rocket.vx * dt;
        rocket.y += rocket.vy * dt;

        var rc = rocket.color;
        if (rocket.trail.length > 1) {
          for (var t = 1; t < rocket.trail.length; t += 1) {
            var segAlpha = (t / rocket.trail.length) * 0.55;
            ctx.beginPath();
            ctx.moveTo(rocket.trail[t - 1].x, rocket.trail[t - 1].y);
            ctx.lineTo(rocket.trail[t].x, rocket.trail[t].y);
            ctx.strokeStyle = "rgba(" + rc[0] + "," + rc[1] + "," + rc[2] + "," + segAlpha.toFixed(3) + ")";
            ctx.lineWidth = 1.4;
            ctx.stroke();
          }
        }

        ctx.beginPath();
        ctx.arc(rocket.x, rocket.y, 1.8, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(" + rc[0] + "," + rc[1] + "," + rc[2] + ",0.92)";
        ctx.fill();

        if (rocket.age >= rocket.fuse) {
          spawnBurst(rocket.x, rocket.y, rocket.color);
          rockets.splice(r, 1);
        }
      }

      // Update and draw burst sparks
      var dragScale = dt * 60;
      for (var s = sparks.length - 1; s >= 0; s -= 1) {
        var spark = sparks[s];
        spark.trail.push({ x: spark.x, y: spark.y });
        if (spark.trail.length > 6) {
          spark.trail.shift();
        }

        var factor = Math.pow(spark.drag, dragScale);
        spark.vx *= factor;
        spark.vy = spark.vy * factor + spark.gravity * dt;
        spark.x += spark.vx * dt;
        spark.y += spark.vy * dt;
        spark.life += dt;

        if (spark.life >= spark.maxLife) {
          sparks.splice(s, 1);
          continue;
        }

        var progress = spark.life / spark.maxLife;
        var alpha = Math.pow(1 - progress, 1.55);
        var sc = spark.color;

        if (spark.trail.length > 1) {
          for (var k = 1; k < spark.trail.length; k += 1) {
            var tailAlpha = alpha * (k / spark.trail.length) * 0.52;
            ctx.beginPath();
            ctx.moveTo(spark.trail[k - 1].x, spark.trail[k - 1].y);
            ctx.lineTo(spark.trail[k].x, spark.trail[k].y);
            ctx.strokeStyle = "rgba(" + sc[0] + "," + sc[1] + "," + sc[2] + "," + tailAlpha.toFixed(3) + ")";
            ctx.lineWidth = spark.size * 0.72;
            ctx.stroke();
          }
        }

        ctx.beginPath();
        ctx.arc(spark.x, spark.y, spark.size * (1 - progress * 0.35), 0, Math.PI * 2);
        ctx.fillStyle = "rgba(" + sc[0] + "," + sc[1] + "," + sc[2] + "," + alpha.toFixed(3) + ")";
        ctx.fill();
      }

      if (running) {
        rafId = window.requestAnimationFrame(frame);
      }
    }

    function clearPendingTimers() {
      if (launchTimerId !== null) {
        window.clearTimeout(launchTimerId);
        launchTimerId = null;
      }
      for (var i = 0; i < volleyTimers.length; i += 1) {
        window.clearTimeout(volleyTimers[i]);
      }
      volleyTimers.length = 0;
    }

    resize();
    window.addEventListener("resize", function () {
      resize();
      if (running && prefersReduced) {
        drawStaticCelebration();
      }
    });

    document.addEventListener("visibilitychange", function () {
      if (!running || prefersReduced) {
        return;
      }
      if (document.hidden) {
        clearPendingTimers();
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else if (rafId === null) {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(frame);
        scheduleNextLaunch();
      }
    });

    return {
      start: function () {
        if (running) {
          return;
        }
        running = true;
        resize();

        if (prefersReduced) {
          drawStaticCelebration();
          return;
        }

        // Launch an immediate opening volley to frame the reveal.
        launchRocket();
        volleyTimers.push(window.setTimeout(function () {
          if (running && !document.hidden) {
            launchRocket();
          }
        }, 210));
        volleyTimers.push(window.setTimeout(function () {
          if (running && !document.hidden) {
            launchRocket();
          }
        }, 480));

        lastTime = performance.now();
        rafId = window.requestAnimationFrame(frame);
        scheduleNextLaunch();
      }
    };
  }

  fireworksController = initFireworks();
  initSnow();
})();
