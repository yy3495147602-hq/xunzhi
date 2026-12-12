# 寻址 / Xunzhi

> 输入域名看 IP，输入 IP 看归属地、PTR 主机名和同 IP 站点。

**作者 / 署名：HexAQILab**  
**版本：v1.0.0** · Android 6.0+（建议 Android 9+ 并使用较新的 WebView）

| 首页 | IP 查询 |
|:---:|:---:|
| ![首页](docs/preview-home.png) | ![IP 查询](docs/preview-ip.png) |

---

## 下载

- **GitHub Releases（推荐）**：https://github.com/yy3495147602-hq/xunzhi/releases/latest
- **仓库内安装包**：dist/xunzhi-v1.0.0.apk
- **SHA-256**：33c9e66cc8031a86c8ed6964b7892499830d49531eef463855b416ce1c3592b6

安装包为本地自签名，安装时允许“未知来源”即可；如果 Play Protect 提示风险，选择“仍要安装”。

## 功能

- **自适应输入**：自动识别域名、完整网址、IPv4、IPv6；网址会自动提取 hostname。
- **域名解析**：A / AAAA、CNAME 链、名称服务器（NS）、最低 TTL。
- **IP 归属地**：国家、省/州、城市、运营商、组织、ASN、时区、当地时间和坐标。
- **IP 反查**：
  - PTR 主机名，走 DNS 的 in-addr.arpa / ip6.arpa；
  - 同 IP 站点，来自 HackerTarget 反查库，按主域名归并。
- **继续下钻**：点解析出来的 IP 可直接查看归属地；点反查到的域名可继续解析。
- **本机 IP**：一键查询当前公网出口 IP。
- **历史记录**：仅保存在本机 localStorage，最多 18 条。
- **分享 / 复制**：Android 原生剪贴板和分享面板。
- **离线壳**：PWA manifest 与 Service Worker 也随项目提供；Android 包自身不依赖 Web 服务即可打开界面。

## 技术实现

### 1. Android 外壳

没有使用 React Native、Flutter 或远程网页，而是一个很小的原生 Java + WebView 壳：

- 主 Activity：android/src/com/dsh/xunzhi/MainActivity.java；
- 前端资源打包在 APK 的 assets/www/；
- WebViewClient.shouldInterceptRequest() 在本地为保留域名
  https://appassets.androidplatform.net/ 提供 HTML/CSS/JS；
- 页面按真实 HTTPS origin 运行，因此 fetch/CORS、localStorage 和 CSP 行为正常；
- addJavascriptInterface 只暴露几个必要方法：复制、分享、弹层状态、结果状态；
- 按返回键时先关闭历史弹层，再回到首页，最后才退出 App；
- 文件访问、内容访问、地理位置、明文流量均关闭，Android 自动备份也关闭。

依赖仅 Android framework，无 AndroidX / Gradle 依赖，因此 APK 约 287 KB。

### 2. 前端

web/ 里是零依赖的手写移动端：

- index.html：页面结构、CSP、PWA 声明；
- styles.css：深色移动端布局、响应式窄屏适配；
- core.js：输入解析、DNS/IP 查询、数据合并、缓存；
- app.js：渲染、历史、事件、剪贴板/分享、错误状态；
- manifest.webmanifest + sw.js：可选的 PWA 安装能力。

没有前端框架，没有 CDN，没有远程字体。

### 3. 数据链路

~~~text
域名 ──AliDNS DoH──> A / AAAA / CNAME / NS
  │
  └─ 点击 IP ──> 归属地 + PTR + 同 IP 站点

IP ──VORE / ipwho.is / ip.sb──> 国家、城市、运营商、ASN、时区、坐标
  ├──AliDNS PTR──> x.x.x.x.in-addr.arpa / ip6.arpa
  └──HackerTarget──> 同 IP 域名列表（按主域名归并，缓存 24h）
~~~

具体接口：

| 用途 | 接口 |
| --- | --- |
| DNS / PTR | https://dns.alidns.com/resolve（application/dns-json） |
| 中文归属地 | https://api.vore.top/api/IPdata?ip=... |
| 归属地备用 | https://ipwho.is/{ip}?lang=zh-CN |
| 归属地备用 | https://api.ip.sb/geoip/{ip} |
| 同 IP 站点 | https://api.hackertarget.com/reverseiplookup/?q=... |

- 归属地会并行请求 3 个公共接口，按优先级合并字段；某个接口失败不影响整体结果。
- 私有/保留地址（10/8、192.168/16、127/8、fc00::/7、fe80::/10 等）在本地直接识别，不会发去公共 IP 库。
- 同 IP 域名会去重、过滤无效主机名，再做粗略 eTLD+1 归并，避免一个泛解析域名刷屏。
- 反查结果缓存 24 小时，减少第三方免费额度消耗。
- CNAME 场景在 A/AAAA 无地址时会继续追一层最终别名。

