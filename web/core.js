"use strict";

/* 寻址 — data, parsing and API layer */

var HISTORY_KEY = "xunzhi.history.v1";
var REVERSE_CACHE_KEY = "xunzhi.reverse.v2";
var HISTORY_LIMIT = 18;
var REVERSE_CACHE_TTL = 24 * 60 * 60 * 1000;
var REVERSE_CACHE_ENTRIES = 10;
var MAX_REVERSE_DOMAINS = 120;
var DNS_ENDPOINT = "https://dns.alidns.com/resolve";

var state = {
  seq: 0,
  loading: false,
  myIpBusy: false,
  lastParsed: null,
  lastResult: null,
  history: [],
  reverseExpanded: false,
  loadingTimers: [],
  sheetOpen: false,
  toastTimer: null
};

var GENERIC_GEO_NAMES = {
  "全球": true,
  "保留IP": true,
  "保留 IP": true,
  "未知": true,
  "未知区域": true,
  "N/A": true,
  "n/a": true
};

/* ---------------- basic helpers ---------------- */

function escapeHtml(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, function (character) {
    if (character === "&") return "&amp;";
    if (character === "<") return "&lt;";
    if (character === ">") return "&gt;";
    if (character === '"') return "&quot;";
    return "&#39;";
  });
}

function uniqueStrings(values) {
  var seen = Object.create(null);
  var output = [];
  (values || []).forEach(function (value) {
    var text = String(value == null ? "" : value).trim();
    if (!text) return;
    var key = text.toLowerCase();
    if (seen[key]) return;
    seen[key] = true;
    output.push(text);
  });
  return output;
}

function firstMeaningful(values) {
  for (var i = 0; i < values.length; i += 1) {
    var value = values[i];
    if (value == null) continue;
    var text = String(value).trim();
    if (text && !GENERIC_GEO_NAMES[text]) return text;
  }
  return "";
}

function isFiniteNumber(value) {
  return typeof value === "number" && isFinite(value);
}

function parseNumber(value) {
  if (value == null || value === "") return null;
  var number = Number(value);
  return isFinite(number) ? number : null;
}

function formatElapsed(milliseconds) {
  if (!isFiniteNumber(milliseconds) || milliseconds < 0) return "0 ms";
  if (milliseconds < 1000) return Math.round(milliseconds) + " ms";
  return (milliseconds / 1000).toFixed(1) + " s";
}

function relativeTime(timestamp) {
  var delta = Date.now() - Number(timestamp || 0);
  if (!isFinite(delta) || delta < 0) delta = 0;
  var seconds = Math.floor(delta / 1000);
  if (seconds < 60) return "刚刚";
  var minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + " 分钟前";
  var hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + " 小时前";
  var days = Math.floor(hours / 24);
  if (days < 7) return days + " 天前";
  var date = new Date(timestamp);
  if (!isFinite(date.getTime())) return "早前";
  return (date.getMonth() + 1) + "/" + date.getDate();
}

function flagEmoji(countryCode) {
  var code = String(countryCode || "").toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return "";
  return String.fromCodePoint(
    0x1F1E6 + code.charCodeAt(0) - 65,
    0x1F1E6 + code.charCodeAt(1) - 65
  );
}

function localClock(timezone) {
  if (!timezone) return "";
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).format(new Date());
  } catch (error) {
    return "";
  }
}

function utcOffsetLabel(timezone) {
  if (!timezone) return "";
  try {
    var parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      timeZoneName: "shortOffset"
    }).formatToParts(new Date());
    for (var i = 0; i < parts.length; i += 1) {
      if (parts[i].type === "timeZoneName") return parts[i].value.replace("GMT", "UTC");
    }
  } catch (error) {
    return "";
  }
  return "";
}

function normalizeAsn(value) {
  var text = String(value == null ? "" : value).trim();
  if (!text) return "";
  var digits = text.replace(/^AS/i, "").replace(/\s+/g, "");
  if (/^\d+$/.test(digits)) return "AS" + digits;
  return /^AS[0-9]+$/i.test(text) ? text.toUpperCase() : text;
}

function readJsonStorage(key, fallback) {
  try {
    var raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    var parsed = JSON.parse(raw);
    return parsed == null ? fallback : parsed;
  } catch (error) {
    return fallback;
  }
}

function writeJsonStorage(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    return false;
  }
}

/* ---------------- input parsing ---------------- */

