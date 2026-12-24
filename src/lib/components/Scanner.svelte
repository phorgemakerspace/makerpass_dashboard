<script>
	import { onDestroy, tick } from 'svelte';
	import { enhance } from '$app/forms';
	let video, stream, message = '', code = '', form, starting = false;
	let generation = 0;
	function stop() {
		generation++;
		stream?.getTracks().forEach(track => track.stop());
		stream = null;
		starting = false;
	}
	onDestroy(stop);

	async function start() {
		starting = true;
		message = '';
		const run = ++generation;
		try {
			const { default: decode } = await import('jsqr');
			const camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } });
			if (run !== generation) {
				camera.getTracks().forEach(track => track.stop());
				return;
			}
			stream = camera;
			await tick();
			video.srcObject = stream;
			await video.play();
			const canvas = document.createElement('canvas');
			const ctx = canvas.getContext('2d', { willReadFrequently: true });
			while (generation === run) {
				canvas.width = Math.min(800, video.videoWidth);
				canvas.height = Math.round(video.videoHeight * canvas.width / video.videoWidth);
				ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
				const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
				const result = decode(frame.data, frame.width, frame.height);
				if (result?.data.startsWith('makerpass:')) {
					code = result.data;
					stop();
					await tick();
					form.requestSubmit();
					return;
				}
				await new Promise(resolve => setTimeout(resolve, 180));
			}
		} catch {
			stop();
			message = 'Camera unavailable. Allow camera access over HTTPS or enter the pass code.';
		}
	}
</script>
<div class="stack">
	<button class="secondary" on:click={() => starting ? stop() : start()}>{starting ? 'Stop camera' : 'Scan QR code'}</button>
	{#if stream}<video class="rounded-lg w-full" bind:this={video} playsinline muted></video>{/if}
	{#if message}<p class="muted">{message}</p>{/if}
	<form bind:this={form} method="POST" action="?/scan" use:enhance={() => async ({update}) => { code = ''; await update(); }} class="flex gap-2">
		<input aria-label="Ticket code" placeholder="Scan or paste code" class="input !mt-0 flex-1" name="code" required bind:value={code}/>
		<button class="action">Check in</button>
	</form>
</div>
