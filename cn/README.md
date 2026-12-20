# riin-summaly 国内网站插件

对应上游 fruitriin/riin-summaly b629d102a51339d2099d2a49ec0470d6dc00dd2f。使用上游内置插件接口、缓存和通用解析。安装时只向 bin/summaly-server.ts 添加两个 import 和一行注册代码。无需新端口或外部服务。

## 运行

本分支已在 HTTP 服务入口注册插件。从仓库根目录执行以下命令。配置样例仅监听本机 8787 端口，已有配置时请手动对照合并。

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test cn/plugins.test.mjs test/twitter-oembed.test.ts
cp -n cn/config.example.toml config.toml
pnpm serve config.toml
```

在同一台服务器上运行 Misskey 时，预览代理地址填写 `http://127.0.0.1:8787/`。用以下命令测试服务。

```sh
curl -G http://127.0.0.1:8787/ --data-urlencode 'url=https://baike.baidu.com/item/人工智能/9180' --data-urlencode 'lang=zh-CN'
```

## 更新与恢复

更新前请备份本地配置，并记录当前 Git 提交。合并上游后检查 `bin/summaly-server.ts` 的插件注册和通用解析接口。只有在上游启动文件丢失注册代码时才需要运行 `node cn/install.mjs`。重启前先在备用端口验证。需要回滚时重新部署之前的提交和对应配置。

## 验证范围

B 站、微博、网易云音乐解析公开接口。其他站点读取公开页面，优先使用站点元数据、结构化数据与页面选择器。短链接仅在目标与原站点匹配时交给专用解析器。无法提取时调用上游通用解析，不提供登录凭据。站点可能限制访问。单元测试使用模拟数据。

上线抽查通过 B 站 BV 和 av、豆瓣电影、网易云音乐、V2EX 和 GitHub 的标题及图片。简书会检查原图地址，图片服务不可用时尝试作者头像。百度百科使用公开 BaikeLemmaCardApi 示例参数（https://www.bejson.com/knownjson/webInterface/），只发送词条名，校验词条名及链接中的编号。此接口没有可用性保证。知乎和百科无法获取内容时仅显示链接信息，不将编号当作正文标题。
## 电影、网盘与 X 链接

- 猫眼新闻按文章编号读取移动版标题、摘要和第一张配图。电影预告链接使用对应影片的简介和海报。
- 百度网盘、夸克网盘和阿里云盘只返回通用落地页时，卡片显示分享链接类型，省略推广语。卡片无法证明文件可用。
- X 主接口返回 403 或缺少可用内容时，会在剩余时限内尝试官方 oEmbed。备用卡片只取作者和纯文本，不嵌入远程 HTML。由于缺少敏感标记，备用卡片按敏感内容处理，不自动展开。此功能位于 `src/plugins/twitter.ts`，仅复制 `cn/` 目录不会启用。
