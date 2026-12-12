"use strict";

/* 寻址 — interface and interactions */

var app = document.getElementById("app");
var searchForm = document.getElementById("searchForm");
var queryInput = document.getElementById("queryInput");
var clearButton = document.getElementById("clearButton");
var submitButton = document.getElementById("submitButton");
var fieldMessage = document.getElementById("fieldMessage");
var offlineNote = document.getElementById("offlineNote");
var output = document.getElementById("output");
var capabilities = document.getElementById("capabilities");
var recentHome = document.getElementById("recentHome");
var recentList = document.getElementById("recentList");
var clearRecentButton = document.getElementById("clearRecentButton");
var historyButton = document.getElementById("historyButton");
var historyDot = document.getElementById("historyDot");
var brandButton = document.getElementById("brandButton");
var myIpButton = document.getElementById("myIpButton");
var quickRow = document.getElementById("quickRow");
var historySheet = document.getElementById("historySheet");
var sheetScrim = document.getElementById("sheetScrim");
var closeHistoryButton = document.getElementById("closeHistoryButton");
var clearHistoryButton = document.getElementById("clearHistoryButton");
var historyList = document.getElementById("historyList");
var historyEmpty = document.getElementById("historyEmpty");
var sheetFoot = document.getElementById("sheetFoot");
var toast = document.getElementById("toast");
var toastText = document.getElementById("toastText");
var installCard = document.getElementById("installCard");
var installButton = document.getElementById("installButton");
var regionNames = null;
var deferredInstallPrompt = null;

function icon(name, extraClass) {
  return '<svg class="icon' + (extraClass ? " " + extraClass : "") + '" aria-hidden="true"><use href="#' + name + '"/></svg>';
}

function displayIp(ip) {
  var escaped = escapeHtml(ip);
  if (String(ip).indexOf(":") === -1) return escaped;
  return escaped.split(":").join(":<wbr>");
}

function notifyNativeState() {
  if (!window.Android) return;
  try {
    if (typeof window.Android.setSheetOpen === "function") {
      window.Android.setSheetOpen(Boolean(state.sheetOpen));
    }
    if (typeof window.Android.setHasResult === "function") {
      window.Android.setHasResult(app.classList.contains("has-result"));
    }
  } catch (error) {
    /* older builds do not expose state hooks */
  }
}

function tagInfoForParsed(parsed) {
  if (parsed.kind === "domain") return { className: "tag-domain", label: "DOMAIN" };
  if (parsed.kind === "ipv6") return { className: "tag-ipv6", label: "IPv6" };
  return { className: "tag-ipv4", label: "IPv4" };
}

function shareButton() {
  return '<button class="ghost-icon" type="button" data-share aria-label="分享查询结果">' + icon("i-share") + '</button>';
}

function copyIconButton(value, label) {
  return '<button class="ghost-icon" type="button" data-copy="' + escapeHtml(value) + '" aria-label="' + escapeHtml(label) + '">' + icon("i-copy") + '</button>';
}

function countryLabel(country, countryCode) {
  var source = String(country || "").trim();
  if (source && /[\u4e00-\u9fff]/.test(source)) return source;
  var code = String(countryCode || "").toUpperCase();
  if (/^[A-Z]{2}$/.test(code) && typeof Intl !== "undefined" && Intl.DisplayNames) {
    try {
      if (!regionNames) regionNames = new Intl.DisplayNames(["zh-CN"], { type: "region" });
      var translated = regionNames.of(code);
      if (translated && translated !== code) return translated;
    } catch (error) {
      /* fall back to the API value */
    }
  }
  return source || code;
}

function sourceLabel(sources) {
  return (sources || []).filter(Boolean).join(" · ") || "公共数据源";
}

function statMarkup(label, valueHtml, options) {
  var settings = options || {};
  var classes = "stat" + (settings.wide ? " wide" : "") + (settings.className ? " " + settings.className : "");
  var valueClasses = "stat-value" + (settings.mono ? " mono" : "");
  var sub = settings.sub ? '<span class="stat-sub">' + settings.sub + '</span>' : "";
  return '<div class="' + classes + '"><div class="stat-label">' + escapeHtml(label) + '</div><div class="' + valueClasses + '">' + valueHtml + sub + '</div></div>';
}

function reverseSkeletonMarkup() {
  return '<div class="domain-cloud" aria-hidden="true">'
    + '<span class="skeleton" style="width:72px;height:24px;border-radius:6px"></span>'
    + '<span class="skeleton" style="width:96px;height:24px;border-radius:6px"></span>'
    + '<span class="skeleton" style="width:58px;height:24px;border-radius:6px"></span>'
    + '<span class="skeleton" style="width:84px;height:24px;border-radius:6px"></span>'
    + '</div>';
}

/* ---------------- loading / result state ---------------- */

function clearLoadingTimers() {
  (state.loadingTimers || []).forEach(function (timer) {
    window.clearTimeout(timer);
  });
  state.loadingTimers = [];
}

function finishLoading(seq) {
  if (seq !== state.seq) return;
  state.loading = false;
  searchForm.classList.remove("is-busy");
  submitButton.disabled = false;
  output.setAttribute("aria-busy", "false");
  clearLoadingTimers();
}