function parseIPv4(value) {
  var parts = String(value == null ? "" : value).split(".");
  if (parts.length !== 4) return null;
  var numbers = [];
  for (var i = 0; i < parts.length; i += 1) {
    var part = parts[i];
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.charAt(0) === "0") return null;
    var number = Number(part);
    if (number > 255) return null;
    numbers.push(number);
  }
  return numbers.join(".");
}

function normalizeIPv6(value) {
  var source = String(value == null ? "" : value).trim();
  if (!source || source.indexOf(":") === -1 || source.indexOf("%") !== -1) return null;
  try {
    var parsed = new URL("http://[" + source + "]/");
    var host = parsed.hostname;
    if (host.charAt(0) === "[") host = host.slice(1, -1);
    if (host.indexOf(":") === -1) return null;
    if (!/^[0-9a-fA-F:.]+$/.test(host)) return null;
    return host.toLowerCase();
  } catch (error) {
    return null;
  }
}

function isValidDomainName(value) {
  var name = String(value == null ? "" : value).toLowerCase().replace(/\.+$/, "");
  if (!name || name.length > 253 || name.indexOf(".") === -1) return false;
  var labels = name.split(".");
  if (labels.length < 2) return false;
  for (var i = 0; i < labels.length; i += 1) {
    var label = labels[i];
    if (!label || label.length > 63) return false;
    if (label.charAt(0) === "-" || label.charAt(label.length - 1) === "-") return false;
    if (!/^[a-z0-9-]+$/.test(label)) return false;
  }
  var tld = labels[labels.length - 1];
  return /^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(tld);
}

var MULTI_LABEL_SUFFIXES = {
  "co.uk": true, "org.uk": true, "me.uk": true, "ltd.uk": true, "plc.uk": true, "net.uk": true, "ac.uk": true, "gov.uk": true,
  "com.cn": true, "net.cn": true, "org.cn": true, "gov.cn": true, "edu.cn": true, "ac.cn": true,
  "com.hk": true, "net.hk": true, "org.hk": true, "edu.hk": true, "gov.hk": true,
  "com.tw": true, "net.tw": true, "org.tw": true, "idv.tw": true, "edu.tw": true, "gov.tw": true,
  "com.mo": true, "com.sg": true, "com.my": true, "com.ph": true, "com.vn": true, "com.pk": true, "com.bd": true,
  "co.jp": true, "ne.jp": true, "or.jp": true, "ac.jp": true, "go.jp": true,
  "co.kr": true, "ne.kr": true, "or.kr": true, "re.kr": true,
  "com.au": true, "net.au": true, "org.au": true, "edu.au": true, "gov.au": true,
  "co.nz": true, "net.nz": true, "org.nz": true,
  "co.in": true, "net.in": true, "org.in": true, "firm.in": true, "gen.in": true, "ind.in": true,
  "com.br": true, "net.br": true, "org.br": true, "com.mx": true, "com.ar": true, "com.tr": true,
  "com.ru": true, "com.ua": true, "co.il": true, "org.il": true, "com.sa": true, "com.eg": true,
  "co.id": true, "or.id": true, "web.id": true, "co.za": true, "org.za": true,
  "github.io": true, "gitlab.io": true, "vercel.app": true, "netlify.app": true, "pages.dev": true,
  "workers.dev": true, "web.app": true, "firebaseapp.com": true, "herokuapp.com": true,
  "blogspot.com": true, "appspot.com": true, "azurewebsites.net": true, "cloudfront.net": true,
  "r2.dev": true, "glitch.me": true, "repl.co": true, "onrender.com": true
};

function registrableDomain(domain) {
  var parts = String(domain || "").toLowerCase().split(".");
  if (parts.length <= 2) return domain;
  var lastTwo = parts.slice(-2).join(".");
  if (MULTI_LABEL_SUFFIXES[lastTwo]) {
    return parts.slice(-3).join(".");
  }
  return lastTwo;
}

