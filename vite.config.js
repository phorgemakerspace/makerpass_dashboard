import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [sveltekit()],
	// Keep Vite's default exclusions and prevent direct access to private LMS files.
	server: {
		fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '*.lmsfile*'] },
		watch: { ignored: ['**/*.lmsfile*'] }
	},
	// Note: WebSocket server is disabled in development to avoid conflicts with Vite HMR
	// Use production mode (npm run build && npm run preview) to test WebSocket functionality
});
