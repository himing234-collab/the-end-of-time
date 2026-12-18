# 时间的尽头 · THE END OF TIME

**[试玩三章版《时间的尽头》](https://himing234-collab.github.io/the-end-of-time/observatory/)** · [源码与离线版](observatory/app/)

拖拽环绕黑洞，切换余晖、视界和静寂，长按画面穿越事件视界。

一个用 **Three.js** 写的交互式黑洞观测站。不是被动观看的宇宙演示，而是一个可以操控时间、质量与记忆残片的 Playable 3D 网页作品。

**在线体验：** https://himing234-collab.github.io/the-end-of-time/

**源码仓库：** https://github.com/himing234-collab/the-end-of-time

部署说明见 [docs/github-pages.md](docs/github-pages.md)。

![预览](docs/preview.png)

## 本地运行

```bash
npm install
npm run dev -- --port 4173
```

打开 http://localhost:4173/

Windows 也可以直接双击 `启动.bat`。

生产构建：

```bash
npm run build
npm run preview
```

## 操作

| 操作 | 说明 |
| --- | --- |
| 鼠标拖拽 | 环绕黑洞自由观察 |
| 滚轮 | 推近 / 拉远 |
| 点击事件视界 | 越过视界，进入坠落序列 |
| `Space` | 顺流 → 静止 → 逆流 循环切换 |
| `R` | 重置视角、质量与时间流向 |
| `F` | 全屏 |
| `M` | 静音 / 取消静音 |

## 可玩模块

### 1. 时间流向控制台
底部控制台提供 **逆流 / 静止 / 顺流** 三种时间状态：
- 顺流：吸积盘正常旋转，光子环呈暖橙色；
- 静止：时间冻结，触发青色冲击波、冷色去饱和与「TIME PAUSED」标识；
- 逆流：吸积盘倒转，光子环转为冷蓝，时钟显示 `T−`。

### 2. 奇点质量滑杆
拖动质量滑杆（0.6×–1.8×），黑洞阴影、吸积盘尺度与引力时间膨胀会实时变化。质量越大，事件视界越大，时间膨胀越明显。

### 3. 五枚时间残片 · 共振收集

**怎么收集：**

1. 进入观测后，黑洞周围会出现 5 个发光的菱形，带「时间残片 01–05」标签。
2. 点击任意一个残片，打开一段被遗忘的时间记忆。
3. 记忆卡上会显示这片残片的「共振频率」；在卡内点击 **顺流 / 静止 / 逆流**，让时间与残片同频。
4. 同频后「收下残片」变为可点击，点击即可收录。
5. 集齐 5 枚自动触发 TIME RESONANCE 隐藏奖励。

每枚残片只在与它**同频的时间流向**中出现；底部控制台可随时切换时间流向，也可打开「残片图鉴」查看每片残片所需的共振频率。

### 4. 时间共振 · 隐藏奖励
集齐 5 枚残片后，自动触发 **TIME RESONANCE**：

> 你听见了时间的心跳。

时间开始逆流，进入一段隐藏的蓝调观测状态。

![时间静止](docs/preview-pause.png)

### 5. 越过事件视界
点击黑洞或右下角「越过视界」，进入 7.6 秒的坠落序列：吸积盘拉成光带、星光拖尾、时间加速流逝，最终抵达「时间的尽头」结束卡。可返回外部宇宙继续观测。

## 移动端

![移动端](docs/preview-mobile.png)

## 技术实现

- **Three.js r187** + Vite
- 自定义全屏 **raymarch 黑洞着色器**：
  - Schwarzschild 近似光线弯曲
  - 程序化吸积盘、螺旋臂、多普勒增亮、体积雾
  - 星空、星云、光子环
- `EffectComposer` + `UnrealBloomPass` + 自定义 final pass（色差、暗角、胶片颗粒）
- CSS 黑色阴影层与光子环，确保事件视界纯黑
- 程序化 Web Audio 音景（无外部音频素材）
- 响应式布局，适配桌面与手机

## 性能与交互说明

- 测试环境（Chrome / D3D11 硬件加速 / 1440×900 / 高画质）约 **110–180 FPS**。
- 如设备较弱，可在网址后加 `?quality=low`；高画质可加 `?quality=high`。
- 控制台已移除大面积 `backdrop-filter`，避免移入时掉帧；HUD / 阴影尺寸也改为按需更新。
- 自定义光标监听全局指针，移到控制台、按钮、卡片上都不会消失；移出浏览器窗口才会隐藏。
- 点击「静止」会触发时间冻结冲击波、冷色去饱和与常驻「时间静止」标识。

## 目录

```
index.html
src/
  main.js                 主逻辑、交互、玩法状态机
  style.css               视觉与 HUD / 控制台 / 卡片样式
  audio.js                程序化音景
  shaders/
    blackhole.vert.js
    blackhole.frag.js     黑洞 raymarch 着色器
    final.frag.js         最终调色 / 色差 / 暗角
docs/                     预览图与 Pages 部署说明
scripts/smoke-test.mjs    Playwright 冒烟测试
vite.config.js
启动.bat
README.md
```

## 测试

```bash
npm run dev -- --port 4173
# 另开一个终端
node scripts/smoke-test.mjs
```

## 已验证

- 首页 → 观测 → 时间切换 → 质量调节 → 残片共振收集 → 档案 → 共振奖励 → 坠入 → 结束 → 返回，全流程通过
- 桌面 1440×900 与移动 390×844 布局通过
- 无控制台报错
- `npm run build` 通过