function parseQuery(raw) {
  if (typeof raw !== "string") return null;
  var source = raw.trim();
  if (!source || source.length > 2048) return null;
  if (/[\s\u0000-\u001f]/.test(source)) return null;

  var host = null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(source)) {
    try {
      host = new URL(source).hostname;
    } catch (error) {
      return null;
    }
  } else if (source.indexOf("/") !== -1 || source.indexOf("?") !== -1 || source.indexOf("#") !== -1) {
    try {
      host = new URL("http://" + source).hostname;
    } catch (error) {
      return null;
    }
  } else {
    host = source;
  }

  if (host.charAt(0) === "[") {
    var close = host.indexOf("]");
    if (close === -1) return null;
    var rest = host.slice(close + 1);
    if (rest) {
      var portMatch = /^:(\d{1,5})$/.exec(rest);
      if (!portMatch) return null;
      var port = Number(portMatch[1]);
      if (port < 1 || port > 65535) return null;
    }
    host = host.slice(1, close);
  }

  if (host.indexOf(":") !== -1) {
    var ipv6 = normalizeIPv6(host);
    if (ipv6) {
      return { kind: "ipv6", value: ipv6, display: ipv6 };
    }
    var hostPort = /^([^:]+):(\d{1,5})$/.exec(host);
    if (!hostPort) return null;
    var parsedPort = Number(hostPort[2]);
    if (parsedPort < 1 || parsedPort > 65535) return null;
    host = hostPort[1];
  }

  var ipv4 = parseIPv4(host);
  if (ipv4) return { kind: "ipv4", value: ipv4, display: ipv4 };

  host = host.replace(/\.+$/, "");
  try {
    var normalized = new URL("http://" + host + "/").hostname;
    if (normalized.charAt(0) === "[") normalized = normalized.slice(1, -1);
    normalized = normalized.toLowerCase().replace(/\.+$/, "");
    var normalizedIpv4 = parseIPv4(normalized);
    if (normalizedIpv4) {
      return { kind: "ipv4", value: normalizedIpv4, display: normalizedIpv4 };
    }
    if (normalized.indexOf(":") !== -1) return null;
    host = normalized;
  } catch (error) {
    return null;
  }

  if (!isValidDomainName(host)) return null;
  return { kind: "domain", value: host, display: host };
}

function expandIPv6Full(value) {
  var address = String(value == null ? "" : value).toLowerCase();
  if (address.indexOf(".") !== -1) {
    var lastColon = address.lastIndexOf(":");
    if (lastColon === -1) throw new Error("invalid ipv6");
    var embedded = parseIPv4(address.slice(lastColon + 1));
    if (!embedded) throw new Error("invalid ipv6");
    var octets = embedded.split(".").map(Number);
    address = address.slice(0, lastColon + 1)
      + ((octets[0] * 256 + octets[1]).toString(16)) + ":"
      + ((octets[2] * 256 + octets[3]).toString(16));
  }

  var halves = address.split("::");
  if (halves.length > 2) throw new Error("invalid ipv6");
  var head = halves[0] ? halves[0].split(":") : [];
  var tail = halves.length === 2 ? (halves[1] ? halves[1].split(":") : []) : [];

  if (halves.length === 1 && head.length !== 8) throw new Error("invalid ipv6");
  if (halves.length === 2 && head.length + tail.length > 7) throw new Error("invalid ipv6");

  var missing = 8 - head.length - tail.length;
  var groups = head.concat(new Array(missing).fill("0")).concat(tail);
  if (groups.length !== 8) throw new Error("invalid ipv6");
  return groups.map(function (group) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) throw new Error("invalid ipv6");
    return group.padStart(4, "0");
  }).join("");
}

function reverseDnsName(ip, kind) {
  if (kind === "ipv4") {
    return ip.split(".").reverse().join(".") + ".in-addr.arpa";
  }
  var expanded = expandIPv6Full(ip);
  return expanded.split("").reverse().join(".") + ".ip6.arpa";
}

function localAddress(label, note) {
  return { local: true, label: label, note: note };
}

