# 本地回归与性能对照

以下均为本机模拟，不调用真实模型。示例从仓库根目录用 Bash / Git Bash 执行，Python 在 Windows 可将 `python` 换成 `py -3`。需要 Node.js 22.19+ 或 24 LTS、pnpm、Python 3、Playwright 和已安装的 Microsoft Edge。

## 准备独立环境

测试会重建配置，改变密钥、路由、健康状态和日志。只用专门的本地测试目录，不能复用开发库、生产绑定或设置了个人管理口令的环境。`GW_BASE` 必须是显式的 `http://127.0.0.1:端口` 或 `http://localhost:端口`。初始化脚本只接受空配置或带测试标记且指向模拟上游的配置。

```bash
pnpm install --prod=false --frozen-lockfile
(cd worker && npm install)
pnpm build && pnpm lint && (cd worker && npm run check)
python -m pip install playwright
```

先完成构建，以下两组命令分别在单独终端保持运行。端口被占用时先确认服务归属；模拟上游固定为 `8798`，Worker 端口可按需调整。

```bash
# 终端 A：两个版本共用这一份模拟上游
node server/mock-upstream.mjs 8798
```

```bash
# 终端 B：当前版本，独立本地 D1
node worker/node_modules/wrangler/bin/wrangler.js dev -c wrangler.toml \
  --local --ip 127.0.0.1 --port 18992 --inspector-port 19801 \
  --persist-to .wrangler/gateway-check/new-d1
```

## 功能回归

等 Worker 就绪后在另一个终端依次执行。每次初始化写入 10 个模拟上游、9 条链路及测试密钥。浏览器检查会使用系统剪贴板复制模拟值。

```bash
export GW_BASE=http://127.0.0.1:18992 PYTHONUTF8=1
node seed-local.mjs && pnpm test:gateway
node seed-local.mjs && ARTIFACT_DIR=.wrangler/gateway-check/ui python tests/console-smoke.py
```

- `pnpm test:gateway` 顺序运行 `test-gateway.mjs`、`test-quota.mjs`、`test-transport.mjs`、`tests/admin-actions.mjs`。覆盖真实模拟命中分布、错误分类、重试、密钥轮换与撤销、额度清理、二进制响应、SSE 首块、取消和空闲超时。另测两种网关前缀的预检、停用上游后的模型列表、并发争抢同一链路时的节点与双密钥分布。传输还覆盖长对话 gzip 上传、异常编码、解压大小限制、普通 JSON 压缩协商与 SSE/二进制免转换。管理接口另测模型对话测活、异常响应、命中次数、状态不变、链路删除与并发保护。此轮通过 48 + 45 + 36 + 14 项。
- `console-smoke.py` 在浅色和深色下遍历 320、390、768、1024、1440px 的六个分区，另测矮屏弹窗、键盘、登录、复制、保存、启停、请求测试、模块下载失败和快速切换等。另测单个/批量模型测活、停止队列、取消删除和确认后切换链路。最新界面回归通过 69 项，并核对唯一「晨岚入江」底景位于内容之下、禁用点击、仅使用本地填充形与渐变且不造成横向溢出，卡片与端点卡不含重复山水；桌面侧栏实测 224→约 71→78px 的回弹、偏好持久化、折叠后的键盘与状态可用性，以及手机忽略折叠偏好和 `prefers-reduced-motion` 立即切换；截图和 `checks.json` 写入 `ARTIFACT_DIR`。预览路径及旧后端回退通过浏览器拦截模拟，不代表已对真实 PocketBase 实例验收。
- `pnpm build` 后本地 Wrangler 偶发热重载不完整，根路径或 `/assets/*` 会短暂返回 404。先确认 `dist/index.html` 与资源存在、核对进程后重启自己的本地 Worker，再开始测试；不要把这种 404 当作构建或源码错误，也不要在回归运行期间重建。
- 本地 workerd 对完全静默连接可能到下一次写入才感知客户端断开。持续输出时检查取消是否传播；静默流另测空闲超时并核对上游真实断开，不把自然结束当成取消。刻意中断流时本地日志可能出现 `AbortError`。

## 公网入口测速（与本地模型测试分开）

在需要诊断的网络上运行。使用自有网关的 HTTPS Base URL；无密钥，只访问公开模型列表、聊天预检及 Cloudflare trace，不发起推理。默认 5 轮，可选 1–20 轮，地址族为 `auto`、4 或 6。

```bash
node tests/bench-entry.mjs https://your-domain.example/v1 7 auto
```

