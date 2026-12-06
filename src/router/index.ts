import { createRouter, createWebHashHistory, RouteRecordRaw } from 'vue-router'

const routes: RouteRecordRaw[] = [
  {
    path: '/',
    component: () => import('../components/Layout/MainLayout.vue'),
    children: [
      {
        path: '',
        name: 'Home',
        component: () => import('../views/Home.vue'),
        meta: { title: '首页' }
      },
      {
        path: 'diff',
        name: 'Diff',
        component: () => import('../views/DiffView.vue'),
        meta: { title: 'Diff 工具' }
      },
      {
        path: 'formatter',
        name: 'Formatter',
        component: () => import('../views/FormatterView.vue'),
        meta: { title: '代码格式化' }
      },
      {
        path: 'markdown',
        name: 'Markdown',
        component: () => import('../views/MarkdownView.vue'),
        meta: { title: 'Markdown 在线渲染' }
      },
      {
        path: 'json-compare',
        name: 'JsonCompare',
        component: () => import('../views/JsonCompareView.vue'),
        meta: { title: 'JSON/XML 对比' }
      },
      {
        path: 'hash',
        name: 'Hash',
        component: () => import('../views/HashView.vue'),
        meta: { title: 'Hash 计算' }
      },
      {
        path: 'totp',
        name: 'Totp',
        component: () => import('../views/TotpView.vue'),
        meta: { title: 'TOTP 验证码' }
      },
      {
        path: 'brick-assistant',
        name: 'BrickAssistant',
        component: () => import('../views/BrickAssistantView.vue'),
        meta: { title: '砖了个砖助手' }
      },
      {
        path: 'gobang',
        name: 'Gobang',
        component: () => import('../views/GobangView.vue'),
        meta: { title: '五子棋' }
      },
      {
        path: 'game24',
        name: 'Game24',
        component: () => import('../views/Game24View.vue'),
        meta: { title: '24 点' }
      },
      {
        path: 'showhand',
        name: 'ShowHand',
        component: () => import('../views/ShowHandView.vue'),
        meta: { title: '梭哈' }
      },
      {
        path: 'mahjong',
        name: 'Mahjong',
        component: () => import('../views/MahjongView.vue'),
        meta: { title: '广东麻将' }
      },
      {
        path: 'base64',
        name: 'Base64',
        component: () => import('../views/Base64View.vue'),
        meta: { title: 'Base64 查看' }
      },
      {
        path: 'math-ten',
        name: 'MathTen',
        component: () => import('../views/MathTenView.vue'),
        meta: { title: '凑十破十' }
      },
      {
        path: 'multiplication',
        name: 'Multiplication',
        component: () => import('../views/MultiplicationView.vue'),
        meta: { title: '小小乘法表' }
      },
      {
        path: 'phone-lock',
        name: 'PhoneLock',
        component: () => import('../views/PhoneLockView.vue'),
        meta: { title: '猜密码' }
      },
      {
        path: 'stream-merge',
        name: 'StreamMerge',
        component: () => import('../views/StreamMergeView.vue'),
        meta: { title: 'LLM 流式整理' }
      },
      {
        path: 'bitmap',
        name: 'Bitmap',
        component: () => import('../views/BitmapView.vue'),
        meta: { title: '图片转点阵' }
      },
      {
        path: 'mortgage',
        name: 'Mortgage',
        component: () => import('../views/MortgageView.vue'),
        meta: { title: '房贷助手' }
      },
      {
        path: 'p2p',
        name: 'P2PFile',
        component: () => import('../views/P2PFileView.vue'),
        meta: { title: '聊天 + 文件直传' }
      }
    ]
  }
]

const router = createRouter({
  history: createWebHashHistory(import.meta.env.BASE_URL),
  routes
})

export default router