function classifyAddress(kind, ip) {
  if (kind === "ipv4") {
    var parts = ip.split(".").map(Number);
    var a = parts[0];
    var b = parts[1];
    var c = parts[2];
    if (a === 10) {
      return localAddress("局域网地址", "这是一个 10.x 私有地址，只在局域网内使用。");
    }
    if (a === 172 && b >= 16 && b <= 31) {
      return localAddress("局域网地址", "这是一个 172.16–31.x 私有地址，只在局域网内使用。");
    }
    if (a === 192 && b === 168) {
      return localAddress("局域网地址", "这是一个 192.168.x 私有地址，只在局域网内使用。");
    }
    if (a === 127) {
      return localAddress("回环地址", "这是本机回环地址，只会指向当前设备。");
    }
    if (a === 169 && b === 254) {
      return localAddress("链路本地地址", "这是自动分配的链路本地地址，没有公网归属地。");
    }
    if (a === 100 && b >= 64 && b <= 127) {
      return localAddress("运营商共享地址", "这属于 CGNAT 共享地址段，通常无法定位到具体城市。");
    }
    if (a === 192 && b === 0 && c === 2 || a === 198 && b === 51 && c === 100 || a === 203 && b === 0 && c === 113) {
      return localAddress("文档保留地址", "这是用于文档示例的保留地址，不对应真实公网主机。");
    }
    if (a === 198 && (b === 18 || b === 19)) {
      return localAddress("基准测试地址", "这是网络基准测试专用地址段，没有公网归属地。");
    }
    if (a === 192 && b === 0 && c === 0) {
      return localAddress("保留地址", "这是 IETF 保留地址，不用于普通公网通信。");
    }
    if (a === 0) {
      return localAddress("保留地址", "这是 0.0.0.0/8 保留地址，没有公网归属地。");
    }
    if (a >= 224 && a <= 239) {
      return localAddress("组播地址", "这是组播地址，不代表单个公网主机的位置。");
    }
    if (a >= 240) {
      return localAddress("保留地址", "这是保留地址段，不在公网路由中。");
    }
    return null;
  }

  if (kind === "ipv6") {
    var lower = ip.toLowerCase();
    if (lower === "::1") {
      return localAddress("回环地址", "这是 IPv6 本机回环地址，只会指向当前设备。");
    }
    if (lower === "::") {
      return localAddress("未指定地址", "这是 IPv6 未指定地址，没有公网归属地。");
    }
    if (lower.indexOf("::ffff:") === 0) {
      var mappedTail = lower.slice(7);
      var mapped = parseIPv4(mappedTail);
      if (!mapped && /^[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(mappedTail)) {
        var mappedParts = mappedTail.split(":");
        var high = parseInt(mappedParts[0], 16);
        var low = parseInt(mappedParts[1], 16);
        mapped = [high >> 8, high & 255, low >> 8, low & 255].join(".");
      }
      if (mapped) {
        var mappedInfo = classifyAddress("ipv4", mapped);
        if (mappedInfo) {
          return localAddress("IPv4 映射 · " + mappedInfo.label, mappedInfo.note);
        }
        return null;
      }
    }
    var first = lower.split(":")[0];
    var firstGroup = first ? parseInt(first, 16) : 0;
    if ((firstGroup & 0xfe00) === 0xfc00) {
      return localAddress("局域网地址", "这是 IPv6 唯一本地地址（ULA），只在私有网络内使用。");
    }
    if ((firstGroup & 0xffc0) === 0xfe80) {
      return localAddress("链路本地地址", "这是 IPv6 链路本地地址，没有公网归属地。");
    }
    if ((firstGroup & 0xff00) === 0xff00) {
      return localAddress("组播地址", "这是 IPv6 组播地址，不代表单个公网主机的位置。");
    }
    if (lower.indexOf("2001:db8:") === 0) {
      return localAddress("文档保留地址", "这是用于文档示例的 IPv6 保留地址。");
    }
    return null;
  }

  return null;
}

/* ---------------- local history ---------------- */

function loadHistory() {
  var raw = readJsonStorage(HISTORY_KEY, []);
  if (!Array.isArray(raw)) return [];
  var seen = Object.create(null);
  var output = [];
  for (var i = 0; i < raw.length && output.length < HISTORY_LIMIT; i += 1) {
    var item = raw[i];
    if (!item || typeof item.q !== "string" || !item.q || item.q.length > 2048) continue;
    if (item.kind !== "domain" && item.kind !== "ip") continue;
    var key = item.kind + "|" + item.q.toLowerCase();
    if (seen[key]) continue;
    seen[key] = true;
    output.push({
      q: item.q,
      kind: item.kind,
      label: typeof item.label === "string" && item.label ? item.label : item.q,
      at: isFinite(Number(item.at)) ? Number(item.at) : Date.now()
    });
  }
  return output;
}

function saveHistory() {
  writeJsonStorage(HISTORY_KEY, state.history);
}

function refreshHistoryViews() {
  if (typeof renderHistory === "function") renderHistory();
  if (typeof renderRecent === "function") renderRecent();
}

function addHistory(parsed) {
  var kind = parsed.kind === "domain" ? "domain" : "ip";
  var key = kind + "|" + parsed.value.toLowerCase();
  var output = state.history.filter(function (item) {
    return (item.kind + "|" + item.q.toLowerCase()) !== key;
  });
  output.unshift({
    q: parsed.value,
    kind: kind,
    label: parsed.display,
    at: Date.now()
  });
  state.history = output.slice(0, HISTORY_LIMIT);
  saveHistory();
  refreshHistoryViews();
}

function removeHistoryAt(index) {
  if (index < 0 || index >= state.history.length) return;
  state.history.splice(index, 1);
  saveHistory();
  refreshHistoryViews();
}

function clearHistoryData() {
  state.history = [];
  saveHistory();
  refreshHistoryViews();
}

/* ---------------- reverse-domain cache ---------------- */

function readReverseCache(ip) {
  var root = readJsonStorage(REVERSE_CACHE_KEY, {});
  if (!root || typeof root !== "object") return null;
  var entry = root[ip];
  if (!entry || !Array.isArray(entry.domains)) return null;
  if (!isFiniteNumber(entry.at) || Date.now() - entry.at > REVERSE_CACHE_TTL) return null;
  var domains = entry.domains.filter(function (domain) {
    return typeof domain === "string" && isValidDomainName(domain);
  }).slice(0, MAX_REVERSE_DOMAINS);
  var total = isFiniteNumber(entry.total) ? entry.total : domains.length;
  var rawTotal = isFiniteNumber(entry.rawTotal) ? entry.rawTotal : total;
  return { domains: domains, total: total, rawTotal: rawTotal, cached: true };
}

function writeReverseCache(ip, data) {
  var root = readJsonStorage(REVERSE_CACHE_KEY, {});
  if (!root || typeof root !== "object" || Array.isArray(root)) root = {};
  root[ip] = {
    at: Date.now(),
    total: data.total,
    rawTotal: data.rawTotal || data.total,
    domains: data.domains.slice(0, MAX_REVERSE_DOMAINS)
  };
  var keys = Object.keys(root).sort(function (left, right) {
    return Number(root[right].at || 0) - Number(root[left].at || 0);
  }).slice(0, REVERSE_CACHE_ENTRIES);
  var pruned = {};
  keys.forEach(function (key) {
    if (root[key] && isFiniteNumber(root[key].at) && Date.now() - root[key].at <= REVERSE_CACHE_TTL) {
      pruned[key] = root[key];
    }
  });
  writeJsonStorage(REVERSE_CACHE_KEY, pruned);
}

/* ---------------- networking ---------------- */

function LookupError(code, message) {
  this.name = "LookupError";
  this.code = code || "unknown";
  this.message = message || "";
  if (Error.captureStackTrace) Error.captureStackTrace(this, LookupError);
}
LookupError.prototype = Object.create(Error.prototype);
LookupError.prototype.constructor = LookupError;

async function fetchWithTimeout(url, options) {
  var settings = options || {};
  var timeout = isFiniteNumber(settings.timeout) ? settings.timeout : 14000;
  var responseType = settings.responseType || "json";
  if (navigator.onLine === false) {
    throw new LookupError("offline", "当前没有网络连接");
  }
  var controller = new AbortController();
  var timer = window.setTimeout(function () {
    controller.abort();
  }, timeout);

  try {
    var response = await fetch(url, {
      method: "GET",
      headers: settings.headers || { "Accept": "application/json" },
      signal: controller.signal,
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer"
    });
    if (!response.ok) {
      if (response.status === 429) throw new LookupError("rate_limit", "接口请求过于频繁");
      throw new LookupError("http", "接口返回状态 " + response.status);
    }
    var text = await response.text();
    if (responseType === "text") return text;
    if (!text) throw new LookupError("parse", "接口返回了空内容");
    try {
      return JSON.parse(text);
    } catch (error) {
      throw new LookupError("parse", "接口返回的数据格式异常");
    }
  } catch (error) {
    if (error && error.name === "AbortError") {
      throw new LookupError("timeout", "查询请求超时");
    }
    if (error instanceof LookupError) throw error;
    throw new LookupError("network", "网络请求失败");
  } finally {
    window.clearTimeout(timer);
  }
}

async function dnsLookup(name, type) {
  var url = DNS_ENDPOINT + "?name=" + encodeURIComponent(name) + "&type=" + encodeURIComponent(type);
  var data = await fetchWithTimeout(url, {
    timeout: 12000,
    headers: { "Accept": "application/dns-json" }
  });
  if (!data || typeof data.Status !== "number") {
    throw new LookupError("dns", "DNS 服务返回异常");
  }
  return data;
}

function dnsAnswers(response) {
  if (!response || !Array.isArray(response.Answer)) return [];
  return response.Answer.filter(function (record) {
    return record && typeof record === "object" && record.data != null;
  });
}

function cleanRecordName(value) {
  return String(value == null ? "" : value).trim().replace(/\.+$/, "").toLowerCase();
}

async function followCnameTargets(target, queries, startedAt, cnames, ns, depth) {
  if (depth > 1 || !isValidDomainName(target)) return;
  var settled = await Promise.allSettled([
    dnsLookup(target, "A"),
    dnsLookup(target, "AAAA")
  ]);
  settled.forEach(function (result, index) {
    if (result.status !== "fulfilled") return;
    var response = result.value;
    if (response && response.Status === 0) {
      dnsAnswers(response).forEach(function (record) {
        if (record.type === 5) {
          var alias = cleanRecordName(record.data);
          if (alias && cnames.indexOf(alias) === -1) cnames.push(alias);
        }
        if (index === 0 && record.type === 1 && parseIPv4(record.data)) {
          queries.push({ ip: parseIPv4(record.data), version: 4, ttl: Number(record.TTL) || 0 });
        }
        if (index === 1 && record.type === 28 && normalizeIPv6(record.data)) {
          queries.push({ ip: normalizeIPv6(record.data), version: 6, ttl: Number(record.TTL) || 0 });
        }
      });
    }
  });
  void startedAt;
  void ns;
}

async function resolveDomain(parsed) {
  var started = performance.now();
  var types = ["A", "AAAA", "CNAME", "NS"];
  var settled = await Promise.allSettled(types.map(function (type) {
    return dnsLookup(parsed.value, type);
  }));

  var responses = {};
  var failures = {};
  var successCount = 0;
  settled.forEach(function (result, index) {
    var type = types[index];
    if (result.status === "fulfilled") {
      successCount += 1;
      responses[type] = result.value;
    } else {
      failures[type] = result.reason;
    }
  });

  if (successCount === 0) {
    var firstFailure = failures.A || failures.AAAA || failures.CNAME || failures.NS;
    throw firstFailure || new LookupError("dns", "所有 DNS 查询都没有完成");
  }

  var nxdomain = false;
  var servfail = false;
  Object.keys(responses).forEach(function (type) {
    if (responses[type].Status === 3) nxdomain = true;
    if (responses[type].Status === 2) servfail = true;
  });
  if (nxdomain) {
    throw new LookupError("nxdomain", "域名不存在");
  }

  var ips = [];
  var ipSeen = Object.create(null);
  var cnames = [];
  var servers = [];

  function addIp(ip, version, ttl) {
    if (!ip || ipSeen[ip]) return;
    ipSeen[ip] = true;
    ips.push({ ip: ip, version: version, ttl: Number(ttl) || 0 });
  }

  Object.keys(responses).forEach(function (type) {
    dnsAnswers(responses[type]).forEach(function (record) {
      if (record.type === 5) {
        var alias = cleanRecordName(record.data);
        if (alias && cnames.indexOf(alias) === -1) cnames.push(alias);
      }
      if (record.type === 2 && cleanRecordName(record.data)) {
        servers.push(cleanRecordName(record.data));
      }
      if (record.type === 1) {
        var ipv4 = parseIPv4(record.data);
        if (ipv4) addIp(ipv4, 4, record.TTL);
      }
      if (record.type === 28) {
        var ipv6 = normalizeIPv6(record.data);
        if (ipv6) addIp(ipv6, 6, record.TTL);
      }
    });
  });

  if (!ips.length && cnames.length) {
    var follow = cnames[cnames.length - 1];
    if (follow && follow !== parsed.value) {
      var followed = [];
      try {
        await followCnameTargets(follow, followed, started, cnames, servers, 0);
      } catch (error) {
        followed = [];
      }
      followed.forEach(function (item) {
        addIp(item.ip, item.version, item.ttl);
      });
    }
  }

  if (!ips.length) {
    if (servfail) throw new LookupError("dns", "DNS 解析失败（SERVFAIL）");
    throw new LookupError("noips", "域名没有可用的 A / AAAA 地址");
  }

  ips.sort(function (left, right) {
    return left.version - right.version;
  });

  var elapsed = performance.now() - started;
  var ttlValues = ips.map(function (item) { return item.ttl; }).filter(function (ttl) { return ttl > 0; });
  return {
    kind: "domain",
    query: parsed.value,
    display: parsed.display,
    ips: ips,
    cnames: uniqueStrings(cnames),
    servers: uniqueStrings(servers),
    ttl: ttlValues.length ? Math.min.apply(null, ttlValues) : 0,
    elapsed: elapsed,
    source: "AliDNS"
  };
}

function parseVoreGeo(data) {
  if (!data || data.code !== 200) return null;
  var detail = data.detail || {};
  var info = data.ipdata || {};
  var country = detail.country || info.info1 || "";
  var region = detail.state || info.info2 || "";
  var city = detail.city || info.info3 || "";
  var isp = detail.isp || info.isp || "";
  var org = detail.org || "";
  var asn = detail.asn || "";
  if (!country && !region && !city && !isp && !asn) return null;
  return {
    source: "VORE",
    country: country,
    countryCode: detail.country_code || "",
    region: region,
    district: detail.district || "",
    city: city,
    isp: isp,
    org: org,
    asn: asn,
    latitude: parseNumber(detail.latitude),
    longitude: parseNumber(detail.longitude),
    timezone: detail.time_zone || "",
    zipcode: detail.zipcode || "",
    orgDomain: "",
    status: detail.status || (data.ipinfo && data.ipinfo.cnip ? "normal" : "")
  };
}

function parseIpwhoGeo(data) {
  if (!data || data.success === false || !data.ip) return null;
  var connection = data.connection || {};
  var timezone = data.timezone || {};
  var country = data.country || "";
  var isp = connection.isp || "";
  var org = connection.org || "";
  if (!country && !isp && !org) return null;
  return {
    source: "ipwho.is",
    country: country,
    countryCode: data.country_code || "",
    region: data.region || "",
    district: "",
    city: data.city || "",
    isp: isp,
    org: org,
    asn: normalizeAsn(connection.asn),
    latitude: parseNumber(data.latitude),
    longitude: parseNumber(data.longitude),
    timezone: timezone.id || "",
    zipcode: data.postal || "",
    orgDomain: typeof connection.domain === "string" ? connection.domain : "",
    status: "normal"
  };
}

function parseIpSbGeo(data) {
  if (!data || !data.ip) return null;
  if (!data.country && !data.isp && !data.organization) return null;
  return {
    source: "ip.sb",
    country: data.country || "",
    countryCode: data.country_code || "",
    region: data.region || "",
    district: "",
    city: data.city || "",
    isp: data.isp || "",
    org: data.organization || data.asn_organization || "",
    asn: normalizeAsn(data.asn),
    latitude: parseNumber(data.latitude),
    longitude: parseNumber(data.longitude),
    timezone: data.timezone || "",
    zipcode: "",
    orgDomain: "",
    status: "normal"
  };
}

function mergeGeo(records) {
  if (!records.length) return null;
  var country = firstMeaningful(records.map(function (item) { return item.country; }));
  var countryCode = firstMeaningful(records.map(function (item) { return item.countryCode; })).toUpperCase();
  var region = firstMeaningful(records.map(function (item) { return item.region; }));
  var district = firstMeaningful(records.map(function (item) { return item.district; }));
  var city = firstMeaningful(records.map(function (item) { return item.city; }));
  var isp = firstMeaningful(records.map(function (item) { return item.isp; }));
  var org = firstMeaningful(records.map(function (item) { return item.org; }));
  var asn = normalizeAsn(firstMeaningful(records.map(function (item) { return item.asn; })));
  var timezone = firstMeaningful(records.map(function (item) { return item.timezone; }));
  var zipcode = firstMeaningful(records.map(function (item) { return item.zipcode; }));
  var orgDomain = firstMeaningful(records.map(function (item) { return item.orgDomain; }));
  var latitude = null;
  var longitude = null;
  records.some(function (item) {
    if (isFiniteNumber(item.latitude) && isFiniteNumber(item.longitude)) {
      latitude = item.latitude;
      longitude = item.longitude;
      return true;
    }
    return false;
  });
  var sources = uniqueStrings(records.map(function (item) { return item.source; }));
  return {
    country: country,
    countryCode: countryCode,
    region: region,
    district: district,
    city: city,
    isp: isp,
    org: org,
    asn: asn,
    timezone: timezone,
    zipcode: zipcode,
    orgDomain: orgDomain,
    latitude: latitude,
    longitude: longitude,
    sources: sources
  };
}

async function lookupGeo(ip) {
  var urls = [
    "https://api.vore.top/api/IPdata?ip=" + encodeURIComponent(ip),
    "https://ipwho.is/" + encodeURIComponent(ip) + "?lang=zh-CN",
    "https://api.ip.sb/geoip/" + encodeURIComponent(ip)
  ];
  var requests = urls.map(function (url) {
    return fetchWithTimeout(url, {
      timeout: 13000,
      headers: { "Accept": "application/json" }
    });
  });
  var settled = await Promise.allSettled(requests);
  var records = [];
  if (settled[0].status === "fulfilled") {
    var vore = parseVoreGeo(settled[0].value);
    if (vore) records.push(vore);
  }
  if (settled[1].status === "fulfilled") {
    var ipwho = parseIpwhoGeo(settled[1].value);
    if (ipwho) records.push(ipwho);
  }
  if (settled[2].status === "fulfilled") {
    var ipsb = parseIpSbGeo(settled[2].value);
    if (ipsb) records.push(ipsb);
  }
  if (!records.length) {
    throw new LookupError("geo_failed", "归属地服务暂时不可用");
  }
  var merged = mergeGeo(records);
  if (!merged) throw new LookupError("geo_failed", "归属地服务返回了空结果");
  return merged;
}

async function lookupPtr(ip, kind) {
  try {
    var name = reverseDnsName(ip, kind);
    var data = await dnsLookup(name, "PTR");
    if (data.Status === 3) return { ok: true, names: [] };
    if (data.Status !== 0) return { ok: false, names: [], message: "PTR 查询未完成" };
    var names = dnsAnswers(data).filter(function (record) {
      return record.type === 12;
    }).map(function (record) {
      return cleanRecordName(record.data);
    }).filter(Boolean);
    return { ok: true, names: uniqueStrings(names) };
  } catch (error) {
    return { ok: false, names: [], error: error };
  }
}

async function resolveIpData(parsed) {
  var started = performance.now();
  var results = await Promise.allSettled([
    lookupGeo(parsed.value),
    lookupPtr(parsed.value, parsed.kind)
  ]);
  if (results[0].status !== "fulfilled") {
    throw results[0].reason || new LookupError("geo_failed", "归属地查询失败");
  }
  var geo = results[0].value;
  var ptr = results[1].status === "fulfilled"
    ? results[1].value
    : { ok: false, names: [], error: results[1].reason };
  return {
    kind: "ip",
    ipKind: parsed.kind,
    query: parsed.value,
    display: parsed.display,
    geo: geo,
    ptr: ptr,
    elapsed: performance.now() - started
  };
}

async function lookupReverseHosts(ip, force) {
  if (!force) {
    var cached = readReverseCache(ip);
    if (cached) return cached;
  }
  var url = "https://api.hackertarget.com/reverseiplookup/?q=" + encodeURIComponent(ip);
  var text = await fetchWithTimeout(url, {
    timeout: 19000,
    responseType: "text",
    headers: { "Accept": "text/plain" }
  });
  text = String(text || "").trim();
  if (!text) return { domains: [], total: 0, rawTotal: 0, cached: false };
  if (/api count exceeded/i.test(text) || /^error/i.test(text) || /invalid ip/i.test(text) || /^<html/i.test(text)) {
    throw new LookupError("quota", "第三方反查服务暂不可用");
  }

  var seen = Object.create(null);
  var groups = Object.create(null);
  var rawTotal = 0;
  text.split(/\r?\n/).forEach(function (line) {
    var domain = line.trim().toLowerCase().replace(/\.+$/, "");
    if (!domain || domain.length > 253) return;
    if (domain.slice(-5) === ".arpa") return;
    if (!isValidDomainName(domain)) return;
    if (seen[domain]) return;
    seen[domain] = true;
    rawTotal += 1;
    var root = registrableDomain(domain);
    if (!groups[root]) groups[root] = 0;
    groups[root] += 1;
  });

  var domains = Object.keys(groups).sort(function (left, right) {
    if (left.length !== right.length) return left.length - right.length;
    return left.localeCompare(right);
  });
  var total = domains.length;
  domains = domains.slice(0, MAX_REVERSE_DOMAINS);
  var result = { domains: domains, total: total, rawTotal: rawTotal, cached: false };
  writeReverseCache(ip, result);
  return result;
}

async function getMyIp() {
  try {
    var first = await fetchWithTimeout("https://ipwho.is/", {
      timeout: 10000,
      headers: { "Accept": "application/json" }
    });
    if (first && first.ip) {
      var parsedFirst = parseIPv4(first.ip) || normalizeIPv6(first.ip);
      if (parsedFirst) return parsedFirst;
    }
  } catch (error) {
    /* try the fallback */
  }
  var second = await fetchWithTimeout("https://api.ip.sb/geoip", {
    timeout: 10000,
    headers: { "Accept": "application/json" }
  });
  if (second && second.ip) {
    var parsedSecond = parseIPv4(second.ip) || normalizeIPv6(second.ip);
    if (parsedSecond) return parsedSecond;
  }
  throw new LookupError("my_ip", "没有获取到本机公网 IP");
}

state.history = loadHistory();
