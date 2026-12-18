import { defineConfig } from 'vite'
import { configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  test: {
    // agent worktrees (.claude/worktrees/*) carry whole copies of the repo
    exclude: [...configDefaults.exclude, '.claude/**', 'dist/**'],
  },
})
