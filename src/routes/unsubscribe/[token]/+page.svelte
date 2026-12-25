<script>export let form;</script>
<section class="panel stack max-w-lg mx-auto">
	<h1 class="heading">Email notifications</h1>
	{#if form?.done}<p class="notice">You’re unsubscribed.</p>
	{:else}<form method="POST"><button class="action">Unsubscribe from news and event emails</button></form>{/if}
</section>
