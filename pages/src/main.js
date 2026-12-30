import Chart from 'chart.js/auto';

const $ = (id) => document.getElementById(id);

const html = document.documentElement;
const themeBtn = $('theme-switch');
function syncTheme() {
  const cur = html.getAttribute('data-bs-theme') || 'dark';
  themeBtn.textContent = cur === 'dark' ? 'Theme: Dark' : 'Theme: Light';
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.content = cur;
}
syncTheme();
themeBtn.addEventListener('click', () => {
  const next = html.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark';
  html.setAttribute('data-bs-theme', next);
  syncTheme();
  try {
    localStorage.setItem('proxy-tabler-theme', next);
  } catch (_) {}
});

// State mirroring Redis Sorted Sets: Map<clientId, Array<{ member: string, score: number }>>
const sortedSets = new Map();
let totalReqs = 0;
let okReqs = 0;
let blockedReqs = 0;
const recentLogs = [];

const buckets = Array.from({ length: 12 }, (_, i) => ({
  label: `-${(11 - i) * 2}s`,
  ok: 0,
  blocked: 0,
}));

const trafficChart = new Chart($('trafficChart').getContext('2d'), {
  type: 'bar',
  data: {
    labels: buckets.map((b) => b.label),
    datasets: [
      { label: '200 OK', data: buckets.map((b) => b.ok), backgroundColor: '#2fb344', borderRadius: 4 },
      { label: '429 Blocked', data: buckets.map((b) => b.blocked), backgroundColor: '#f76707', borderRadius: 4 },
    ],
  },
  options: {
    responsive: true,
    animation: false,
    scales: {
      x: { stacked: true, grid: { display: false } },
      y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } },
    },
  },
});

const outcomeChart = new Chart($('outcomeChart').getContext('2d'), {
  type: 'doughnut',
  data: {
    labels: ['200 OK', '429 Too Many Requests'],
    datasets: [{ data: [0, 0], backgroundColor: ['#2fb344', '#f76707'], borderWidth: 0 }],
  },
  options: { responsive: true, animation: false, cutout: '66%' },
});

function pruneClient(clientId, nowSec, windowSec) {
  const windowStart = nowSec - windowSec;
  const list = (sortedSets.get(clientId) || []).filter((e) => e.score > windowStart);
  sortedSets.set(clientId, list);
  return list;
}

// Faithful client-side implementation of RATE_LIMIT_LUA + _build_rate_limit_headers
function checkRateLimit(clientId, limit, windowSec) {
  const nowSec = Date.now() / 1000;
  const entries = pruneClient(clientId, nowSec, windowSec);
  const currentCount = entries.length;
  const ttl = windowSec + 1;

  if (currentCount < limit) {
    const salt = Math.random().toString(16).slice(2, 10);
    entries.push({ score: nowSec, member: `${nowSec.toFixed(3)}:${salt}` });
    sortedSets.set(clientId, entries);
    const remaining = Math.max(0, limit - currentCount - 1);
    const resetAt = nowSec + (ttl - 1);
    return { allowed: true, limit, remaining, resetAt, retryAfter: null };
  }

  const oldest = entries[0]?.score ?? nowSec;
  let retryAfter = oldest + (ttl - 1) - nowSec;
  if (retryAfter < 0) retryAfter = 1.0;
  return {
    allowed: false,
    limit,
    remaining: 0,
    resetAt: nowSec + retryAfter,
    retryAfter: Math.max(1.0, retryAfter),
  };
}

function fireRequests(count) {
  const clientId = $('sim-client').value;
  const limit = Math.max(2, Math.min(50, Number($('sim-limit').value) || 10));
  const windowSec = Math.max(3, Math.min(60, Number($('sim-window').value) || 15));
  const route = $('sim-route').value;

  let lastRes = null;
  for (let i = 0; i < count; i++) {
    lastRes = checkRateLimit(clientId, limit, windowSec);
    totalReqs++;
    const curBucket = buckets[buckets.length - 1];
    if (lastRes.allowed) {
      okReqs++;
      curBucket.ok++;
    } else {
      blockedReqs++;
      curBucket.blocked++;
    }
    const timeStr = new Date().toLocaleTimeString([], { hour12: false });
    recentLogs.unshift({
      time: timeStr,
      client: clientId,
      route,
      status: lastRes.allowed ? 200 : 429,
      detail: lastRes.allowed ? `rem=${lastRes.remaining}` : `retry=${Math.floor(lastRes.retryAfter) + 1}s`,
    });
    if (recentLogs.length > 25) recentLogs.pop();
  }

  if (lastRes) {
    renderLastResponse(clientId, route, lastRes);
  }
  refreshUI();
}

