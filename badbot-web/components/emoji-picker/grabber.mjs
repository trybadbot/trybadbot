import fetch from 'node-fetch';
import fs from 'fs';
import path from 'path';
const dir = `../../public/static/emojis`;

const downloadList = () => {
    fs.readdir(dir, (err, files) => {
        if (err) throw err;

        for (const file of files) {
            fs.unlink(path.join(dir, file), (err) => {
                if (err) throw err;
            });
        }
    });

    fetch(`https://emzi0767.gl-pages.emzi0767.dev/discord-emoji/discordEmojiMap.json`)
        .then((res) => {
            res.body.pipe(fs.createWriteStream('./discord-emojis.json'));
            return res.json();
        })
        .then((res) => {
            res.emojiDefinitions.forEach((emoji, i) => {
                setTimeout(() => {
                    console.log(emoji.assetUrl);
                    fetch(emoji.assetUrl).then((res) => {
                        res.body.pipe(fs.createWriteStream(`${dir}/${emoji.assetFileName}`));
                    });
                }, i * 50);
            });
        });
};
downloadList();
