# 早安呀~

家庭照护微信原生小程序 · 四期功能本机演示

<img src="docs/today.png" width="30%" alt="今日"> <img src="docs/menu.png" width="30%" alt="一周食谱"> <img src="docs/play.png" width="30%" alt="陪伴">

<img src="docs/music.png" width="30%" alt="音频播放测试"> <img src="docs/family.png" width="30%" alt="家庭权限"> <img src="docs/report.png" width="30%" alt="成长报告">

## 体验

- 浏览器试用请下载 [早安呀-离线演示.html](早安呀-离线演示.html) 后用 Chrome 或 Edge 打开。GitHub 的文件查看页只显示源代码。禁用脚本时有三个静态样例。存储受限时可临时试用。
- 微信开发者工具试用请导入本目录，仓库默认使用游客 AppID，编译后打开「今日」。无需服务器、密钥和 npm 安装。
- 点击小兔子卡片，改昵称、出生日期、提前天数和照护备忘。月龄按北京时间更新。
- 点击「喝奶」等入口保存记录。家庭页切换虚拟身份，查看同一份记录和不同操作权限。用管理员身份控制六个入口，隐藏入口保留已写记录。
- 此版本中的家庭成员均为模拟身份。演示资料只存在本设备，不要输入真实隐私。下拉刷新或重新进入页面可更新日期与记录。

| 入口 | 可以试什么 |
|---|---|
| 今日 | 宝宝档案、双月龄、日程提醒、六种快捷记录。家里有多个宝宝时先确认顶部昵称 |
| 吃饭 | 初始样例有七天菜单。妈妈是演示管理员，可锁住一餐再重新生成。自建档案先去「偏好」确认进食准备，在「食材」登记可用食材。自动模式由管理员第一次进入当周空计划时触发。档案的文字备注不会自动变成食材禁忌 |
| 陪伴 | 今日与七日推荐、活动打卡、中文与英文独立书架、上传封面、玩具轮换、成长树。展开详情可标记家中已有和兴趣 |
| 音乐 | 两段原创试听曲仅供演示。顺序、单曲循环、列表循环、随机和定时关闭。浏览器从设备导入，微信从聊天文件选择。录音要麦克风权限，音乐与照片单文件上限 20 MB |
| 家庭 → 成长与交接 | 成长记录、家庭任务、纪念册及报告。「更多」内有多宝宝、长辈大字、视频上限、记录开关、本地备份与恢复 |

浏览器与微信模拟器的本机存储相互独立。演示备份是包含家庭资料的明文 JSON，请妥善保管。备份只含资料和媒体引用，原件不随备份迁移。移出相册或音频库不会立即清除原件。提醒只在应用内展示。锁屏连续播放、后台定时和主动推送均未做真机承诺。

## 开发与验收

使用 Node.js 22 运行 `node --test tests/*.test.js`。测试会生成云函数需要的共享模块副本，源文件在 miniprogram/utils。每次修改共享模块后，部署前重新执行 `node prepare-cloud.js`。

更新页面后先运行 `node preview/build.js` 重建单文件。配置 Playwright 和 Chromium 后运行 `node preview/check.js` 与 `node preview/flows.js`。可通过环境变量 DEMO_BROWSER 指定 Chromium 可执行文件。浏览器使用隔离的虚拟家庭，测试会刷新 docs 中的截图。

[四期计划](docs/产品方案.md) · [数据设计与双机验收](docs/数据与验收.md)

## 微信云端联调准备

仓库默认使用游客 AppID，为离线演示；使用真实 AppID 时自动走云函数，云端失败会明确提示，不回退演示数据。以下为联调步骤；模拟器与单账号云端实测已通过，体验版双账号真机验收待完成。

1. 在本机配置开发者工具中的个人小程序 AppID 和自己的微信云开发环境。真实账号配置不进入仓库。
2. 目标环境为 PostgreSQL 模式（`pgdoc` 文档库 + PG 存储桶）与云函数 V2，仅支持 `Nodejs24.11`。`cloudbase/` 下的集合、索引与规则文件以及 `cloudbase/init.js` 仅适用于传统文档型环境：`node cloudbase/init.js --plan` 可离线预览并会提示 PG 不适用；正式执行会先读取环境信息，检测到 PostgreSQL 模式立即中止，不写任何集合、索引、权限或存储。PG 模式需在腾讯云侧云开发控制台（微信开发者工具云开发控制台暂不支持 PG 环境）完成：
   - 创建 PG Document 集合 `morning_users`、`morning_families`、`morning_invites`、`morning_days`、`morning_assets`，按 `cloudbase/indexes.json` 的字段建立索引，集合权限设为最严格的“无权限”（仅云函数服务端访问；PG Document 仅支持集合级基础权限，不支持安全规则）。
   - 创建 PG 存储桶 `morning-media`（环境不会自动创建），保持私有（`public=false`）且无需开放客户端 storage RLS；媒体上传由云函数按成员与上传许可签发单路径短期上传地址，客户端不直读写存储桶；云函数通过环境注入的 API Key（service_role）访问。具体参考步骤见 [数据与验收](docs/数据与验收.md)。
   - 当前状态（2026-12-21）：5 个 PG Document 集合及等价索引已创建，集合权限均为 `ADMINONLY`（无权限，仅云函数/管理端可访问），当前五个集合文档数均为 0；私有存储桶 `morning-media` 已创建（`public=false`，单文件上限 20 MB），storage RLS 策略 0 条，当前对象数为 0；`family` 已开启 API Key 设置并注入非空 `CLOUDBASE_APIKEY`（不回显密钥），使用 `wx-server-sdk 5.0.1-beta.2` 兼容 PG 模式；已通过本地自动化双身份回归与单账号真实微信云端验证（创建家庭与宝宝、记录写入与冷启动读回、邀请生成与自邀拒绝、私有媒体签名上传/核验/读取、页面渲染），验证用临时数据已按精确标识全部清理，清理后真实上下文冷启动 `op:read` 返回 `status=new`。