function renderLoading(parsed) {
  clearLoadingTimers();
  var tag = tagInfoForParsed(parsed);
  var detail = parsed.kind === "domain"
    ? "正在向 AliDNS 查询解析记录…"
    : "正在查询归属地与 PTR 记录…";
  var slowDetail = parsed.kind === "domain"
    ? "仍在等待 DNS 响应，网络可能有点慢…"
    : "归属地接口响应较慢，仍在等待…";
  var markup = [];
  markup.push('<section class="panel loading-panel" aria-label="正在查询">');
  markup.push('<div class="result-top"><span class="tag ' + tag.className + '">' + tag.label + '</span><span class="source-name">QUERYING</span></div>');
  markup.push('<h2 class="loading-title">' + escapeHtml(parsed.display) + '</h2>');
  markup.push('<div class="loading-status"><span class="spinner"></span><span data-loading-text>' + detail + '</span></div>');
  markup.push('<div class="skeleton-stack" aria-hidden="true">');
  markup.push('<div class="skeleton skeleton-line"></div>');
  markup.push('<div class="skeleton skeleton-line short"></div>');
  markup.push('<div class="skeleton skeleton-row"></div>');
  markup.push('<div class="skeleton skeleton-row"></div>');
  markup.push('</div>');
  markup.push('<p class="loading-hint">公开数据仅供网络排查与参考</p>');
  markup.push('</section>');
  output.innerHTML = markup.join("");
  output.setAttribute("aria-busy", "true");
  state.loadingTimers.push(window.setTimeout(function () {
    var target = output.querySelector("[data-loading-text]");
    if (target) target.textContent = slowDetail;
  }, 4200));
}

function scrollToOutput() {
  window.requestAnimationFrame(function () {
    var rect = output.getBoundingClientRect();
    if (!rect.height) return;
    var top = window.pageYOffset + rect.top - 13;
    if (top < 0) top = 0;
    var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: top, behavior: reduceMotion ? "auto" : "smooth" });
  });
}

/* ---------------- history views ---------------- */

function renderHistory() {
  var items = state.history || [];
  var markup = [];
  items.forEach(function (item, index) {
    var kindLabel = item.kind === "domain" ? "域名" : "IP";
    var kindClass = item.kind === "domain" ? "" : " is-ip";
    markup.push('<div class="history-item">');
    markup.push('<button class="history-main" type="button" data-history-index="' + index + '" aria-label="查询 ' + escapeHtml(item.label) + '">');
    markup.push('<span class="history-kind' + kindClass + '">' + kindLabel + '</span>');
    markup.push('<span class="history-name">' + escapeHtml(item.label) + '</span>');
    markup.push('<span class="history-time">' + escapeHtml(relativeTime(item.at)) + '</span>');
    markup.push('</button>');
    markup.push('<button class="history-remove" type="button" data-remove-history="' + index + '" aria-label="删除这条记录">' + icon("i-x") + '</button>');
    markup.push('</div>');
  });
  historyList.innerHTML = markup.join("");
  historyEmpty.hidden = items.length > 0;
  clearHistoryButton.hidden = items.length === 0;
  sheetFoot.hidden = items.length === 0;
  historyDot.hidden = items.length === 0;
}

function renderRecent() {
  var items = (state.history || []).slice(0, 4);
  var hasResult = app.classList.contains("has-result");
  recentHome.hidden = hasResult || items.length === 0;
  if (!items.length) {
    recentList.innerHTML = "";
    return;
  }
  var markup = [];
  items.forEach(function (item, index) {
    markup.push('<button class="recent-pill' + (item.kind === "ip" ? ' is-ip' : '') + '" type="button" data-recent-index="' + index + '">');
    markup.push('<span class="kind-dot"></span><span class="pill-name">' + escapeHtml(item.label) + '</span>');
    markup.push('</button>');
  });
  recentList.innerHTML = markup.join("");
}

/* ---------------- feedback helpers ---------------- */

function showToast(message, isError) {
  toastText.textContent = message;
  toast.classList.toggle("is-error", Boolean(isError));
  var use = toast.querySelector("use");
  if (use) use.setAttribute("href", isError ? "#i-alert" : "#i-check");
  toast.classList.add("is-visible");
  if (state.toastTimer) window.clearTimeout(state.toastTimer);
  state.toastTimer = window.setTimeout(function () {
    toast.classList.remove("is-visible");
  }, isError ? 2800 : 1800);
}

function setFieldError(message) {
  fieldMessage.textContent = message;
  fieldMessage.hidden = false;
  searchForm.classList.remove("shake");
  void searchForm.offsetWidth;
  searchForm.classList.add("shake");
  window.setTimeout(function () {
    searchForm.classList.remove("shake");
  }, 380);
}

function clearFieldError() {
  fieldMessage.hidden = true;
  fieldMessage.textContent = "";
}

function haptic() {
  try {
    if (navigator.vibrate) navigator.vibrate(7);
  } catch (error) {
    /* ignore */
  }
}

function fallbackCopy(text) {
  var area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.top = "-1000px";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.focus();
  area.select();
  area.setSelectionRange(0, area.value.length);
  var copied = false;
  try {
    copied = document.execCommand("copy");
  } catch (error) {
    copied = false;
  }
  document.body.removeChild(area);
  return copied;
}

