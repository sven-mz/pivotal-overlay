import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, path.resolve(import.meta.dirname, '..'), '')
  const target = 'http://127.0.0.1:' + (env.SERVER_PORT || '3000')
  const proxy = { '/feed': {target:env.WS_PORT ? 'ws://127.0.0.1:' + env.WS_PORT : target.replace('http','ws'),ws:true}, ...Object.fromEntries(['/api','/images','/huds','/health'].map(prefix=>[prefix,target])) }
  // Vite refuses names it does not know. The server already lists them, and only this setting is read from its file.
  const { CLIENT_ORIGINS = '' } = loadEnv(mode, path.resolve(import.meta.dirname, '../server'), 'CLIENT_ORIGINS')
  const allowedHosts = CLIENT_ORIGINS.split(',').filter(origin => URL.canParse(origin)).map(origin => new URL(origin).hostname)
  return {
    plugins: [react()],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, './src'),
      },
    },
    build: {
      rolldownOptions: {
        input: ['index.html', 'scenes.html', 'settings.html'].map(page => path.resolve(import.meta.dirname, page)),
        output: {
          entryFileNames: 'assets/js/[name]-[hash].js',
          // Each radar is a script of its own, because its SVG is loaded as text.
          chunkFileNames: chunk => `assets/${chunk.facadeModuleId?.includes('/radars/') ? 'radars' : 'js'}/[name]-[hash].js`,
          assetFileNames: ({names}) => {
            const name = names[0] ?? ''
            const folder = /\.css$/i.test(name) ? 'css/' : /\.(woff2?|ttf|otf)$/i.test(name) ? 'fonts/'
              : /\.(png|jpe?g|webp|svg|gif|avif)$/i.test(name) ? 'images/' : ''
            return `assets/${folder}[name]-[hash][extname]`
          },
        },
      },
    },
    preview: {proxy},
    server: {
      proxy,
      allowedHosts,
      // The radar drawings are part of the client but are kept with the other images.
      fs: {allow: ['.', '../server/images/radars'].map(dir => path.resolve(import.meta.dirname, dir))},
      port: parseInt(env.CLIENT_PORT || '5176'),
    },
  }
})
