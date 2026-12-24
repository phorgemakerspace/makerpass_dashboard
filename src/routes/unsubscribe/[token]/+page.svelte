<script>export let form;</script>
<section class="panel stack max-w-lg mx-auto">
	<h1 class="heading">MakerPass newsletter</h1>
	{#if form?.done}<p class="notice">You’re unsubscribed.</p>
	{:else}<form method="POST"><button class="action">Unsubscribe from newsletters</button></form>{/if}
</section>
