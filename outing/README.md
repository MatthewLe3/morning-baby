# 早安呀 · 亲子探索

用微信开发者工具导入 outing 目录，与旧项目共用 AppID。自定义底栏依次为陪玩、遛娃、今天、行程、我的。启动默认进入今天。出生日期和预产期只存本机，早产时从预产期起算纠正月龄。

[离线交互样版](review/早安呀-遛娃初版.html) 使用示例场所和浏览器存储，不能验证微信定位与云端同步。运行 node --test *.test.cjs 执行自动测试。修改后运行 node build.js 生成预览，安装 Playwright 并配置 DEMO_BROWSER 指向 Chrome 后用 node preview.cjs 检查四种宽度。

## 云端配置

三个云函数均已部署。部署前在各函数目录安装生产依赖，并设置 TCB_ENV_ID。密钥仅在云端设置，不写入项目。

- outingSearch 使用腾讯位置服务 WebService，在函数环境变量中设置 QQMAP_KEY 和 QQMAP_SK。需要地点搜索、逆地址解析和行政区列表额度。手选 36 个城市之一时跳过逆地址解析，同一实例缓存手选城市查询 5 分钟。自动定位使用微信大致位置，业务代码不持久保存出发坐标。附近查询至多 20 个结果，过滤直线距离超过 15 公里的地点。周边游选择 180 公里内最近的三个邻市，按直线距离排序。错误码 121 表示额度耗尽，恢复后需复测周边游。
- outingWeather 按 0.1 度网格请求 Open-Meteo 天气。上线前核实服务授权及隐私披露。
- outingProfile 使用微信上下文校验 APPID 和 OPENID，在事务中保存收藏、偏好与行程。收藏和行程包含场所坐标。四个 outing_ 集合均为仅服务端访问。个人服务数据库凭据仍需在 CloudBase 控制台配置并验证，真实读取、写入、删除及双机同步尚未通过联调。旧家庭服务独立。

## 提审前

在微信后台核实个人主体类目、开通 wx.getFuzzyLocation 并配置隐私保护指引。申请配图可使用 [附近游](review/定位申请-附近游.png) 和 [周边城市游](review/定位申请-周边城市游.png)。在真机上检查首次授权、拒绝、切换范围、无结果和地图跳转。地点来自腾讯地图，出行时间为估算，未接入美团、团购或实时票价。上线前核实展示内容及授权。

[微信大致定位](https://developers.weixin.qq.com/miniprogram/dev/api/location/wx.getFuzzyLocation.html) · [腾讯地图控制台](https://lbs.qq.com/dev/console/home)
