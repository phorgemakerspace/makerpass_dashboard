import { fileURLToPath } from 'node:url';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [sveltekit({ adapter: adapter() })],
	resolve: { alias: { '$lib': fileURLToPath(new URL('./src/lib', import.meta.url)) } },
	// Keep Vite's default exclusions and prevent direct access to private LMS files.
	server: {
		fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '*.lmsfile*'] },
		watch: { ignored: ['**/*.lmsfile*'] }
	},
	// Note: WebSocket server is disabled in development to avoid conflicts with Vite HMR
	// Use production mode (npm run build && npm run preview) to test WebSocket functionality
});