async function copyText(text) {
  if (!text) return;
  if (window.Android && typeof window.Android.copy === "function") {
    try {
      window.Android.copy(String(text));
      showToast("已复制");
      haptic();
      return;
    } catch (error) {
      /* fall through to the browser API */
    }
  }
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(String(text));
      showToast("已复制");
      haptic();
      return;
    } catch (error) {
      /* fall through to execCommand */
    }
  }
  if (fallbackCopy(String(text))) {
    showToast("已复制");
    haptic();
  } else {
    showToast("复制失败，请长按选择", true);
  }
}

function buildShareText() {
  var data = state.lastResult;
  if (!data) return "";
  var lines = [];
  if (data.kind === "domain") {
    lines.push("寻址 · " + data.query);
    data.ips.forEach(function (item) {
      lines.push((item.version === 4 ? "IPv4  " : "IPv6  ") + item.ip);
    });
    if (data.cnames.length) lines.push("CNAME  " + data.cnames.join(" → "));
    lines.push("via AliDNS");
  } else if (data.kind === "ip") {
    var geo = data.geo || {};
    var place = uniqueStrings([
      countryLabel(geo.country, geo.countryCode),
      geo.region,
      geo.city
    ]);
    lines.push("寻址 · " + data.query);
    if (place.length) lines.push(place.join(" · "));
    if (geo.isp) lines.push("运营商  " + geo.isp);
    if (geo.asn) lines.push("ASN  " + geo.asn);
    if (data.ptr && data.ptr.names && data.ptr.names.length) {
      lines.push("PTR  " + data.ptr.names.slice(0, 3).join(", "));
    }
    if (data.reverse && data.reverse.domains && data.reverse.domains.length) {
      lines.push("同 IP 站点  " + data.reverse.domains.slice(0, 3).join(", "));
    }
    lines.push("数据仅供参考");
  } else if (data.kind === "local") {
    lines.push("寻址 · " + data.query);
    lines.push(data.addressType + " · 没有公网归属地");
  }
  return lines.join("\n");
}

async function shareCurrent() {
  var text = buildShareText();
  if (!text) return;
  if (window.Android && typeof window.Android.share === "function") {
    try {
      window.Android.share(String(text));
      return;
    } catch (error) {
      /* fall through */
    }
  }
  if (navigator.share) {
    try {
      await navigator.share({ title: "寻址", text: text });
      return;
    } catch (error) {
      if (error && error.name === "AbortError") return;
    }
  }
  await copyText(text);
}

/* ---------------- query results ---------------- */

function renderDomainResult(data) {
  var markup = [];
  var ipv4Count = data.ips.filter(function (item) { return item.version === 4; }).length;
  var ipv6Count = data.ips.length - ipv4Count;
  markup.push('<section class="panel" aria-labelledby="resultTitle">');
  markup.push('<div class="result-top"><span class="tag tag-domain">DOMAIN</span><div class="result-actions">' + shareButton() + '</div></div>');
  markup.push('<h2 class="result-title domain-title" id="resultTitle">' + escapeHtml(data.query) + '</h2>');
  markup.push('<p class="result-meta"><span>' + data.ips.length + ' 个解析地址</span><span class="meta-dot"></span><span>' + escapeHtml(formatElapsed(data.elapsed)) + '</span>');
  if (data.ttl) markup.push('<span class="meta-dot"></span><span>TTL ' + data.ttl + 's</span>');
  if (data.cnames.length) markup.push('<span class="meta-dot"></span><span class="meta-mint">CNAME</span>');
  markup.push('</p>');

  markup.push('<div class="block">');
  markup.push('<div class="block-head"><h3 class="block-label">' + icon("i-globe") + '解析地址<span class="count-label">' + (ipv4Count ? "IPv4 " + ipv4Count : "") + (ipv4Count && ipv6Count ? " · " : "") + (ipv6Count ? "IPv6 " + ipv6Count : "") + '</span></h3>');
  markup.push('<button class="link-button" type="button" data-copy-all>' + icon("i-copy") + '全部复制</button></div>');
  markup.push('<div class="ip-list">');
  data.ips.forEach(function (item) {
    var versionLabel = item.version === 4 ? "A" : "AAAA";
    var versionClass = item.version === 4 ? "" : " is-v6";
    markup.push('<div class="ip-item">');
    markup.push('<button class="ip-main" type="button" data-ip="' + escapeHtml(item.ip) + '" aria-label="查看 ' + escapeHtml(item.ip) + ' 的归属地">');
    markup.push('<span class="ip-version' + versionClass + '">' + versionLabel + '</span>');
    markup.push('<span class="ip-addr">' + displayIp(item.ip) + '</span>');
    markup.push('<span class="ip-cta">归属地' + icon("i-chevron") + '</span>');
    markup.push('</button>');
    markup.push('<button class="copy-button" type="button" data-copy="' + escapeHtml(item.ip) + '" aria-label="复制 ' + escapeHtml(item.ip) + '">' + icon("i-copy") + '</button>');
    markup.push('</div>');
  });
  markup.push('</div>');
  markup.push('</div>');

  if (data.cnames.length) {
    markup.push('<div class="alias-box"><div class="alias-title">' + icon("i-link") + 'CNAME 别名指向</div>');
    data.cnames.forEach(function (alias) {
      markup.push('<div class="alias-line"><span class="alias-arrow">↳</span><button class="alias-link" type="button" data-domain="' + escapeHtml(alias) + '">' + escapeHtml(alias) + '</button></div>');
    });
    markup.push('</div>');
  }

  if (data.servers.length) {
    markup.push('<details class="record-details"><summary><span class="record-summary-left">' + icon("i-server") + '名称服务器<span class="count-label">' + data.servers.length + '</span></span>' + icon("i-chevron") + '</summary>');
    markup.push('<div class="record-list">');
    data.servers.forEach(function (server) {
      markup.push('<div class="record-row"><span class="record-type">NS</span><span class="record-value">' + escapeHtml(server) + '</span></div>');
    });
    markup.push('</div></details>');
  }

  markup.push('<div class="panel-footer"><span>' + escapeHtml(formatElapsed(data.elapsed)) + ' · 公共 DNS</span><span class="source-name">ALIDNS</span></div>');
  markup.push('</section>');
  output.innerHTML = markup.join("");
}

