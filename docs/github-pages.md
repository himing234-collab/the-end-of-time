# 部署到 GitHub Pages

项目已经带 `vite.config.js`，支持 GitHub Pages 子路径部署。当前仓库没有包含自动部署 workflow（推送时 GitHub CLI 令牌缺少 `workflow` 权限），可以通过下面任一方式部署。

## 方式一：在 GitHub 网页添加 workflow

在仓库根目录新建 `.github/workflows/deploy.yml`，粘贴：

```yaml
name: Deploy to GitHub Pages

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: pages
  cancel-in-progress: true

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npm run build
        env:
          BASE_PATH: /${{ github.event.repository.name }}/
      - uses: actions/configure-pages@v5
        with:
          enablement: true
      - uses: actions/upload-pages-artifact@v3
        with:
          path: dist

  deploy:
    needs: build
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - id: deployment
        uses: actions/deploy-pages@v4
```

推送后 Actions 会自动构建并部署到：

`https://himing234-collab.github.io/the-end-of-time/`

## 方式二：本地构建后用 gh-pages

```bash
npm install
BASE_PATH=/the-end-of-time/ npm run build
npx gh-pages -d dist --repo https://github.com/himing234-collab/the-end-of-time.git
```

## 方式三：给当前 GitHub CLI 增加 workflow 权限

```bash
gh auth refresh -h github.com -s workflow
```

完成授权后重新推送 `.github/workflows/deploy.yml` 即可自动部署。
