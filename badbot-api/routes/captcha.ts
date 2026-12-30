import * as Canvas from "canvas";

Canvas.registerFont("./assets/handwriting.ttf", {
  family: "handwriting"
});
Canvas.registerFont("./assets/marker.ttf", {
  family: "marker"
});
Canvas.registerFont("./assets/dkku.ttf", {
  family: "dkku"
});
Canvas.registerFont("./assets/somethingblue.ttf", {
  family: "somethingblue"
});
const shuffleArray = (arr: number[]): number[] => {
    let i: number = arr.length,
      temp: number,
      randomIndex: number;
    // While there remain elements to shuffle...
    while (0 !== i) {
      // Pick a remaining element...
      randomIndex = Math.floor(Math.random() * i);
      i -= 1;
      // And swap it with the current element.
      temp = arr[i];
      arr[i] = arr[randomIndex];
      arr[randomIndex] = temp;
    }
    return arr;
  };

class Captcha {
  private _canvas: Canvas.Canvas;

  constructor(_value: string = "12345") {
    const _h = 110;
    this._canvas = Canvas.createCanvas(300, _h);
    const ctx = this._canvas.getContext("2d");
    // Set background color
    ctx.globalAlpha = 1;
    ctx.fillStyle = "white";
    ctx.beginPath();
    ctx.fillRect(0, 0, 400, _h);
    ctx.save();

    // Set style for lines
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 4;
    // Draw 10 lines
    ctx.beginPath();
    const coords: number[][] = [];
    for (let i = 0; i < 4; i++) {
      if (!coords[i]) coords[i] = [];
      for (let j = 0; j < 5; j++) coords[i][j] = Math.round(Math.random() * 80) + j * 80;
      if (!(i % 2)) coords[i] = shuffleArray(coords[i]);
    }
    for (let i = 0; i < coords.length; i++) {
      if (!(i % 2)) {
        for (let j = 0; j < coords[i].length; j++) {
          if (!i) {
            ctx.moveTo(coords[i][j], 0);
            ctx.lineTo(coords[i + 1][j], 400);
          } else {
            ctx.moveTo(0, coords[i][j]);
            ctx.lineTo(400, coords[i + 1][j]);
          }
        }
      }
    }
    ctx.stroke();

    // Set style for circles
    ctx.fillStyle = "#000";
    ctx.lineWidth = 0;
    // Draw circles
    for (let i = 0; i < 100; i++) {
      ctx.beginPath();
      ctx.arc(
        Math.round(Math.random() * 360) + 20, // X coordinate
        Math.round(Math.random() * 360) + 20, // Y coordinate
        Math.round(Math.random() * 7) + 1, // Radius
        0, // Start anglez
        Math.PI * 2 // End angle
      );
      ctx.fill();
    }


    // Set style for text
    ctx.font = "bold 120px handwriting";
    ctx.fillStyle = "#000";
    // Set position for text
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.rotate(Math.random() * 0.1);
    // Set text value and print it to canvas
    ctx.beginPath();

    let fonts = ["bold 100px marker","bold 100px handwriting", "bold 100px dkku", "bold 50px somethingblue"];
    _value.split("").forEach((n, index) => {
      ctx.font = fonts[Math.floor(Math.random() * fonts.length)];
      ctx.fillText(n, (1 + index) * 50, ctx.font.includes("marker") ? -50 : 0);
    })
    // Draw foreground noise
    ctx.restore();
    for (let i = 0; i < 1000; i++) {
      ctx.beginPath();
      let color = "#";
      while (color.length < 7) color += Math.round(Math.random() * 16).toString(16);
      color += "a0";
      ctx.fillStyle = color;
      ctx.arc(
        Math.round(Math.random() * 400), // X coordinate
        Math.round(Math.random() * _h), // Y coordinate
        Math.random() * 2, // Radius
        0, // Start angle
        Math.PI * 2 // End angle
      );
      ctx.fill();
    }
  }
  get buffer(): Buffer {
    return this._canvas.toBuffer();
  }
}

export default async function CaptchaGenerate(req:any, res:any){
  let captcha = new Captcha(req.query.code ? String(req.query.code) : "12345");
  res.set('Content-Type', 'image/png')

  res.send(captcha.buffer);
}