function renderIpResult(data) {
  var geo = data.geo || {};
  var markup = [];
  var isV6 = data.ipKind === "ipv6";
  var country = countryLabel(geo.country, geo.countryCode);
  var locationParts = uniqueStrings([country, geo.region, geo.city]);
  if (!geo.city && geo.district) {
    locationParts = uniqueStrings(locationParts.concat([geo.district]));
  }
  if (!locationParts.length) locationParts = ["位置信息暂缺"];
  var flag = flagEmoji(geo.countryCode);
  var isp = geo.isp || "";
  var org = geo.org || "";
  var orgLine = uniqueStrings([isp, org]);
  var hasCoordinates = isFiniteNumber(geo.latitude) && isFiniteNumber(geo.longitude);
  var coordinateText = hasCoordinates ? geo.latitude + ", " + geo.longitude : "";
  var mapUrl = "";
  if (hasCoordinates) {
    mapUrl = "https://www.openstreetmap.org/?mlat=" + encodeURIComponent(geo.latitude)
      + "&mlon=" + encodeURIComponent(geo.longitude)
      + "#map=12/" + encodeURIComponent(geo.latitude) + "/" + encodeURIComponent(geo.longitude);
  }

  markup.push('<section class="panel" aria-labelledby="resultTitle">');
  markup.push('<div class="result-top"><span class="tag ' + (isV6 ? "tag-ipv6" : "tag-ipv4") + '">' + (isV6 ? "IPv6" : "IPv4") + '</span><div class="result-actions">' + shareButton() + copyIconButton(data.query, "复制 IP") + '</div></div>');
  markup.push('<div class="ip-identity">');
  markup.push('<div class="flag-badge" aria-hidden="true">' + (flag ? flag : icon("i-globe")) + '</div>');
  markup.push('<div class="ip-identity-main">');
  markup.push('<h2 class="ip-title" id="resultTitle">' + displayIp(data.query) + '</h2>');
  markup.push('<p class="ip-location">');
  locationParts.forEach(function (part, index) {
    if (index > 0) markup.push('<span class="location-sep"></span>');
    markup.push('<span>' + escapeHtml(part) + '</span>');
  });
  markup.push('</p>');
  if (orgLine.length) {
    markup.push('<p class="ip-org">' + icon("i-server") + '<span>' + escapeHtml(orgLine.join(" · ")) + '</span></p>');
  }
  markup.push('</div></div>');

  var stats = [];
  if (geo.asn) {
    stats.push(statMarkup("ASN", escapeHtml(geo.asn), { mono: true, className: "stat-asn" }));
  }
  if (geo.timezone) {
    var clock = localClock(geo.timezone);
    var offset = utcOffsetLabel(geo.timezone);
    var timeSub = [];
    if (clock) timeSub.push("当地 " + clock);
    if (offset) timeSub.push(offset);
    stats.push(statMarkup("时区", escapeHtml(geo.timezone), { mono: true, className: "stat-timezone", sub: escapeHtml(timeSub.join(" · ")) }));
  }
  if (hasCoordinates) {
    stats.push(statMarkup("坐标", escapeHtml(coordinateText), { wide: true, mono: true }));
  }
  if (stats.length) {
    if (stats.length === 1) {
      stats[0] = stats[0].replace('class="stat"', 'class="stat wide"');
    }
    markup.push('<div class="stats">' + stats.join("") + '</div>');
  }
  if (mapUrl) {
    markup.push('<a class="map-link" href="' + escapeHtml(mapUrl) + '" target="_blank" rel="noopener noreferrer"><span>' + icon("i-pin") + '在地图中查看</span>' + icon("i-external") + '</a>');
  }

  markup.push('<div class="reverse-block">');
  markup.push('<h3 class="section-title">' + icon("i-radar") + '反查域名</h3>');
  markup.push('<div class="reverse-card">');
  markup.push('<div class="reverse-label"><span class="label-left"><span class="reverse-dot"></span>PTR 主机名</span><span class="reverse-status">' + (data.ptr && data.ptr.ok ? data.ptr.names.length + " 个" : "未完成") + '</span></div>');
  if (data.ptr && data.ptr.names && data.ptr.names.length) {
    markup.push('<div class="host-list">');
    data.ptr.names.forEach(function (host, index) {
      markup.push('<div class="host-row"><span class="host-index">' + (index + 1 < 10 ? "0" : "") + (index + 1) + '</span>');
      markup.push('<button class="host-link" type="button" data-domain="' + escapeHtml(host) + '">' + escapeHtml(host) + '</button>');
      markup.push('<button class="mini-icon-button" type="button" data-copy="' + escapeHtml(host) + '" aria-label="复制主机名">' + icon("i-copy") + '</button></div>');
    });
    markup.push('</div>');
  } else if (data.ptr && data.ptr.ok) {
    markup.push('<p class="empty-inline">这个 IP 没有设置 PTR 记录，可以查看下方的同 IP 站点线索。</p>');
  } else {
    markup.push('<div class="inline-error">' + icon("i-alert") + '<span>PTR 查询没有完成，可能是 DNS 或网络波动。</span></div>');
  }

  var orgDomain = geo.orgDomain;
  if (orgDomain && isValidDomainName(orgDomain)) {
    markup.push('<div class="reverse-divider"></div>');
    markup.push('<div class="reverse-label"><span class="label-left"><span class="reverse-dot"></span>组织域名</span></div>');
    markup.push('<div class="domain-cloud"><button class="domain-chip" type="button" data-domain="' + escapeHtml(orgDomain) + '">' + escapeHtml(orgDomain) + '</button></div>');
  }

  markup.push('<div class="reverse-divider"></div>');
  if (isV6) {
    markup.push('<div class="reverse-label"><span class="label-left"><span class="reverse-dot"></span>同 IP 站点</span><span class="reverse-status">仅 IPv4</span></div>');
    markup.push('<div data-rev-slot><p class="empty-inline">同 IP 站点反查目前只支持 IPv4；上方 PTR 记录由 AliDNS 提供。</p></div>');
    markup.push('<p class="source-note">IPv6 地址通常按前缀分配，即使枚举同 IP 站点也很难得到有意义的网站列表。</p>');
  } else {
    markup.push('<div class="reverse-label"><span class="label-left"><span class="reverse-dot"></span>同 IP 站点</span><span class="reverse-status" data-rev-status>查询中</span></div>');
    markup.push('<div data-rev-slot>' + reverseSkeletonMarkup() + '</div>');
    markup.push('<p class="source-note">同 IP 反查来自 HackerTarget；共享 IP、CDN 或泛解析可能带来不相关结果，请把结果当作线索而不是结论。</p>');
  }
  markup.push('</div>');
  markup.push('</div>');

  markup.push('<div class="panel-footer"><span>' + escapeHtml(formatElapsed(data.elapsed)) + ' · ' + escapeHtml(sourceLabel(geo.sources)) + '</span><span class="source-name">GEO / REVERSE</span></div>');
  markup.push('</section>');
  output.innerHTML = markup.join("");
  state.reverseExpanded = false;
}