每轮新建 HTTP/2 连接。单位毫秒：`setup` 为 DNS、TCP 和 TLS 建连总耗时（可能复用系统 DNS 缓存）；`cold` 为含建连的模型列表首响应头，`options` 和 `warm` 是同连接的预检与模型列表首响应头。这里的冷/热描述连接，不代表 Worker 是否冷启动。只有成功轮次参与统计，出现失败会以非零退出。`warp=on` 的结果不代表本地 ISP 直连。

诊断真实对话可查看响应的 `Server-Timing`：`route` 为读取路由快照之前至完成的耗时，`input` 为鉴权后等待读取、解压与解析请求体的时间，`dispatch` 为开始处理到第一次发往上游，`gateway` 为开始处理到网关返回响应；各阶段有重叠，不要相加，也不等于客户端看到第一个 token 的时间。浏览器的跨域 OPTIONS 可复用至多 7200 秒；不缓存授权结果、模型列表、对话和 SSE。

生产部署时，先用 D1 只读查询结果的 `meta.served_by_primary` 和 `meta.served_by_colo` 确认主库位置。可对比 `[placement]` 下的 `mode = "smart"` 与临近主库的 `region`（二选一；例如主库为 HKG 时测试 `region = "aws:ap-east-1"`）。使用同一份 Worker 构建和相同入口，分别记录 `CF-Ray` 后缀（入口）、`CF-Placement`（执行位置）、`Server-Timing: models;dur=...`（列表处理）与客户端首字节。固定执行区域不会改变用户接入的 Cloudflare 节点。若数据库迁移或主要上游变更，重新比较再选择。

## Node 客户端与长请求对照

[Node 传输适配器](../clients/node/README.md)单独安装和测试，不作为 Worker 或前端依赖。先在仓库根执行 `npm --prefix clients/node ci` 和 `npm --prefix clients/node test`。

按下一节启动两个隔离本地 Worker（左边为不支持 gzip 的上一版，右边为支持 gzip 的新版），用各自的 `GW_BASE` 运行 `node seed-local.mjs`。单独启动模拟上游，保持无其他请求。然后运行：

```bash
BENCH_BASES=http://127.0.0.1:18993,http://127.0.0.1:18992 UPLOAD_MBPS=4 node clients/node/bench-upload.mjs
```

脚本只接受两个独立的 127.0.0.1 模拟库，使用固定的 480 条混合语言消息，分别测量原版明文、新版明文和新版 gzip。模拟上传速率可设为 1–1000 Mbps；每组预热一次，再交替五轮。统计收到第一个含模拟文本的 SSE 事件用时，核对 18 次上游命中与结束标记。设 `BENCH_RELAY=1` 可加入通过本地 relay 的第四组，核对 gzip 上传、流式首段及结束标记，共 24 次命中。这里是明文 HTTP 回环测试，HTTP/2 协商与复用另用 HTTPS 测速的 TLS/ALPN 和连接数验证。两端先各自设定 GW_BASE 并执行 seed-local.mjs，测速期间不要并行运行会改动配置或使用同一模拟上游的测试。这不是公网速度或真实推理首 token。

## 新旧版本对照

先准备原版 `741d6fe`（需本地 Git 历史包含该提交）。以下用仓库外的新目录构建，不切换当前工作区。`tests/bench-console.py` 的旧版断言对应此基线的同页布局。

```bash
# 终端 C：旧版前后端，用与新版相同的 Wrangler 启动
BASELINE=$(mktemp -d ../gateway-baseline.XXXXXX)
git archive 741d6fe | tar -x -C "$BASELINE"
(cd "$BASELINE" && pnpm install --prod=false --frozen-lockfile --ignore-scripts && pnpm build) && \
node worker/node_modules/wrangler/bin/wrangler.js dev -c "$BASELINE/wrangler.toml" \
  --local --ip 127.0.0.1 --port 18993 --inspector-port 19802 \
  --persist-to .wrangler/gateway-check/old-d1
```

确认两个 Worker 的首页分别是原版和新版，且使用不同的 `--persist-to`。**构建、回归、网关测速、浏览器测速分开运行**：改动 `dist` 会触发 Wrangler 热重载，其他调用会污染模拟命中计数。不要同时打开管理台测活。

```bash
OLD=http://127.0.0.1:18993
NEW=http://127.0.0.1:18992
export BENCH_BASES="$OLD,$NEW" PYTHONUTF8=1
OUT=.wrangler/gateway-check
mkdir -p "$OUT"
seed_both() { GW_BASE="$OLD" node seed-local.mjs && GW_BASE="$NEW" node seed-local.mjs; }

seed_both && BENCH_SAMPLES=150 BENCH_FAILURES=7 \
  BENCH_OUTPUT="$OUT/gateway.json" node bench-gateway.mjs

seed_both && CONSOLE_SAMPLES=7 CONSOLE_BENCH_OUTPUT="$OUT/console.json" \
  python tests/bench-console.py
```

