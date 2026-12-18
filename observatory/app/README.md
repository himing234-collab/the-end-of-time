# 时间的尽头 · The End of Time

一场可交互的黑洞观测。三个章节依次改变轨道、视角和光谱。穿越事件视界后，可以回到上一次离开的轨道。

打开 `end-of-time.html` 即可在支持 WebGL 2 的浏览器中离线体验。网页、着色器、合成声场、海报和字体都在同一个 HTML 文件中。

## 操作

- 拖拽或滑动环绕。滚轮或双指捏合缩放。
- 点击「穿越事件视界」或长按画面下潜。按 Esc 或点击「返回观测轨道」返回。
- 1、2、3 切换章节。空格暂停或继续，V 倒流，R 重置视角。
- M 开关声场，F 切换全屏。

## 从源码运行

需要 Node.js 22.12 或更新版本。

```sh
npm ci
npm run dev
```

打开 http://localhost:3000/。使用 `npm run build` 构建，可部署 `dist`，其中 `dist/download` 包含单文件离线版和源码包。使用 `npm run preview` 预览生产构建。

## 浏览器测试

启动预览，再运行以下命令。

```sh
npx playwright install chromium
npm test
```

使用 `npm test -- --all-shots` 保存所有章节截图。可用 `TEST_URL` 指定预览地址或离线文件的 `file://` URL。可用 `TEST_SHOTS` 指定截图目录。

字体使用 Noto Serif SC。Three.js 与字体许可证见 `licenses`。