3. 在项目根目录执行 `node prepare-cloud.js`，按 `cloudbaserc.json` 上传部署 `family` 云函数并在云端安装依赖。`miniprogram/utils/store.js` 已配置环境 ID `morning-baby-d2gxs9pun5e0db88b`。`cloudfunctions/family` 使用 `wx-server-sdk 5.0.1-beta.2`（内嵌 `@cloudbase/node-sdk 4.2.2`）兼容 PG 模式；V2 不再自动下发临时密钥，需在函数配置中开启“API Key 设置”以注入 `CLOUDBASE_APIKEY`（当前已开启）；若关闭则数据库和存储访问会失败并提示重试。
4. 媒体上传采用云函数签发的单路径短期上传地址：`reserve` 校验成员角色、当前宝宝与扩展名白名单后写入上传许可，并由云函数使用服务端 `CLOUDBASE_APIKEY` 向 PG 存储申请约 60 秒有效的签名上传 URL（只对应 `morning/<家庭>/<随机名>.<扩展名>` 单个对象，密钥不下发）；小程序用 `wx.request` PUT 上传后调用 `verify`，云函数通过 PG 存储签名下载接口读取对象并校验大小与许可，再由 `saveSpace` 绑定到宝宝空间。读取通过 `mediaUrl` 校验当前家庭空间引用后由云函数签发 300 秒临时链接；移出媒体会撤销对应上传许可，移出成员后拒绝访问。私有桶 `morning-media` 保持 `public=false`，storage RLS 仍为 0 条，客户端无直读写权限。上传签名地址与临时下载地址均使用同一主机 `https://morning-baby-d2gxs9pun5e0db88b.api.tcloudbasegateway.com`：已配置 **request 合法域名**，已实测 `wx.request` PUT 上传、GET 读取、页面 `<image>` 渲染与 `wx.previewMedia` 均正常；`wx.downloadFile` 仍需同主机的 **downloadFile 合法域名**（当前流程未使用，不阻塞；如后续使用再补充），无需 uploadFile 合法域名。原生 `wx.cloud.uploadFile` 在当前 0 条 RLS 下被拒绝（`-501000`），`wx.cloud.getTempFileURL`/`downloadFile` 对 PG 私有桶不可用，因此保持签名直传方案，不新增通用转发或降低安全性。
5. 双账号闭环：A 在「家庭」页点「生成一次性邀请码」，可点「复制邀请码」或「分享给家人」；B 用另一个微信身份进入「家庭」页填写称呼和 16 位邀请码后点「申请加入」，等待管理员确认（可点「更新状态」、下拉刷新或「撤销申请」）；A 在「家庭 → 待审批申请」点「审核」选择设为照护成员/只读成员/拒绝申请；B 刷新后进入同一家庭，双方看到同一宝宝与记录。被拒绝或被移出会显示对应提示；已加入家庭或自己尝试加入会被服务端拒绝。邀请码 15 分钟有效、仅可使用一次。
6. 先用虚拟资料验证授权、申请、审批、记录与撤权。微信公众平台仅添加家人为体验成员，使用体验版，不提交正式发布。确认环境计费和额度后再存真实资料。

云函数授权后短时签发文件链接。已签发的链接与用户已下载的内容不能即时收回。媒体核验涉及服务端读取文件，请评估流量和函数资源。视频按有效记录计算，每个文件最高 20 MB，全家累计最高 500 MB，设备实际可用空间可能更少。大文件上传失败、孤立文件清理和真实多端权限在启用家庭云环境前仍需验收。

## 内容边界

240 个内置菜谱由主食、蔬菜、蛋白食物组合成备餐模板，150 项亲子活动由 80 种道具玩法及不同互动方式组成。书目、玩法和月龄标签供家庭筛选，未做逐项专业审定。默认示例的已尝试食材和喂养能力是虚拟资料。切勿照搬到宝宝的真实档案。

早产宝宝开始辅食与调整质地需要结合进食准备和随访意见，食材文字匹配无法识别所有过敏原。请家长核对实际配料、交叉接触风险和制作方法。参考 [剑桥大学医院早产宝宝辅食指引](https://www.cuh.nhs.uk/patient-information/weaning-babies-born-prematurely/)、[NHS 食物过敏](https://www.nhs.uk/best-start-in-life/baby/weaning/safe-weaning/food-allergies/) 和 [CDC 吞咽与呛噎风险](https://www.cdc.gov/infant-toddler-nutrition/foods-and-drinks/choking-hazards.html)。