function renderLocalResult(data) {
  var markup = [];
  var versionLabel = data.ipKind === "ipv6" ? "IPv6" : "IPv4";
  markup.push('<section class="panel local-panel" aria-labelledby="resultTitle">');
  markup.push('<div class="result-top"><span class="tag tag-local">LOCAL · ' + versionLabel + '</span><div class="result-actions">' + shareButton() + copyIconButton(data.query, "复制 IP") + '</div></div>');
  markup.push('<div class="local-hero"><span class="local-icon">' + icon("i-server") + '</span><div class="local-copy">');
  markup.push('<h2 class="local-title" id="resultTitle">' + displayIp(data.query) + '</h2>');
  markup.push('<p class="local-text">' + escapeHtml(data.addressType) + ' · 无公网归属地</p>');
  markup.push('</div></div>');
  markup.push('<div class="local-note">' + escapeHtml(data.note) + '私有地址或保留地址不会出现在公共 IP 地理库中，所以这里没有国家、城市和运营商信息。</div>');
  markup.push('<div class="panel-footer"><span>本地地址分类 · 无需联网</span><span class="source-name">LOCAL DATABASE</span></div>');
  markup.push('</section>');
  output.innerHTML = markup.join("");
}

/* ---------------- reverse hosts ---------------- */

