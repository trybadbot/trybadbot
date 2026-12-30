const router = require('../routes');
const { createCanvas, Image } = require('../fonts/index').canvas;
const fileType = require('file-type');
const sharp = require('sharp');
const fetch = require('node-fetch');
const BlackHoleStream = require("black-hole-stream");
const HttpProxyAgent = require('https-proxy-agent');

sharp.cache(false);

const d2h = (number) =>
{
    if (number == 0) {
        number = "99aab5";
    } else {
        number = number.toString(16);
        if (number.length === 5) {
            number = "0"+number;

        } else if (number.length === 4) {
            number = "00"+number;

        } else if (number.length === 3) {
            number = "000"+number;

        } else if (number.length === 2) {
            number = "0000"+number;

        } else if (number.length === 1) {
            number = "00000"+number;

        }
    }
    return number.toUpperCase();
}
router.post('/colors', async (req, res) => {
    try {
        let colorsSettings = req.body.colorsSettings;
        let colorList = req.body.colorList;
        let svgRects = [];

        let x=0,y=0;
        let lineCount = 1;
        let colorTextArray = [];
        for(let i = 0; i < colorList.length; i++) {
            if(lineCount === 12) {
                lineCount = 1;
                y = y + 38;
                x = 0;
            }
            lineCount++;
            svgRects.push(`<rect x="${x}" y="${y}" width="30" height="30" fill="#${d2h(colorList[i].color) || "CCCCCC"}"  rx="${colorsSettings.shape === 2 ?  50 : 5}" ry="${colorsSettings.shape === 2 ?  50 : 5}" />`);
            colorTextArray.push({text: colorList[i].name,x ,y});
            x = x + 38;
        }
        let svgString = [`<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="500" height="${130 + y}" >`,...svgRects];
        let canvaz = new createCanvas(500, 130 + y);
        let ctx = canvaz.getContext('2d');
        let myBackground;
        try {
            if(colorsSettings.background_type === 2 && colorsSettings.background) {
				let url = colorsSettings.background;

				if (!["https://media.discordapp.net/", "https://cdn.discordapp.com", "https://probot.media/", "https://cdn.probot.io/" ].some(link => url.startsWith(link))) {
					url = `https://probot-proxy.swift-media-entertainment.workers.dev/?url=${encodeURIComponent(url)}`;
				}

                let request = await fetch(url);
                if(request.status >= 200 && request.status < 400) {
                    console.log("status =======",request.status, typeof request.status);
                    myBackground = await request.buffer();
                } else {
                    console.log(`black whole stream  ${colorsSettings.background}`)
                    request.body.pipe(new BlackHoleStream());
                    return res.status(500).send({ error: '[colors] background image failed!' + colorsSettings.background })
                }
                let bgType = await fileType.fromBuffer(myBackground);
                if(bgType && !bgType.mime.startsWith("image")) {
                    return res.status(500).send({ error: '[colors] background not image!' + colorsSettings.background })
                } else {
                    console.log("COLORS IMAGE PROCESSING |",colorsSettings.background);
                }
            }

        } catch (err) {
            return res.status(500).send({ error: '[colors] background request failed!' + colorsSettings.background })
        }

        if(myBackground) {
            let img = new Image();
            img.onload = () => {
                ctx.save();
                ctx.beginPath();
                ctx.drawImage(img, 0,0, canvaz.width, canvaz.height);
                ctx.globalCompositeOperation='source-atop';
                ctx.rect(0, 0, canvaz.width, canvaz.height);
                ctx.fillStyle = "rgba(0, 0, 0, 0.5)";
                ctx.fill();
                ctx.restore();
            };
            img.onerror = () => {
                console.log('[colors] canvas bg failed!')
                return res.status(500).send({ error: '[colors] canvas bg failed!' })
            };
            img.src = myBackground;

        }

        ctx.font = '25pt NotoSans';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#E0E0E0';
        ctx.shadowColor = '#000';
        ctx.shadowBlur = 2;
        let colorsText = colorsSettings.title || "Colors List";
        ctx.fillText(colorsText, canvaz.width / 2, 45);
        ctx.fillStyle = "white";
        ctx.font = "19px Dubai";
        ctx.textAlign="center";
        ctx.shadowColor = '#4c4c4c';
        ctx.shadowBlur = 3;
        let svg = [...svgString,'</svg>'].join('');
        let shape1 = await sharp(Buffer.from(svg)).png().toBuffer();
        let img = new Image();

        img.onload = () => {
            ctx.drawImage(img, 46, 68);
            colorTextArray.forEach(c => {
                ctx.fillText(c.text,c.x+15+46,c.y+22+68);
            });
            canvaz.toBuffer((err, buf) => {
                if (err) return console.error(err); // encoding failed
                return res.send(buf);
            });
        };
        img.onerror = () => {
            return res.status(500).send({ error: '[colors] canvas svg failed!' })
        };
        img.src = shape1;




    } catch (err) {
        return res.status(500).send({ error: '[colors] full  failed!' })
    }
});