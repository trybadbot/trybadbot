<script lang="ts">
    import * as Table from '$lib/components/ui/table';
    import { Button } from '$lib/components/ui/button';
    import { goto } from '$app/navigation';
    import Input from '$lib/components/ui/input/input.svelte';

    export let data;

    let currentSortBy: string = data.sortBy;
    let currentOrder: string = data.order;

    function buildQuery(params: Record<string, string | number>) {
        const query = new URLSearchParams();

        // populate with current query params
        query.set('page', data.page.toString());
        query.set('limit', data.limit.toString());

        for (const key in params) {
            query.set(key, params[key].toString());
        }

        return `/dash?${query.toString()}`;
    }

    function updateLimit(event: KeyboardEvent) {
        if (event.key !== 'Enter') return;

        const limit = parseInt((event.target as HTMLInputElement).value, 10);
        goto(buildQuery({ limit }));
    }

    function updateSortBy(column: string) {
        if (currentSortBy === column) {
            // Toggle order if the same column is clicked
            currentOrder = currentOrder === 'asc' ? 'desc' : 'asc';
        } else {
            // Set new column and default order
            currentSortBy = column;
            currentOrder = 'asc';
        }

        // Build the new query and navigate to it
        const query = buildQuery({ sortBy: currentSortBy, order: currentOrder });
        goto(query);
    }

    // Helper function to get the icon class based on the sort state
    function getSortIconClass(column: string): string {
        if (currentSortBy === column) {
            return currentOrder === 'asc' ? 'icon-arrow-up' : 'icon-arrow-down';
        }

        return 'icon-sort'; // Default sort icon
    }
</script>

{#if data}
    <div class="guilds">
        <h1>Page {data.page} of {data.totalPages}</h1>
        <nav>
            {#if data.page > 1}
                <Button>
                    <a href={buildQuery({ page: 1 })}>First</a>
                </Button>
                <Button>
                    <a href={buildQuery({ page: data.page - 1 })}>Prev</a>
                </Button>
            {:else}
                <Button disabled>First</Button>
                <Button disabled>Prev</Button>
            {/if}

            {#if data.page < data.totalPages}
                <Button>
                    <a href={buildQuery({ page: data.page + 1 })}>Next</a>
                </Button>
                <Button>
                    <a href={buildQuery({ page: data.totalPages })}>Last</a>
                </Button>
            {:else}
                <Button disabled>Next</Button>
                <Button disabled>Last</Button>
            {/if}

            <Input type="number" min="1" max="100" on:keydown={updateLimit} value={data.limit} />
        </nav>
        <Table.Root>
            <Table.Header>
                <Table.Cell on:click={() => updateSortBy('id')}>
                    ID <span class={getSortIconClass('id')}></span>
                </Table.Cell>
                <Table.Cell on:click={() => updateSortBy('name')}>
                    Name <span class={getSortIconClass('name')}></span>
                </Table.Cell>
                <Table.Cell on:click={() => updateSortBy('members')}>
                    Members <span class={getSortIconClass('members')}></span>
                </Table.Cell>
            </Table.Header>
            <Table.Body>
                {#each data.servers as server (server.id)}
                    <Table.Row>
                        <Table.Cell>{server.id}</Table.Cell>
                        <Table.Cell>{server.name}</Table.Cell>
                        <Table.Cell>{new Intl.NumberFormat('en-US').format(server.members ?? 0)}</Table.Cell>
                    </Table.Row>
                {/each}
            </Table.Body>
        </Table.Root>
    </div>
{/if}

<style>
    nav {
        display: flex;
        justify-content: space-between;
        gap: .5em;
        margin-bottom: 1rem;
    }

    .icon-arrow-up::before {
        content: '▲'; /* Use your own icon or SVG */
    }
    .icon-arrow-down::before {
        content: '▼'; /* Use your own icon or SVG */
    }
    .icon-sort::before {
        content: '⇅'; /* Default sort icon */
    }
</style>