function renderReverseSlot() {
  var slot = output.querySelector("[data-rev-slot]");
  if (!slot) return;
  var data = state.lastResult;
  var status = output.querySelector("[data-rev-status]");
  if (!data) return;

  if (data.reverseError) {
    var message = data.reverseError.code === "quota"
      ? "第三方免费反查额度已用完，或接口暂时不可用。"
      : "同 IP 站点反查没有完成，可能是网络波动。";
    slot.innerHTML = '<div class="inline-error">' + icon("i-alert") + '<span>' + message + '</span></div>'
      + '<div class="inline-actions"><button class="retry-inline" type="button" data-retry-reverse>' + icon("i-refresh") + '重试</button></div>';
    if (status) status.textContent = "未完成";
    return;
  }

  var reverse = data.reverse;
  if (!reverse) {
    slot.innerHTML = reverseSkeletonMarkup();
    if (status) status.textContent = "查询中";
    return;
  }

  if (status) status.textContent = reverse.total + " 个站点" + (reverse.cached ? " · 缓存" : "");
  if (!reverse.domains.length) {
    slot.innerHTML = '<p class="empty-inline">这个 IP 暂时没有发现同站域名，可能没有 PTR，也没有被第三方反查库收录。</p>';
    return;
  }

  var limit = state.reverseExpanded ? MAX_REVERSE_DOMAINS : 12;
  var visible = reverse.domains.slice(0, limit);
  var markup = ['<div class="domain-cloud">'];
  visible.forEach(function (domain) {
    markup.push('<button class="domain-chip" type="button" data-domain="' + escapeHtml(domain) + '">' + escapeHtml(domain) + '</button>');
  });
  markup.push('</div>');

  if (reverse.total > 12) {
    var label = state.reverseExpanded
      ? "收起"
      : (reverse.total > MAX_REVERSE_DOMAINS ? "展开前 " + MAX_REVERSE_DOMAINS + " 个" : "展开全部 " + reverse.total + " 个");
    markup.push('<div class="inline-actions"><button class="more-button" type="button" data-expand-domains>' + icon(state.reverseExpanded ? "i-chevron" : "i-plus") + label + '</button></div>');
  }
  if (reverse.rawTotal && reverse.rawTotal > reverse.total) {
    markup.push('<p class="source-note">有效反查 ' + reverse.rawTotal + ' 条，按主域名归并为 ' + reverse.total + ' 个站点。</p>');
  }
  if (reverse.total > reverse.domains.length) {
    markup.push('<p class="source-note">共 ' + reverse.total + ' 个站点，仅展示前 ' + reverse.domains.length + ' 个。</p>');
  }
  slot.innerHTML = markup.join("");
}

async function loadReverseHosts(ip, seq, force) {
  if (!state.lastResult || state.lastResult.kind !== "ip" || state.lastResult.query !== ip) return;
  var slot = output.querySelector("[data-rev-slot]");
  if (!slot) return;
  state.reverseExpanded = false;
  slot.innerHTML = reverseSkeletonMarkup();
  var status = output.querySelector("[data-rev-status]");
  if (status) status.textContent = "查询中";

  try {
    var result = await lookupReverseHosts(ip, force);
    if (seq !== state.seq) return;
    if (!state.lastResult || state.lastResult.query !== ip) return;
    state.lastResult.reverse = result;
    state.lastResult.reverseError = null;
    renderReverseSlot();
  } catch (error) {
    if (seq !== state.seq) return;
    if (!state.lastResult || state.lastResult.query !== ip) return;
    state.lastResult.reverse = null;
    state.lastResult.reverseError = error;
    renderReverseSlot();
  }
}

/* ---------------- errors ---------------- */

function errorPresentation(error, parsed) {
  var code = error && error.code ? error.code : "unknown";
  var query = escapeHtml(parsed.display);
  if (code === "offline") {
    return {
      kicker: "OFFLINE",
      title: "网络连接已断开",
      text: "恢复网络后再试一次。域名解析、IP 归属地和反查都需要访问公共接口。"
    };
  }
  if (code === "timeout") {
    return {
      kicker: "TIMEOUT",
      title: "查询超时了",
      text: "公共接口响应有点慢。可以稍等片刻，再重新查询一次。"
    };
  }
  if (code === "rate_limit") {
    return {
      kicker: "RATE LIMIT",
      title: "请求太频繁了",
      text: "数据接口暂时限制访问，等一会儿再试。"
    };
  }
  if (code === "nxdomain") {
    return {
      kicker: "DNS NOT FOUND",
      title: "找不到这个域名",
      text: "没有从 DNS 收到 <strong>" + query + "</strong> 的解析记录。检查一下拼写，或者稍后再试。"
    };
  }
  if (code === "noips") {
    return {
      kicker: "NO ADDRESS",
      title: "域名还没有解析地址",
      text: "域名存在，但暂时没有 A / AAAA 记录。它可能还没有配置解析，或只配置了其他类型的记录。"
    };
  }
  if (code === "geo_failed") {
    return {
      kicker: "GEO UNAVAILABLE",
      title: "归属地服务暂时不可用",
      text: "几个公共归属地接口都没有返回结果。可以稍后重试，或先查询域名的解析地址。"
    };
  }
  if (code === "network") {
    return {
      kicker: "NETWORK ERROR",
      title: "网络请求失败",
      text: "没有连上查询接口。请检查网络、代理或防火墙设置后再试。"
    };
  }
  if (code === "http") {
    return {
      kicker: "SERVICE ERROR",
      title: "查询服务返回了错误",
      text: "公共数据接口暂时不可用。稍后再试通常就能恢复。"
    };
  }
  if (code === "parse") {
    return {
      kicker: "BAD RESPONSE",
      title: "返回数据无法读取",
      text: "接口返回的内容不是预期格式，可能被网络中间页或防火墙拦截了。"
    };
  }
  return {
    kicker: "QUERY FAILED",
    title: "这次查询没有完成",
    text: "查询 <strong>" + query + "</strong> 时遇到了问题。换一个输入，或稍后重试。"
  };
}

function renderError(parsed, error) {
  var info = errorPresentation(error, parsed);
  var tag = tagInfoForParsed(parsed);
  var markup = [];
  markup.push('<section class="panel error-panel" aria-labelledby="errorTitle">');
  markup.push('<div class="result-top"><span class="tag ' + tag.className + '">' + tag.label + '</span><span class="source-name">' + escapeHtml(info.kicker) + '</span></div>');
  markup.push('<span class="error-icon">' + icon("i-alert") + '</span>');
  markup.push('<h2 class="error-title" id="errorTitle">' + info.title + '</h2>');
  markup.push('<p class="error-text">' + info.text + '</p>');
  markup.push('<div class="error-actions"><button class="button primary" type="button" data-retry>' + icon("i-refresh") + '重新查询</button><button class="button ghost" type="button" data-reset-home>返回首页</button></div>');
  markup.push('</section>');
  output.innerHTML = markup.join("");
  state.lastResult = null;
}

