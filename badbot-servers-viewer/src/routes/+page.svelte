<script lang="ts">
    import { Button } from "$lib/components/ui/button";
    import { Input } from "$lib/components/ui/input";
</script>

<div class="login container w-1/2 mx-auto">
    <h1>Login</h1>
    <form method="POST">
        <Input name="auth" placeholder="auth" />
        <button>Login</button>
    </form>
</div>

<style>
    form {
        display: flex;
        flex-direction: column;
        gap: 1rem;

        max-width: 400px;
    }
</style>