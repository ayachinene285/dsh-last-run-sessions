# dsh-last-run-sessions

DSH 侧栏的「本次启动」只在这次进程里有效：DSH 一关，它就空了。这个插件补了下一层：
在「本次启动」旁边再加一个 **上次启动** 页签，列出**上一次运行**里还留在「本次启动」中的会话——
也就是你上次关机前没被右键移除的那些，用来第二天接着昨天的活。

## 它怎么知道「上一次」是哪些

运行期间，插件每隔几秒（会话有变化时立刻）把「本次启动」的列表快照一份：

- 只算这次启动之后更新过、不是空会话的会话；
- 再按 `dsh-run-sessions` 的现场状态，去掉你在「本次启动」里右键移除的；
- 快照带一个「进程启动时间」标记，存在浏览器 `localStorage` 的
  `dsh-last-run-sessions.state.v1` 里。

下次打开 DSH，进程启动时间变了，上一次的快照就自动变成「上次启动」。
刷新页面（同一个进程）不会误判成「上次启动」。

## 用法

- 侧栏「任务 / 频道 / 本次启动」后面多一个 **上次启动** 页签；
- 点一行直接打开那条会话；
- 右键「从上次启动移除」只从这个列表里去掉，不影响 DSH 里的会话；
- 列表底部「恢复」把它们放回来，「清除这条记录」把整份上次启动记录删掉。

没有历史记录时（第一次装、或者刚清过），页签里会说明下一次重启后才有内容。

## 和 dsh-run-sessions 的关系

纯粹的叠加：本插件只**读**官方会话仓库和 `dsh-run-sessions` 存在 localStorage 里的
「已移除 / 手动顺序」，不写任何会话数据，也不改它的配置。不装 `dsh-run-sessions` 也能用，
只是「已移除」那一步自然就没有了。

## 安装

1. clone 或者下载到任意目录；
2. 装进 profile：`dsh plugin --profile <profile 名> add <插件目录>`；桌面版的 profile 由应用自己管理，
   命令被拒的话，在「插件」页里装，或者手动把 `dsh-last-run-sessions` 加到 profile 的
   `package.json`（`dependencies` 与 `dsh.profile.bundles` 都要）；
3. **完全退出 DSH 再打开**。客户端 bundle 与宿主模块都是启动时加载的，刷新页面不生效。

## 数据

- 宿主接口：`GET /api/dsh-last-run-sessions/state` → `{ startedAt, now, pid }`，只读；
- 快照：浏览器 `localStorage` 的 `dsh-last-run-sessions.state.v1`，格式
  `{ current: { runId, at, ids }, previous: { runId, at, ids, hidden } }`；
- 不写磁盘、不改会话文件、不联网。

## 许可

MIT。