/* ---------------- query flow ---------------- */

async function execute(parsed) {
  closeHistory(false);
  clearFieldError();
  clearLoadingTimers();
  var seq = ++state.seq;
  state.loading = true;
  state.lastParsed = parsed;
  state.lastResult = null;
  state.reverseExpanded = false;
  queryInput.value = parsed.display;
  clearButton.hidden = false;
  app.classList.add("has-result");
  notifyNativeState();
  addHistory(parsed);
  renderRecent();
  searchForm.classList.add("is-busy");
  submitButton.disabled = true;
  output.setAttribute("aria-busy", "true");
  output.innerHTML = "";

  var local = parsed.kind === "domain" ? null : classifyAddress(parsed.kind, parsed.value);
  if (local) {
    var localData = {
      kind: "local",
      query: parsed.value,
      display: parsed.display,
      ipKind: parsed.kind,
      addressType: local.label,
      note: local.note
    };
    state.lastResult = localData;
    renderLocalResult(localData);
    finishLoading(seq);
    scrollToOutput();
    return;
  }

  renderLoading(parsed);
  scrollToOutput();
  var reverseTarget = null;

  try {
    if (parsed.kind === "domain") {
      var domainData = await resolveDomain(parsed);
      if (seq !== state.seq) return;
      state.lastResult = domainData;
      renderDomainResult(domainData);
    } else {
      var ipData = await resolveIpData(parsed);
      if (seq !== state.seq) return;
      state.lastResult = ipData;
      renderIpResult(ipData);
      if (parsed.kind === "ipv4") reverseTarget = parsed.value;
    }
  } catch (error) {
    if (seq !== state.seq) return;
    renderError(parsed, error);
  } finally {
    if (seq === state.seq) {
      finishLoading(seq);
      if (reverseTarget) loadReverseHosts(reverseTarget, seq, false);
    }
  }
}

function runLookup(raw) {
  var parsed = parseQuery(raw);
  if (!parsed) {
    var message = String(raw == null ? "" : raw).trim()
      ? "格式不对，试试 baidu.com 或 8.8.8.8"
      : "先输入一个域名或 IP";
    setFieldError(message);
    queryInput.focus();
    return;
  }
  execute(parsed);
}

function returnHome() {
  closeHistory(false);
  state.seq += 1;
  clearLoadingTimers();
  state.loading = false;
  state.lastResult = null;
  state.lastParsed = null;
  output.innerHTML = "";
  output.setAttribute("aria-busy", "false");
  app.classList.remove("has-result");
  notifyNativeState();
  searchForm.classList.remove("is-busy");
  submitButton.disabled = false;
  queryInput.value = "";
  clearButton.hidden = true;
  clearFieldError();
  renderRecent();
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
}

async function handleMyIp() {
  if (state.myIpBusy) return;
  state.myIpBusy = true;
  var label = myIpButton.querySelector("span");
  var previousLabel = label ? label.textContent : "我的 IP";
  if (label) label.textContent = "获取中";
  myIpButton.classList.add("is-busy");
  try {
    var ip = await getMyIp();
    var parsed = parseQuery(ip);
    if (!parsed) throw new LookupError("my_ip", "本机 IP 无法识别");
    await execute(parsed);
  } catch (error) {
    var message = error && error.code === "offline" ? "当前没有网络连接" : "获取本机 IP 失败，请稍后再试";
    showToast(message, true);
  } finally {
    state.myIpBusy = false;
    myIpButton.classList.remove("is-busy");
    if (label) label.textContent = previousLabel;
  }
}

/* ---------------- sheet ---------------- */

function openHistory() {
  renderHistory();
  sheetScrim.hidden = false;
  historySheet.setAttribute("aria-hidden", "false");
  document.body.classList.add("sheet-open");
  state.sheetOpen = true;
  notifyNativeState();
  window.requestAnimationFrame(function () {
    sheetScrim.classList.add("is-open");
    historySheet.classList.add("is-open");
  });
  window.setTimeout(function () {
    if (state.sheetOpen) closeHistoryButton.focus({ preventScroll: true });
  }, 80);
}

function closeHistory(restoreFocus) {
  if (!state.sheetOpen) return;
  state.sheetOpen = false;
  historySheet.classList.remove("is-open");
  sheetScrim.classList.remove("is-open");
  historySheet.setAttribute("aria-hidden", "true");
  document.body.classList.remove("sheet-open");
  notifyNativeState();
  window.setTimeout(function () {
    if (!state.sheetOpen) sheetScrim.hidden = true;
  }, 330);
  if (restoreFocus !== false) historyButton.focus({ preventScroll: true });
}

function askToClearHistory() {
  if (!state.history.length) return;
  var confirmed = window.confirm("确定清空全部查询历史？此操作不可撤销。");
  if (!confirmed) return;
  clearHistoryData();
  showToast("查询历史已清空");
}