function renderLastResponse(clientId, route, res) {
  const pill = $('last-status-pill');
  const box = $('http-response-box');
  if (res.allowed) {
    pill.textContent = '200 OK';
    pill.className = 'badge bg-green-lt text-green';
    box.textContent = [
      `HTTP/1.1 200 OK`,
      `X-RateLimit-Limit: ${res.limit}`,
      `X-RateLimit-Remaining: ${res.remaining}`,
      `X-RateLimit-Reset: ${Math.floor(res.resetAt)}`,
      ``,
      `{"upstream": "${route}", "client": "${clientId}", "proxied": true}`,
    ].join('\n');
  } else {
    const retryHdr = Math.floor(res.retryAfter) + 1;
    pill.textContent = '429 TOO MANY REQUESTS';
    pill.className = 'badge bg-orange-lt text-orange';
    box.textContent = [
      `HTTP/1.1 429 Too Many Requests`,
      `X-RateLimit-Limit: ${res.limit}`,
      `X-RateLimit-Remaining: 0`,
      `X-RateLimit-Reset: ${Math.floor(res.resetAt)}`,
      `Retry-After: ${retryHdr}`,
      ``,
      `{"error": "rate_limit_exceeded", "retry_after": ${Math.floor(res.retryAfter)}}`,
    ].join('\n');
  }
}

function refreshUI() {
  const clientId = $('sim-client').value;
  const limit = Math.max(2, Math.min(50, Number($('sim-limit').value) || 10));
  const windowSec = Math.max(3, Math.min(60, Number($('sim-window').value) || 15));
  const nowSec = Date.now() / 1000;
  const entries = pruneClient(clientId, nowSec, windowSec);

  $('kpi-total').textContent = String(totalReqs);
  $('kpi-ok').textContent = String(okReqs);
  $('kpi-429').textContent = String(blockedReqs);
  $('kpi-slot').textContent = `${entries.length} / ${limit}`;

  if (entries.length >= limit && entries[0]) {
    const waitSec = Math.max(1, Math.ceil(entries[0].score + windowSec - nowSec));
    $('kpi-retry').textContent = `Window full — next slot opens in ~${waitSec}s`;
  } else {
    $('kpi-retry').textContent = `${Math.max(0, limit - entries.length)} request(s) remaining in window`;
  }

  $('redis-key-label').textContent = `ratelimit:${clientId}`;
  const chips = $('sorted-set-chips');
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  if (entries.length === 0) {
    chips.innerHTML = '<span class="text-secondary small">Empty Sorted Set (0 active scores inside window)</span>';
  } else {
    chips.innerHTML = entries
      .map((e) => {
        const age = Math.max(0, nowSec - e.score).toFixed(1);
        return `<span class="badge bg-blue-lt font-monospace">${esc(e.member)} (-${age}s)</span>`;
      })
      .join('');
  }

  $('proxy-log-body').innerHTML = recentLogs
    .map(
      (r) =>
        `<tr>
          <td>${esc(r.time)}</td>
          <td>${esc(r.client)}</td>
          <td>${esc(r.route)}</td>
          <td><span class="badge ${r.status === 200 ? 'bg-green-lt' : 'bg-orange-lt'}">${r.status}</span></td>
          <td>${esc(r.detail)}</td>
        </tr>`
    )
    .join('');

  trafficChart.data.datasets[0].data = buckets.map((b) => b.ok);
  trafficChart.data.datasets[1].data = buckets.map((b) => b.blocked);
  trafficChart.update('none');

  outcomeChart.data.datasets[0].data = [okReqs, blockedReqs];
  outcomeChart.update('none');
}

// Slide chart timeline every 2s and keep sorted sets cleanly pruned
setInterval(() => {
  buckets.shift();
  buckets.push({ label: new Date().toLocaleTimeString([], { hour12: false }), ok: 0, blocked: 0 });
  trafficChart.data.labels = buckets.map((b) => b.label);
  refreshUI();
}, 2000);

setInterval(refreshUI, 250);

$('btn-one').addEventListener('click', () => fireRequests(1));
$('btn-burst').addEventListener('click', () => fireRequests(5));
$('btn-flood').addEventListener('click', () => fireRequests(12));
$('btn-reset').addEventListener('click', () => {
  sortedSets.clear();
  totalReqs = 0;
  okReqs = 0;
  blockedReqs = 0;
  recentLogs.length = 0;
  buckets.forEach((b) => {
    b.ok = 0;
    b.blocked = 0;
  });
  $('last-status-pill').textContent = 'Idle';
  $('last-status-pill').className = 'badge bg-secondary-lt';
  $('http-response-box').textContent = 'Click "Send 1 Request" or "Send Burst (x5)" to execute RATE_LIMIT_LUA rules.';
  refreshUI();
});
$('sim-client').addEventListener('change', refreshUI);
$('sim-limit').addEventListener('input', refreshUI);
$('sim-window').addEventListener('input', refreshUI);

refreshUI();
