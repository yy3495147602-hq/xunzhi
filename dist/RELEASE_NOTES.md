# 寻址 v1.0.0

> 输入域名看 IP，输入 IP 看归属地、PTR 主机名和同 IP 站点。

一个纯客户端的 Android 域名 / IP 查询工具，不需要登录，不需要 API Key。

## 功能

- 域名或完整网址 → A / AAAA、CNAME、名称服务器、TTL
- IP → 国家、城市、运营商、组织、ASN、时区、坐标
- IP → PTR 主机名、同 IP 站点（按主域名归并，缓存 24h）
- 点解析出的 IP 继续查归属地；带历史记录和“我的 IP”
- 原生剪贴板 / 分享、返回键状态处理

## 安装

- 文件：xunzhi-v1.0.0.apk
- 包名：com.dsh.xunzhi
- 最低 Android 6.0，建议 Android 9+ 且 WebView 保持更新
- 这是本地自签名安装包。系统提示“未知来源”时选择允许；如果 Play Protect 拦截，选择“仍要安装”。

## 校验

SHA-256：

    33c9e66cc8031a86c8ed6964b7892499830d49531eef463855b416ce1c3592b6

对应文件 SHA256SUMS 也随 Release 一起上传。

## 数据来源与限制

- DNS：AliDNS 公共 DNS-over-HTTPS
- 归属地：VORE-API、ipwho.is、ip.sb
- 同 IP 站点：HackerTarget
- 查询需要联网；查询内容会发送给上述第三方服务
- IP 归属地通常到城市级，不保证精确
- 同 IP 站点可能受 CDN、共享 IP、泛解析影响，仅供线索参考

## 源码

- 仓库：https://github.com/yy3495147602-hq/xunzhi
- Tag：v1.0.0
- 作者：HexAQILab

完整实现、数据链路和构建说明见仓库 README.md。