`BENCH_BASES` 顺序为原版、新版。每组测试前重新初始化；网关脚本在结束时恢复调度策略，但不会回滚计数和健康记录。回归或测速后可用 Ctrl+C 停止对应终端的服务。原版目录和测试 D1 只用于本地复现。

## 本次结果：原版 → 新版

Windows、Node.js 24.14.0、Wrangler 4.177.0、Edge 159.0.4402.78。两版交替采样，使用同一模拟上游和独立本地 D1。未测生产 Cloudflare 边缘、真实运营商网络或模型推理速度。

### 网关 `/v1/chat/completions`

单位 ms；每格为**中位数 / P95**，P95 按最近秩计算。墙钟从发起请求到读完 JSON。`dispatch` 和 `gateway` 取自 `Server-Timing`，分别截止发出首个上游请求、准备向客户端返回响应。后者包含前者，不应相加。

| 场景 | 每版样本 | 墙钟 | dispatch | gateway | 每次上游请求数 |
|---|---:|---|---|---|---:|
| `keys` 单节点双密钥 | 150 | 25.0 / 30.8 → 24.1 / 29.6 | 6 / 9 → 5 / 7 | 7 / 11 → 6 / 9 | 1 → 1 |
| `rr3` 三节点轮询 | 150 | 27.5 / 34.1 → 25.2 / 35.2 | 8 / 11 → 6 / 10 | 9 / 13 → 7 / 11 | 1 → 1 |
| `timeout` 慢节点后切换 | 7 | 4224.5 / 4234.8 → 2044.6 / 2059.5 | 4 / 6 → 4 / 5 | 4203 / 4218 → 2029 / 2041 | 3 → 2 |

- 正常链路每版各预热 5 次再计时，使用 `round_robin`。超时链路使用 `fallback`，每次重置慢节点健康记录，确保确实经过 2 秒超时。两版均开启同节点重试和故障转移。响应正文、命中节点、尝试次数和模拟上游实际请求增量都必须匹配。
- 正常请求中位数分别减少 0.9ms 和 2.3ms。单节点首轮 30 次的 P95 曾从 40.8ms 增至 47ms，扩大到 150 次未复现；三节点本轮 P95 则增加 1.1ms。不能据此认为尾延迟普遍降低。
- 最明确的收益是有备选时不重复等慢节点，超时切换中位数减少约 51.6%。仅有 7 次故障样本，本表该组 P95 等于最大值，不用于推断长期分位数。

### 管理台

Edge 无头模式、1440×900、已登录浅色主题。每版每档延迟各 7 个新浏览器上下文，CDP 禁用缓存和 Service Worker，只模拟固定延迟，不限制带宽。下表取中位数，单位 ms。总览终点为实际接入地址和四张正确指标卡可见的动画帧，不包含随后为收集全部自动下载资源而等待的 `networkidle`。

| CDP 延迟 | 总览可用：原版 → 新版 | 新版首次打开上游 | 再首次打开链路 |
|---|---:|---:|---:|
| 0ms | 286.2 → 205.6 | 56.9 | 47.4 |
| 180ms | 746.5 → 499.7 | 228.1 | 226.8 |

原版同页加载上游和链路，无独立切换动作。新版从点击计时到实际 10 张上游卡片或 5 行节点显示；先打开上游新增 2 个 JS/CSS 请求，随后打开链路复用共享控件，新增 1 个请求。

| 首屏 JS/CSS（不含 HTML、API、图标） | 原版 | 新版 |
|---|---:|---:|
| 请求数 | 7 | 4 |
| 解码后字节 `decodedBodySize` | 448269 | 333537 |
| 编码响应体字节 `encodedBodySize` | 165730 | 128105 |
| 浏览器报告的传输字节 `transferSize`（含响应头开销） | 167830 | 129305 |
| 离线逐文件 gzip 级别 9 字节 | 129838 | 103454 |

两版首屏均只有 1 个 dashboard 请求。首屏 JS/CSS 传输量下降约 23.0%；若连同延迟加载模块统计，全部构建 JS/CSS 原始字节为 569799 → 514240，逐文件 gzip 为 174352 → 169559，降幅分别为 9.8% 和 2.7%。

### 实现参考

参考 [FlareRouter](https://github.com/HenryYannis/FlareRouter) 的顺序容灾、轮询和流式转发思路，在本项目现有 Worker + D1 中实现。没有引入额外的出站中转服务。相关实现见 [store.ts](../worker/src/store.ts) 和 [gateway.ts](../worker/src/gateway.ts)。
