const path = require('path');
const canvas = require('canvas');
const { registerFont } = require('canvas');
const Konva = require('konva-node');
registerFont(path.resolve(__dirname, 'Dubai-Medium.ttf'), { family: 'Dubai' });
registerFont(path.resolve(__dirname, 'Dubai-Bold.ttf'), { family: 'Dubai', weight: "bold" });


registerFont(path.resolve(__dirname, 'NotoNaskhArabic-Regular.ttf'), { family: 'NotoNaskhArabic' });
registerFont(path.resolve(__dirname, 'NotoNaskhArabicUI-Bold.ttf'), { family: 'NotoNaskhArabic', weight: "bold" });

registerFont(path.resolve(__dirname, 'NotoSans-Regular.ttf'), { family: 'NotoSans' });
registerFont(path.resolve(__dirname, 'NotoSans-Bold.ttf'), { family: 'NotoSans', weight: "bold" });

registerFont(path.resolve(__dirname, 'NotoSansSC.ttf'), { family: 'NotoSansSC' });
registerFont(path.resolve(__dirname, 'NotoSansSC.ttf'), { family: 'NotoSansSC', weight: "bold" });

registerFont(path.resolve(__dirname, 'DINPro-Regular.ttf'), { family: 'DINPro' });
registerFont(path.resolve(__dirname, 'DINPro-Bold.ttf'), { family: 'DINPro', weight: "bold" });

registerFont(path.resolve(__dirname, 'DINPro-Light.ttf'), { family: 'DINProLight' });

registerFont(path.resolve(__dirname, 'Roboto-Regular.ttf'), { family: 'Roboto' });
registerFont(path.resolve(__dirname, 'Roboto-Bold.ttf'), { family: 'Roboto', weight: "bold" });

registerFont(path.resolve(__dirname, 'Sansation-Regular.ttf'), { family: 'Sansation' });
registerFont(path.resolve(__dirname, 'Sansation-Bold.ttf'), { family: 'Sansation', weight: "bold" });
registerFont(path.resolve(__dirname, 'Sansation-BoldItalic.ttf'), { family: 'Sansation', weight: "bolditalic" });

registerFont(path.resolve(__dirname, 'seaside.ttf'), { family: 'seaside' });

registerFont(path.resolve(__dirname, 'Rubik-Regular.ttf'), { family: 'Rubik' });
registerFont(path.resolve(__dirname, 'Rubik-Black.ttf'), { family: 'Rubik', weight: "bold" });

registerFont(path.resolve(__dirname, 'Tahoma.ttf'), { family: 'Tahoma' });
module.exports = {
     Konva, canvas
};

