import { configDefaults, defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import { createRequire } from 'node:module'
import { fileURLToPath, URL } from 'node:url'

const require = createRequire(import.meta.url)
const mathJaxVersion = JSON.stringify(require('mathjax-full/package.json').version)

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [vue()],
  base: './',
  // MathJax otherwise tries to read its package version using Node's require at runtime.
  define: { PACKAGE_VERSION: mathJaxVersion },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    rollupOptions: {
      output: {
        manualChunks(id) {
          // prettier 单独分包（格式化页面才需要，体积大且无循环依赖）
          if (id.includes('prettier')) {
            return 'prettier'
          }
        }
      }
    }
  },
  test: {
    globals: true,
    exclude: [...configDefaults.exclude, 'e2e/**'],
    environment: 'jsdom'
  }
})
