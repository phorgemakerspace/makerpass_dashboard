<script>
	import PasswordFields from '$lib/components/PasswordFields.svelte';
	export let data;
	export let form;
</script>
<svelte:head><title>Create your account | MakerPass</title><meta name="robots" content="noindex"/></svelte:head>
<section class="panel stack max-w-md mx-auto">
	{#if data.email}
		<h1 class="heading">Create your account</h1>
		<p class="muted break-all">Choose a password for {data.email}.</p>
		{#if form?.error}<p class="problem">{form.error}</p>{/if}
		<form class="stack" method="POST">
			<input type="hidden" name="username" value={data.email} autocomplete="username"/>
			<PasswordFields/>
			<button class="action">Create account</button>
		</form>
	{:else}
		<h1 class="heading">Link unavailable</h1>
		<p class="muted">The link has expired or was already used. Sign in with a password or one-time code, or ask staff for another invitation.</p>
		<a class="action" href="/account">Go to sign in</a>
	{/if}
</section>
