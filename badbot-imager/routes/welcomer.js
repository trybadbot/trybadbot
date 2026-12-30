const router = require('../routes');
const sizeOf = require('image-size');
const fileType = require('file-type');
const fs = require('fs');
const fetch = require('node-fetch');
const aspectratio = require('aspectratio');
const Konva = require('../fonts/index').Konva;
const https = require('https');
let mylocaladdresses = ["92.222.228.247","92.222.228.242","92.222.228.243"];
const sharp = require('sharp');
const BlackHoleStream = require("black-hole-stream");
const HttpProxyAgent = require('https-proxy-agent');

sharp.cache( { items: 200 } );
sharp.cache( { files: 0 } );
sharp.cache(false);



const fixNegitave = (width,height,x,y) => {
    if(isNaN(x)) x = 0;
    if(isNaN(y)) y = 0;
    if(isNaN(width)) width = 100;
    if(isNaN(height)) height = 100;

    return {
        width: (parseFloat(width) < 0 ? Math.abs(parseFloat(width)) : parseFloat(width)) || 0,
        height: (parseFloat(height) < 0 ? Math.abs(parseFloat(height)) : parseFloat(height)) || 0,
        x: (parseFloat(width) < 0 ? parseFloat(x) - Math.abs(parseFloat(width)) : parseFloat(x)) || 100,
        y: (parseFloat(height) < 0 ? parseFloat(y) - Math.abs(parseFloat(height)) : parseFloat(y)) || 100
    };

};


