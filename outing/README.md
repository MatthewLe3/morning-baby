# 早安呀 · 亲子探索初版

直接打开 [离线样版](review/早安呀-遛娃初版.html)。网页使用相同的页面逻辑和样式，定位只演示未接入提示，不采集位置。修改后运行 node build.js 重新生成。node --test check.test.cjs profile.test.cjs 运行模拟定位与搜索测试。安装 Playwright 并设置 DEMO_BROWSER 指向 Chrome 后可运行 node preview.cjs 检查交互和截图。

## 微信开发版

将 outing 文件夹作为独立微信开发者工具项目导入。与旧项目共用 AppID，保留旧项目入口。此目录为可体验的设计稿，不要直接上传含模拟地点的版本。

1. 在微信后台核实个人主体类目、开通 wx.getFuzzyLocation，完成定位场景及隐私保护指引配置。仅点击定位查找后获取 GCJ-02 大致位置，拒绝时仍可返回示例。没有后台追踪。
2. 确认 app/pages/index.js 中云环境。云函数 outingSearch 使用 wx-server-sdk 和腾讯位置服务 WebService。配置服务端环境变量 QQMAP_KEY，开通逆地址解析、行政区列表和地点搜索权限，按授权范围配置访问限制和调用额度。设置云函数超时 30 秒，云端安装依赖。不要把密钥放入小程序。
3. 位置由云函数转交腾讯位置服务，业务代码不持久保存用户坐标，仅缓存行政区列表。上线前检查云日志留存、地图条款及授权，并按实际处理方式披露。附近单类至多 20 条，使用自动扩围再按 15 公里过滤。邻市按城市中心直线距离在 180 公里内选最近三个，排除本市并过滤过远结果。结果不代表可驾车里程或适合一岁宝宝的认证。
4. 真机测试首次授权、拒绝、切换城市范围、无结果、地图跳转。上线前将示例天气、价格、场馆设施和行程替换为经授权核实的数据或移除。真实查询目前只提供地点、直线距离、地址、地图跳转。

参考 [微信定位](https://developers.weixin.qq.com/miniprogram/dev/api/location/wx.getFuzzyLocation.html) · [腾讯地点搜索](https://lbs.qq.com/service/webService/webServiceGuide/search/webServiceSearch) · [行政区划](https://lbs.qq.com/service/webService/webServiceGuide/search/webServiceDistrict)

## 我的与个人云服务

自定义底栏为今天、陪玩、遛娃、行程、我的。个人中心展示地点、行程和玩法，保存月龄与结构化偏好。地图收藏保留场所坐标，不保存出发坐标。行程目前基于示例场所。示例地点排序使用预算、交通、时长、类型、已知设施和收藏偏好。月龄和阶段仅作资料设置，未提供发育评估。

微信版首次主动保存或点击开启同步时确认。账号由 outingProfile 使用微信上下文 APPID 和 OPENID 识别，无需密码或手机号。服务端以账号为文档主键，在单个事务内校验版本和更新数据。旧数据仅确认导入后合并，写入成功才清除旧副本。删除只涉及本功能的四份个人文档、同步标记与旧收藏。原家庭服务不受影响。

本次未部署。cloudfunctions/outingProfile/collections.json 仅描述集合及权限要求，不会自动创建。部署时四个集合 outing_users、outing_favorites、outing_trips、outing_preferences 均需设置客户端无权限（PG 文档库使用基础权限“无权限”），仅允许服务端访问。云函数使用微信 SDK，保留 AppID 校验，不开启 HTTP 访问。上线前验证事务、微信身份、隐私指引与双机同步。网页预览用独立浏览器存储模拟，不调用上述服务。

在 outing 目录执行 node --test check.test.cjs profile.test.cjs。运行 node build.js 后用 node preview.cjs 做四种宽度的浏览器测试。模拟测试无法验证真实云资源配置。