window.xunzhiCloseSheet = function () {
  closeHistory(true);
};

window.xunzhiGoHome = function () {
  returnHome();
};

/* ---------------- install / offline / service worker ---------------- */

function updateOnlineState() {
  offlineNote.hidden = navigator.onLine !== false;
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator) || window.Android || !window.isSecureContext) return;
  window.addEventListener("load", function () {
    navigator.serviceWorker.register("sw.js").catch(function () {
      /* offline shell is optional */
    });
  });
}

/* ---------------- events and boot ---------------- */

function bindEvents() {
  searchForm.addEventListener("submit", function (event) {
    event.preventDefault();
    runLookup(queryInput.value);
  });

  queryInput.addEventListener("input", function () {
    clearButton.hidden = !queryInput.value;
    if (!fieldMessage.hidden) clearFieldError();
  });

  clearButton.addEventListener("click", function () {
    queryInput.value = "";
    clearButton.hidden = true;
    clearFieldError();
    queryInput.focus();
  });

  quickRow.addEventListener("click", function (event) {
    var chip = event.target.closest("[data-q]");
    if (!chip) return;
    runLookup(chip.getAttribute("data-q"));
  });

  myIpButton.addEventListener("click", handleMyIp);
  brandButton.addEventListener("click", returnHome);
  historyButton.addEventListener("click", openHistory);
  closeHistoryButton.addEventListener("click", function () { closeHistory(true); });
  sheetScrim.addEventListener("click", function () { closeHistory(true); });
  clearHistoryButton.addEventListener("click", askToClearHistory);
  clearRecentButton.addEventListener("click", askToClearHistory);

  output.addEventListener("click", function (event) {
    var target = event.target.closest("[data-copy], [data-copy-all], [data-share], [data-ip], [data-domain], [data-retry], [data-reset-home], [data-retry-reverse], [data-expand-domains]");
    if (!target) return;

    if (target.hasAttribute("data-copy")) {
      copyText(target.getAttribute("data-copy"));
      return;
    }

    if (target.hasAttribute("data-copy-all")) {
      if (!state.lastResult || state.lastResult.kind !== "domain") return;
      var all = state.lastResult.ips.map(function (item) { return item.ip; }).join("\n");
      copyText(all);
      return;
    }

    if (target.hasAttribute("data-share")) {
      shareCurrent();
      return;
    }

    if (target.hasAttribute("data-expand-domains")) {
      state.reverseExpanded = !state.reverseExpanded;
      renderReverseSlot();
      return;
    }

    if (target.hasAttribute("data-retry-reverse")) {
      if (state.lastResult && state.lastResult.kind === "ip") {
        loadReverseHosts(state.lastResult.query, state.seq, true);
      }
      return;
    }

    if (target.hasAttribute("data-retry")) {
      if (state.lastParsed) execute(state.lastParsed);
      return;
    }

    if (target.hasAttribute("data-reset-home")) {
      returnHome();
      return;
    }

    if (target.hasAttribute("data-ip")) {
      haptic();
      runLookup(target.getAttribute("data-ip"));
      return;
    }

    if (target.hasAttribute("data-domain")) {
      haptic();
      runLookup(target.getAttribute("data-domain"));
    }
  });

  historyList.addEventListener("click", function (event) {
    var remove = event.target.closest("[data-remove-history]");
    if (remove) {
      removeHistoryAt(Number(remove.getAttribute("data-remove-history")));
      return;
    }
    var main = event.target.closest("[data-history-index]");
    if (!main) return;
    var index = Number(main.getAttribute("data-history-index"));
    var item = state.history[index];
    if (!item) return;
    closeHistory(false);
    runLookup(item.q);
  });

  recentList.addEventListener("click", function (event) {
    var pill = event.target.closest("[data-recent-index]");
    if (!pill) return;
    var index = Number(pill.getAttribute("data-recent-index"));
    var item = state.history[index];
    if (!item) return;
    runLookup(item.q);
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && state.sheetOpen) {
      closeHistory(true);
      return;
    }
    if (event.key !== "Tab" || !state.sheetOpen) return;
    var focusable = historySheet.querySelectorAll('button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    if (!focusable.length) return;
    var first = focusable[0];
    var last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  window.addEventListener("online", updateOnlineState);
  window.addEventListener("offline", updateOnlineState);

  window.addEventListener("beforeinstallprompt", function (event) {
    event.preventDefault();
    deferredInstallPrompt = event;
    if (!window.matchMedia("(display-mode: standalone)").matches) {
      installCard.hidden = false;
    }
  });

  installButton.addEventListener("click", async function () {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    try {
      await deferredInstallPrompt.userChoice;
    } catch (error) {
      /* ignore */
    }
    deferredInstallPrompt = null;
    installCard.hidden = true;
  });

  window.addEventListener("appinstalled", function () {
    installCard.hidden = true;
    showToast("寻址已安装到桌面");
  });
}

function init() {
  bindEvents();
  renderHistory();
  renderRecent();
  updateOnlineState();
  notifyNativeState();
  registerServiceWorker();
  if (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) {
    installCard.hidden = true;
  }
  try {
    var initial = new URLSearchParams(window.location.search).get("q");
    if (initial) {
      window.setTimeout(function () {
        runLookup(initial);
      }, 260);
    }
  } catch (error) {
    /* no deep link */
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
