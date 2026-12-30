import { Guild } from "eris";
import { GuildResult } from "../../types/guild_result";

interface ColorsetData {
    colorset: boolean;
    premium: boolean;
    colors: string[];
    id: number | null;
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export async function hanldeColorset(guild: Guild, data: ColorsetData, result: GuildResult) {
    // check if module id disabled
    if (
        typeof result.modules.colors !== "undefined" &&
        result.modules.colors === false
    ) return;

    // check if its not a colorset
    if (!data.colorset || !data.id) return;

    // convert from "#FB4343" hex to a number hex
    const colors = data.colors.map(color => parseInt(color.replace("#", ""), 16));
    // get all roles start with numbers
    const colorList = guild.roles.filter(
        // @ts-ignore
        (r) => r.name !== "0" && r.name.match(/^[0-9]+$/)
    )
    .sort((a, b) => (parseInt(a.name) > parseInt(b.name)) ? 1 : ((parseInt(b.name) > parseInt(a.name)) ? -1 : 0));

    for (let i = 0; i < colors.length; i++) {
        const role = colorList[i] || undefined;
        const color = colors[i];

        if (role) {
            await guild.editRole(role.id, { color })
        } else {
            await guild.createRole({ color, name: `${i + 1}`, permissions: 0 })
        }

        await sleep(2 * 1000);
    }
}