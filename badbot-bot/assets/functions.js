module.exports = {
    splitter: function (str, l) {
        let strs = [];
        while (str.length > l) {
            let pos = str.substring(0, l).lastIndexOf('\n');
            pos = pos <= 0 ? l : pos;
            strs.push(str.substring(0, pos));
            let i = str.indexOf('\n', pos) + 1;
            if (i < pos || i > pos + l)
                i = pos;
            str = str.substring(i);
        }
        strs.push(str);
        return strs;
    },
    canGive: (role) => role && !role.managed && role.guild.me.position >= role.position && !role.permissions.has("administrator") && !role.permissions.has("banMembers") && !role.permissions.has("kickMembers") && !role.permissions.has("manageGuild") && !role.permissions.has("manageChannels") && !role.permissions.has("manageRoles")
};