router.post('/welcomer', async (req, res) => {
    let welcome = req.body.welcome;
    console.log(`[WELCOMER] renedring welcome  ${req.body.welcome.welcome_background}`);
    let designFile,bgImg,avatarKonva;
    try {
        let bgBody = {};
        let imgSize;
        if(welcome.welcome_background && welcome.backgroundType !== "transparent" ) {
            try {
				let url = welcome.welcome_background;

				if (!["https://media.discordapp.net/", "https://cdn.discordapp.com", "https://probot.media/", "https://cdn.probot.io/" ].some(link => url.startsWith(link))) {
					url = `https://probot-proxy.swift-media-entertainment.workers.dev/?url=${encodeURIComponent(url)}`;
				}

                let request = await fetch(url);
                if(request.status >= 200 && request.status < 400) {
                    console.log("status =======",request.status, typeof request.status);
                    bgBody.body = await request.buffer();
                } else {
                    console.log(`black whole stream  ${req.body.welcome.welcome_background}`)
                    request.body.pipe(new BlackHoleStream());
                    return res.status(500).send({ error: 'Welcome image failed!' + welcome.welcome_background })

                }

            } catch (err) {
                res.status(500).send({ error: 'Welcome image failed!' + welcome.welcome_background })
                return console.warn("welcome error request ~", err.toString())
            }

            let bgType = await fileType.fromBuffer(bgBody.body);
            if(bgType && !bgType.mime.startsWith("image")) {
                res.status(500).send({ error: 'welcome not image' })

                return console.error('welcome not image ', welcome.welcome_background);
            } else {
                console.log("WELCOME IMAGE PROCESSING |",welcome.welcome_background);
            }

            imgSize = sizeOf(bgBody.body);
        }

        let stage = new Konva.Stage();
        let layer = new Konva.Layer();
        let text;
        if (!welcome.welcome_background || (welcome.backgroundType && welcome.backgroundType == "transparent")) {
            stage.setWidth(parseFloat(welcome.Transparent.width));
            stage.setHeight(parseFloat(welcome.Transparent.height));
        } else {

            let img = new Konva.window.Image();

            let newSize = aspectratio.resize(imgSize.width, imgSize.height, 500, 500);

            img.onload = async () => {
                bgImg = new Konva.Image({
                    image: img,
                    width: parseFloat(newSize[0]),
                    height: parseFloat(newSize[1]),
                    x: 0,
                    y: 0
                });
                layer.add(bgImg);
            };
            img.onerror = (_err) => {
                throw 'konva welcome image error';
            }
            img.src = bgBody.body;

            stage.setWidth(parseFloat(newSize[0]));
            stage.setHeight(parseFloat(newSize[1]));

        }

        // AVATAR
        let avatarBody;
        try {
            let request = await fetch(req.body.avatar);
            if(request.status >= 200 && request.status < 400) {
                avatarBody = await request.buffer();
            } else {
                console.log("black whole stream")
                request.body.pipe(new BlackHoleStream());
                return  res.status(500).send({ error: 'avatar not image' })
            }
            if (!avatarBody) throw "avatarBody not found";
            let avatarType = await fileType.fromBuffer(avatarBody);
            if(avatarType && !avatarType.mime.startsWith("image")) {
                res.status(500).send({ error: 'avatar not image' })
                return console.error('avatar not image ', req.body.avatar);
            }
        } catch(err) {
            res.status(500).send({ error: 'avatar image failed' + err.toString() })
            return console.error("avatar request welcomer ~~",err);
        }

        if (!Buffer.isBuffer(avatarBody)) return console.log("avatarBody not buffer");
        let avatarImg = new Konva.window.Image();

        avatarImg.onload = async () => {
            avatarKonva = new Konva.Image({
                image: avatarImg,
                width: fixNegitave(welcome.welcome_avatar_w,welcome.welcome_avatar_h,welcome.welcome_avatar_left,welcome.welcome_avatar_top).width,
                height: fixNegitave(welcome.welcome_avatar_w,welcome.welcome_avatar_h,welcome.welcome_avatar_left,welcome.welcome_avatar_top).height,
                x: fixNegitave(welcome.welcome_avatar_w,welcome.welcome_avatar_h,welcome.welcome_avatar_left,welcome.welcome_avatar_top).x,
                y: fixNegitave(welcome.welcome_avatar_w,welcome.welcome_avatar_h,welcome.welcome_avatar_left,welcome.welcome_avatar_top).y
            });
            layer.add(avatarKonva);




            // NAME
            let name = new Konva.Text({
                text: req.body.username,
                fontSize: parseFloat(welcome.welcome_name_size) < 0 ? 25 : parseFloat(welcome.welcome_name_size),
                fontFamily: 'NotoSansSC, NotoNaskhArabic, NotoSans',
                fontStyle: "bold",
                x: fixNegitave(welcome.welcome_name_w,10,welcome.welcome_name_left,welcome.welcome_name_top).x,
                y: fixNegitave(welcome.welcome_name_w,10,welcome.welcome_name_left,welcome.welcome_name_top).y,
                width: fixNegitave(welcome.welcome_name_w,10,welcome.welcome_name_left,welcome.welcome_name_top).width,
                fill: welcome.welcome_name_color,
                shadowOffset: welcome.welcome_name_shadowOffset || {x: 2,y: 2},
                shadowColor: welcome.welcome_name_shadowColor || "#000",
                shadowBlur: 0,
                align: welcome.textAlign,
                wrap: "none",
                ellipsis: true
            });
            layer.add(name);
            // TEXT
            if(welcome.welcome_text_enable && welcome.welcome_text) {
                text = new Konva.Text({
                    text: welcome.welcome_text,
                    fontSize: parseFloat(welcome.welcome_text_size) < 0 ? 25 : parseFloat(welcome.welcome_text_size),
                    fontFamily: 'NotoSansSC, NotoNaskhArabic, NotoSans',
                    fontStyle: "bold",
                    x: fixNegitave(welcome.welcome_text_w,10,welcome.welcome_text_left,welcome.welcome_text_top).x,
                    y: fixNegitave(welcome.welcome_text_w,10,welcome.welcome_text_left,welcome.welcome_text_top).y,
                    width: fixNegitave(welcome.welcome_text_w,10,welcome.welcome_text_left,welcome.welcome_text_top).width,
                    fill: welcome.welcome_text_color,
                    align: "center"
                });
                layer.add(text);
            }

            // end things





            stage.add(layer);
            let myCanv = stage.toCanvas();

            designFile = myCanv.toBuffer();
            stage.destroy();
            layer.destroy();
            name.destroy();
            if(text)  text.destroy();
            if(bgImg) bgImg.destroy();
            if(avatarKonva) avatarKonva.destroy();



            res.contentType('image/jpeg');
            res.send(designFile);
        };
        avatarImg.onerror = () => console.log("konva error",err);
        if (welcome.avatar_type == "circle") {
            let imgSize = sizeOf(avatarBody);
            let mySharpImage = await sharp(avatarBody)
                .composite([{input: Buffer.from('<svg><rect x="0" y="0" width="' + imgSize.width + '" height="' + imgSize.width + '" rx="' + (imgSize.width / 2) + '" ry="' + (imgSize.width / 2) + '" /></svg>'), blend: 'dest-in'}])
                .png()
                .toBuffer();
            avatarImg.src = mySharpImage;
        } else {
            avatarImg.src = avatarBody;
        }


    } catch (err) {
        res.status(500).send({ error: 'internal error' + err.toString() })
        console.error("WELCOME",err);
    }

});