### 4. 打包

不使用 Gradle，build-apk.sh 是完整构建脚本：

~~~text
aapt package → javac → d8 → 加入 classes.dex → zipalign → apksigner
~~~

- minSdk 23，targetSdk 34（API 34 也是为了兼容旧 aapt 的 resources.arsc 格式）；
- 输出 build/xunzhi-v1.0.0.apk；
- v1/v2/v3 签名均已验证；
- APK 内置本地图标、启动主题和自适应图标。

## 项目结构

~~~text
.
├── android/
│   ├── AndroidManifest.xml
│   ├── res/                    # 图标、主题、颜色
│   └── src/com/dsh/xunzhi/
│       └── MainActivity.java   # WebView 壳 + 本地 asset server + JS bridge
├── web/
│   ├── index.html
│   ├── styles.css
│   ├── core.js
│   ├── app.js
│   ├── manifest.webmanifest
│   ├── sw.js
│   └── icons/
├── docs/                       # README 截图
├── build-apk.sh                # 无 Gradle 打包脚本
└── README.md
~~~

生成目录 build/、sdk_download/、android/assets/www/ 和签名 keystore 都不入库。

## 构建

### 依赖

- JDK 17（至少 11）
- Android SDK Platform 34 的 android.jar
- Android build-tools 里的 d8
- aapt、zipalign、apksigner
- zip

在 ARM64 Linux 上，Google 的 build-tools 只有 x86_64 的 aapt/zipalign。本项目的构建环境使用 Debian/Ubuntu 的 ARM64 包：

~~~bash
sudo apt-get install -y openjdk-17-jdk-headless aapt zipalign apksigner unzip zip
~~~

再准备 Android 34 的 android.jar 和 build-tools 里的 d8。

### 一键构建

~~~bash
export ANDROID_JAR="$HOME/Android/Sdk/platforms/android-34/android.jar"
export BUILD_TOOLS_DIR="$HOME/Android/Sdk/build-tools/35.0.0"
./build-apk.sh
~~~

脚本也会自动尝试：

- $ANDROID_SDK_ROOT/platforms/android-34/android.jar
- $ANDROID_HOME/platforms/android-34/android.jar
- 项目本地 sdk_download/（仅开发缓存，不入库）
- $ANDROID_HOME/build-tools/*/d8

如果自动探测失败，可显式指定：

~~~bash
AAPT=/usr/bin/aapt \
ZIPALIGN=/usr/bin/zipalign \
APKSIGNER=/usr/bin/apksigner \
D8="$HOME/Android/Sdk/build-tools/35.0.0/d8" \
ANDROID_JAR="$HOME/Android/Sdk/platforms/android-34/android.jar" \
./build-apk.sh
~~~

### 签名

首次构建若没有 keystore，会在 build/xunzhi-release.keystore 生成一个本地自签名证书。正式分发时请自己提供：

~~~bash
KEYSTORE=/secure/path/release.keystore \
KEY_ALIAS=mykey \
KS_PASS='...' \
KEY_PASS='...' \
./build-apk.sh
~~~

不要提交 keystore 或密码。

## 数据与隐私

- App 没有自己的后端，不收集账号、设备 ID 或统计信息。
- 查询会从手机直接发往上面的第三方公共接口；这些服务会看到查询的域名/IP 和你的出口 IP。
- 查询历史只存在本机 WebView localStorage；android:allowBackup="false" 已关闭系统备份。
- 反查缓存同样只存在本机。
- 项目通过 CSP 限定可连接的数据接口，并关闭 WebView 的文件/内容访问与地理位置。

## 已知限制

- 依赖第三方免费接口；可能限流、超时或停服。App 有超时、降级和错误提示，但没有本地 DNS 服务器或离线 IP 库。
- IP 归属地通常只精确到城市级，不保证准确。
- 同 IP 站点是 HackerTarget 的反查线索；共享 IP、CDN、泛解析会产生误报，不能当资产结论。
- 域名查询依赖 AliDNS 的 DoH JSON 接口与 CORS 支持。
- 同 IP 站点反查只支持 IPv4；IPv6 仅做 PTR。

## 版本

- v1.0.0 · 初始版本
- 包名：com.dsh.xunzhi
- 构建环境：Ubuntu 24.04 / aarch64，JDK 17，Android SDK Platform 34
- Git 署名：HexAQILab

## 作者

**HexAQILab**

项目暂未附加开源许可证；如需公开分发，请补充 LICENSE。代码、图标与文案可自行修改。
